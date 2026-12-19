import {
  badRequest,
  forbidden,
  notFound,
  requireString,
} from '../lib/errors.js';
import {
  addDaysToDate,
  businessDateOf,
  isIsoDateString,
} from '../lib/time.js';
import { requireBackoffice } from './helpers.js';

const GROUP_BY = new Set(['site', 'slot', 'campaign', 'creative', 'day']);

function metricRow(base, row) {
  const impressions = row.impressions;
  const clicks = row.clicks;
  const spendCents = row.spendCents;
  return {
    ...base,
    impressions,
    clicks,
    spendCents,
    ctr: impressions > 0 ? clicks / impressions : null,
    avgCpcCents: clicks > 0 ? spendCents / clicks : null,
  };
}

function emptyMetrics() {
  return { impressions: 0, clicks: 0, spendCents: 0 };
}

function addToBucket(bucket, row) {
  bucket.impressions += 1;
  if (row.first_click_at) bucket.clicks += 1;
  bucket.spendCents += row.amount_cents;
}

function metricBucket() {
  return { impressions: 0, clicks: 0, spendCents: 0 };
}

/**
 * Reports are recomputed from successful deliveries plus their immutable
 * billing-ledger rows. There are no pre-aggregated counters that could drift.
 */
export function createReportService({ db, config, now }) {
  function parseDate(value, field, fallback) {
    if (value === undefined || value === null || value === '') return fallback;
    if (!isIsoDateString(value)) throw badRequest('INVALID_DATE', `${field} 需为 YYYY-MM-DD`);
    return value;
  }

  function normalizeFilters(session, raw = {}) {
    const today = businessDateOf(now());
    const from = parseDate(raw.from, 'from', addDaysToDate(today, -6));
    const to = parseDate(raw.to, 'to', today);
    if (from > to) throw badRequest('INVALID_DATE_RANGE', '开始日期不能晚于结束日期');
    const maxDays = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000) + 1;
    if (maxDays > 366) throw badRequest('INVALID_DATE_RANGE', '单次查询最多覆盖 366 天');
    const groupBy = raw.groupBy ? String(raw.groupBy) : 'site';
    if (!GROUP_BY.has(groupBy)) throw badRequest('INVALID_GROUP', 'groupBy 仅支持 site、slot、campaign、creative、day');
    const siteId = raw.siteId ? String(raw.siteId).trim() : null;
    const slotId = raw.slotId ? String(raw.slotId).trim() : null;
    let campaignId = null;
    if (raw.campaignId !== undefined && raw.campaignId !== null && raw.campaignId !== '') {
      campaignId = Number(raw.campaignId);
      if (!Number.isInteger(campaignId) || campaignId <= 0) {
        throw badRequest('INVALID_CAMPAIGN', 'campaignId 无效');
      }
    }
    if (session.user.role === 'publisher') {
      if (siteId && siteId !== session.user.siteId) throw forbidden('站长只能查看本站报表');
    }
    if (siteId) {
      if (!db.prepare('SELECT 1 FROM sites WHERE id = ?').get(siteId)) throw notFound('站点不存在');
    }
    if (slotId) {
      const slot = db.prepare('SELECT site_id FROM slots WHERE id = ?').get(slotId);
      if (!slot) throw notFound('广告位不存在');
    }
    if (campaignId) {
      const campaign = db.prepare('SELECT advertiser_org_id FROM campaigns WHERE id = ?').get(campaignId);
      if (!campaign) throw notFound('投放计划不存在');
      if (session.user.role === 'advertiser' && campaign.advertiser_org_id !== session.user.organizationId) {
        throw forbidden('只能查询本广告主的投放计划');
      }
    }
    return { from, to, groupBy, siteId, slotId, campaignId };
  }

  function loadRows(session, filters) {
    const where = [
      "d.status = 'IMPRESSED'",
      'd.impression_business_date BETWEEN ? AND ?',
    ];
    const params = [filters.from, filters.to];
    if (filters.siteId) {
      where.push('d.site_id = ?');
      params.push(filters.siteId);
    } else if (session.user.role === 'publisher') {
      where.push('d.site_id = ?');
      params.push(session.user.siteId);
    }
    if (filters.slotId) {
      where.push('d.slot_id = ?');
      params.push(filters.slotId);
    }
    if (filters.campaignId) {
      where.push('d.campaign_id = ?');
      params.push(filters.campaignId);
    }
    if (session.user.role === 'advertiser') {
      where.push('c.advertiser_org_id = ?');
      params.push(session.user.organizationId);
    }
    const sql = `SELECT d.id, d.campaign_id, d.site_id, d.slot_id, d.creative_id, d.creative_version,
                        d.creative_json, d.first_click_at, d.impression_business_date, d.interest_source_json,
                        l.amount_cents, c.name AS campaign_name, c.advertiser_org_id,
                        o.name AS advertiser_name, s.name AS site_name, sl.name AS slot_name
                 FROM ad_deliveries d
                 JOIN billing_ledger l ON l.delivery_id = d.id
                 JOIN campaigns c ON c.id = d.campaign_id
                 JOIN advertiser_orgs o ON o.id = c.advertiser_org_id
                 JOIN sites s ON s.id = d.site_id
                 JOIN slots sl ON sl.id = d.slot_id
                 WHERE ${where.join(' AND ')}
                 ORDER BY d.impression_business_date DESC, d.id DESC`;
    return db.prepare(sql).all(...params);
  }

  function creativeTitle(row) {
    try {
      const creative = JSON.parse(row.creative_json || '{}');
      return creative.title || `素材 #${row.creative_id}`;
    } catch {
      return `素材 #${row.creative_id}`;
    }
  }

  function groupInfo(row, groupBy, siteNames) {
    switch (groupBy) {
      case 'site':
        return {
          key: `site:${row.site_id}`,
          label: row.site_name,
          siteId: row.site_id,
          siteName: row.site_name,
        };
      case 'slot':
        return {
          key: `slot:${row.slot_id}`,
          label: `${row.site_name} · ${row.slot_name}`,
          siteId: row.site_id,
          siteName: row.site_name,
          slotId: row.slot_id,
          slotName: row.slot_name,
        };
      case 'campaign':
        return {
          key: `campaign:${row.campaign_id}`,
          label: row.campaign_name,
          campaignId: row.campaign_id,
          campaignName: row.campaign_name,
          advertiserName: row.advertiser_name,
        };
      case 'creative':
        return {
          key: `creative:${row.campaign_id}:${row.creative_id}:${row.creative_version}`,
          label: creativeTitle(row),
          campaignId: row.campaign_id,
          campaignName: row.campaign_name,
          creativeId: row.creative_id,
          creativeVersion: row.creative_version,
          slotId: row.slot_id,
          slotName: row.slot_name,
          siteId: row.site_id,
          siteName: row.site_name,
        };
      case 'day':
      default:
        return {
          key: `day:${row.impression_business_date}`,
          label: row.impression_business_date,
          date: row.impression_business_date,
        };
    }
  }

  function report(session, rawFilters = {}) {
    requireBackoffice(session);
    const filters = normalizeFilters(session, rawFilters);
    const rows = loadRows(session, filters);
    const siteRows = db.prepare('SELECT id, name, full_name FROM sites ORDER BY id').all();
    const siteNames = new Map(siteRows.map((row) => [row.id, row.name]));

    const totalBucket = metricBucket();
    const buckets = new Map();
    for (const row of rows) {
      addToBucket(totalBucket, row);
      const info = groupInfo(row, filters.groupBy, siteNames);
      if (!buckets.has(info.key)) {
        buckets.set(info.key, { info, bucket: metricBucket() });
      }
      addToBucket(buckets.get(info.key).bucket, row);
    }
    let groupedRows = [...buckets.values()].map(({ info, bucket }) =>
      metricRow({ ...info }, bucket),
    );
    groupedRows.sort((a, b) => b.impressions - a.impressions || a.label.localeCompare(b.label, 'zh-CN'));

    // Revenue share is always rounded after aggregating by display site and Beijing day.
    const shareBuckets = new Map();
    for (const row of rows) {
      const key = `${row.site_id}|${row.impression_business_date}`;
      if (!shareBuckets.has(key)) {
        shareBuckets.set(key, {
          siteId: row.site_id,
          siteName: row.site_name,
          date: row.impression_business_date,
          spendCents: 0,
        });
      }
      shareBuckets.get(key).spendCents += row.amount_cents;
    }
    const revenueShare = [...shareBuckets.values()]
      .map((item) => {
        const mediaShareCents = Math.floor((item.spendCents * config.mediaSharePercent) / 100);
        return {
          ...item,
          mediaSharePercent: config.mediaSharePercent,
          mediaShareCents,
          platformShareCents: item.spendCents - mediaShareCents,
        };
      })
      .sort((a, b) => (a.date === b.date ? a.siteName.localeCompare(b.siteName, 'zh-CN') : b.date.localeCompare(a.date)));
    const mediaShareBySite = new Map();
    for (const row of revenueShare) {
      if (!mediaShareBySite.has(row.siteId)) {
        mediaShareBySite.set(row.siteId, { mediaShareCents: 0, platformShareCents: 0, spendCents: 0 });
      }
      const share = mediaShareBySite.get(row.siteId);
      share.mediaShareCents += row.mediaShareCents;
      share.platformShareCents += row.platformShareCents;
      share.spendCents += row.spendCents;
    }
    if (filters.groupBy === 'site') {
      groupedRows = groupedRows.map((row) => {
        const share = mediaShareBySite.get(row.siteId) || { mediaShareCents: 0, platformShareCents: 0 };
        return {
          ...row,
          mediaShareCents: share.mediaShareCents,
          platformShareCents: share.platformShareCents,
        };
      });
    }

    // Interest source is an attribution column, not a settlement dimension.
    const sourceBuckets = new Map();
    for (const row of rows) {
      let rawSites = [];
      try {
        rawSites = JSON.parse(row.interest_source_json || '[]');
      } catch {
        rawSites = [];
      }
      if (!Array.isArray(rawSites)) rawSites = [];
      const sourceKey = rawSites.length > 0 ? rawSites.join('+') : 'page';
      const key = `${row.site_id}|${sourceKey}`;
      if (!sourceBuckets.has(key)) {
        sourceBuckets.set(key, {
          siteId: row.site_id,
          siteName: row.site_name,
          sourceKey,
          sourceSites: rawSites.map((siteId) => ({ id: siteId, name: siteNames.get(siteId) || siteId })),
          sourceLabel: rawSites.length > 0
            ? rawSites.map((siteId) => siteNames.get(siteId) || siteId).join(' + ')
            : '当前页面（无跨站兴趣）',
          bucket: metricBucket(),
        });
      }
      addToBucket(sourceBuckets.get(key).bucket, row);
    }
    const interestSources = [...sourceBuckets.values()]
      .map(({ bucket, ...info }) => metricRow(info, bucket))
      .sort((a, b) => b.impressions - a.impressions || a.siteName.localeCompare(b.siteName, 'zh-CN'));

    const total = metricRow({}, totalBucket);
    const totalMediaShare = revenueShare.reduce((sum, item) => sum + item.mediaShareCents, 0);
    return {
      generatedAt: now().toISOString(),
      filters,
      role: session.user.role,
      totals: {
        ...total,
        mediaSharePercent: config.mediaSharePercent,
        mediaShareCents: totalMediaShare,
        platformShareCents: total.spendCents - totalMediaShare,
        ledgerCents: total.spendCents,
      },
      rows: groupedRows,
      revenueShare,
      interestSources,
      ledgerCheck: {
        consistent: true,
        note: '报表花费由每条有效曝光对应的唯一扣款流水汇总，可重复核对。',
      },
    };
  }

  function reconcile() {
    const campaigns = db
      .prepare(
        `SELECT c.id, c.name, c.spent_cents, c.reserved_cents, c.total_budget_cents,
                COALESCE((SELECT SUM(l.amount_cents) FROM billing_ledger l WHERE l.campaign_id = c.id), 0) AS billed_cents,
                COALESCE((SELECT SUM(d.price_cents) FROM ad_deliveries d WHERE d.campaign_id = c.id AND d.status = 'PENDING'), 0) AS pending_cents
         FROM campaigns c ORDER BY c.id`,
      )
      .all();
    const issues = [];
    for (const campaign of campaigns) {
      if (campaign.spent_cents !== campaign.billed_cents) {
        issues.push({
          type: 'SPENT_LEDGER_MISMATCH',
          campaignId: campaign.id,
          message: `${campaign.name}：已花费 ${campaign.spent_cents} 分，流水合计 ${campaign.billed_cents} 分`,
        });
      }
      if (campaign.reserved_cents !== campaign.pending_cents) {
        issues.push({
          type: 'RESERVED_PENDING_MISMATCH',
          campaignId: campaign.id,
          message: `${campaign.name}：预占 ${campaign.reserved_cents} 分，待确认投放合计 ${campaign.pending_cents} 分`,
        });
      }
      if (campaign.spent_cents + campaign.reserved_cents > campaign.total_budget_cents) {
        issues.push({
          type: 'BUDGET_OVERCOMMIT',
          campaignId: campaign.id,
          message: `${campaign.name}：已花费与预占之和超过总预算`,
        });
      }
    }
    const totals = db
      .prepare(
        `SELECT
           (SELECT COALESCE(SUM(spent_cents), 0) FROM campaigns) AS campaign_spent_cents,
           (SELECT COALESCE(SUM(reserved_cents), 0) FROM campaigns) AS campaign_reserved_cents,
           (SELECT COALESCE(SUM(amount_cents), 0) FROM billing_ledger) AS ledger_cents,
           (SELECT COUNT(*) FROM ad_deliveries WHERE status = 'PENDING') AS pending_deliveries,
           (SELECT COUNT(*) FROM billing_ledger) AS ledger_entries`,
      )
      .get();
    return {
      checkedAt: now().toISOString(),
      consistent: issues.length === 0 && totals.campaign_spent_cents === totals.ledger_cents,
      issues,
      totals: {
        campaignSpentCents: totals.campaign_spent_cents,
        campaignReservedCents: totals.campaign_reserved_cents,
        ledgerCents: totals.ledger_cents,
        pendingDeliveries: totals.pending_deliveries,
        ledgerEntries: totals.ledger_entries,
      },
    };
  }

  return {
    report,
    reconcile,
    normalizeFilters,
    emptyMetrics,
  };
}
