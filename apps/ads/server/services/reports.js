import {
  badRequest,
  forbidden,
  notFound,
} from '../../../../packages/core/errors.js';
import {
  addDaysToDate,
  businessDateOf,
  isIsoDateString,
} from '../../../../packages/core/time.js';
import { requireBackoffice } from './helpers.js';

const GROUP_BY = new Set(['site', 'member', 'slot', 'campaign', 'creative', 'day', 'topic']);

function emptyMetrics() {
  return { impressions: 0, clicks: 0, impressionSpendCents: 0, clickSpendCents: 0, spendCents: 0 };
}

function addToBucket(bucket, row) {
  if (row.kind === 'impression') {
    bucket.impressions += 1;
    bucket.impressionSpendCents += row.amount_cents;
  } else if (row.kind === 'click') {
    bucket.clicks += 1;
    bucket.clickSpendCents += row.amount_cents;
  }
  bucket.spendCents += row.amount_cents;
}

function metricRow(base, bucket) {
  const impressions = bucket.impressions;
  const clicks = bucket.clicks;
  return {
    ...base,
    impressions,
    clicks,
    impressionSpendCents: bucket.impressionSpendCents,
    clickSpendCents: bucket.clickSpendCents,
    spendCents: bucket.spendCents,
    ctr: impressions > 0 ? clicks / impressions : null,
    avgClickCents: clicks > 0 ? bucket.clickSpendCents / clicks : null,
    avgCpcCents: clicks > 0 ? bucket.clickSpendCents / clicks : null,
  };
}

/**
 * Reports are recomputed from the immutable billing ledger. Each ledger row
 * is either an impression or a click, so totals and CTR cannot drift from the
 * authoritative charge records.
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
    if (!GROUP_BY.has(groupBy)) throw badRequest('INVALID_GROUP', 'groupBy 仅支持 site、member、slot、campaign、creative、day、topic');
    const normalizedGroupBy = groupBy === 'member' ? 'site' : groupBy;
    let memberId = raw.memberId ? String(raw.memberId).trim() : raw.siteId ? String(raw.siteId).trim() : null;
    const slotId = raw.slotId ? String(raw.slotId).trim() : null;
    const topicId = raw.topicId ? String(raw.topicId).trim() : null;
    let campaignId = null;
    if (raw.campaignId !== undefined && raw.campaignId !== null && raw.campaignId !== '') {
      campaignId = Number(raw.campaignId);
      if (!Number.isInteger(campaignId) || campaignId <= 0) {
        throw badRequest('INVALID_CAMPAIGN', 'campaignId 无效');
      }
    }
    if (session.user.role === 'publisher') {
      if (memberId && memberId !== session.user.memberId) throw forbidden('广告位提供者只能查看自己媒体站的报表');
      memberId = session.user.memberId;
    }
    if (session.user.role === 'advertiser') {
      if (session.user.memberId !== 'taobaobao') throw forbidden('电商广告会员必须绑定淘宝宝会员');
      if (memberId && memberId !== 'taobaobao') throw forbidden('电商广告会员只能查看淘宝宝会员的投放数据');
      memberId = 'taobaobao';
    }
    if (memberId) {
      if (!db.prepare('SELECT 1 FROM members WHERE id = ?').get(memberId)) throw notFound('会员不存在');
    }
    if (slotId) {
      const slot = db.prepare('SELECT member_id FROM slots WHERE id = ?').get(slotId);
      if (!slot) throw notFound('广告位不存在');
    }
    if (topicId && !db.prepare('SELECT 1 FROM topics WHERE id = ?').get(topicId)) {
      throw notFound('主题不存在');
    }
    if (campaignId) {
      const campaign = db.prepare('SELECT member_id FROM campaigns WHERE id = ?').get(campaignId);
      if (!campaign) throw notFound('投放计划不存在');
      if (session.user.role === 'advertiser' && campaign.member_id !== session.user.memberId) {
        throw forbidden('只能查询本会员的投放计划');
      }
      if (session.user.role === 'publisher' && campaign.member_id !== session.user.memberId) {
        throw forbidden('只能查询本站的投放计划');
      }
    }
    return { from, to, groupBy: normalizedGroupBy, memberId, siteId: memberId, slotId, campaignId, topicId };
  }

  function loadRows(session, filters) {
    const where = ['l.business_date BETWEEN ? AND ?'];
    const params = [filters.from, filters.to];
    if (filters.memberId) {
      where.push('l.member_id = ?');
      params.push(filters.memberId);
    }
    if (filters.slotId) {
      where.push('l.slot_id = ?');
      params.push(filters.slotId);
    }
    if (filters.campaignId) {
      where.push('l.campaign_id = ?');
      params.push(filters.campaignId);
    }
    if (filters.topicId) {
      where.push('c.topic_id = ?');
      params.push(filters.topicId);
    }
    const sql = `SELECT l.id AS ledger_id, l.delivery_id, l.kind, l.amount_cents, l.unit_price_cents,
                        l.business_date AS ledger_business_date, l.created_at AS ledger_created_at,
                        d.id, d.campaign_id, d.member_id, d.slot_id, d.creative_id, d.creative_version,
                        d.creative_json, d.first_click_at, d.personalized, d.impression_business_date,
                        d.click_business_date, d.product_id,
                        c.name AS campaign_name, c.topic_id, t.label AS topic_label,
                        m.name AS member_name, m.name AS advertiser_name,
                        s.name AS slot_name, p.name AS product_name
                 FROM billing_ledger l
                 JOIN ad_deliveries d ON d.id = l.delivery_id
                 JOIN campaigns c ON c.id = d.campaign_id
                 JOIN topics t ON t.id = c.topic_id
                 JOIN members m ON m.id = d.member_id
                 JOIN slots s ON s.id = d.slot_id
                 JOIN product_ref p ON p.product_id = d.product_id
                 WHERE ${where.join(' AND ')}
                 ORDER BY l.business_date DESC, l.id DESC`;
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

  function groupInfo(row, groupBy) {
    switch (groupBy) {
      case 'site':
        return {
          key: `site:${row.member_id}`,
          label: row.member_name,
          siteId: row.member_id,
          memberId: row.member_id,
          siteName: row.member_name,
          memberName: row.member_name,
        };
      case 'slot':
        return {
          key: `slot:${row.slot_id}`,
          label: `${row.member_name} · ${row.slot_name}`,
          siteId: row.member_id,
          memberId: row.member_id,
          siteName: row.member_name,
          memberName: row.member_name,
          slotId: row.slot_id,
          slotName: row.slot_name,
        };
      case 'campaign':
        return {
          key: `campaign:${row.campaign_id}`,
          label: row.campaign_name,
          campaignId: row.campaign_id,
          campaignName: row.campaign_name,
          advertiserName: row.member_name,
          productId: row.product_id,
          productName: row.product_name,
          topicId: row.topic_id,
          topicLabel: row.topic_label,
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
          siteId: row.member_id,
          siteName: row.member_name,
        };
      case 'topic':
        return {
          key: `topic:${row.topic_id}`,
          label: row.topic_label,
          topicId: row.topic_id,
          topicLabel: row.topic_label,
        };
      case 'day':
      default:
        return {
          key: `day:${row.ledger_business_date}`,
          label: row.ledger_business_date,
          date: row.ledger_business_date,
        };
    }
  }

  function report(session, rawFilters = {}) {
    requireBackoffice(session);
    const filters = normalizeFilters(session, rawFilters);
    const rows = loadRows(session, filters);

    const totalBucket = emptyMetrics();
    const buckets = new Map();
    for (const row of rows) {
      addToBucket(totalBucket, row);
      const info = groupInfo(row, filters.groupBy);
      if (!buckets.has(info.key)) buckets.set(info.key, { info, bucket: emptyMetrics() });
      addToBucket(buckets.get(info.key).bucket, row);
    }
    let groupedRows = [...buckets.values()].map(({ info, bucket }) => metricRow({ ...info }, bucket));
    groupedRows.sort((a, b) => b.impressions - a.impressions || a.label.localeCompare(b.label, 'zh-CN'));

    // Media share: floor(day's settled spend × rate) per member and Beijing day.
    const shareBuckets = new Map();
    for (const row of rows) {
      const key = `${row.member_id}|${row.ledger_business_date}`;
      if (!shareBuckets.has(key)) {
        shareBuckets.set(key, {
          siteId: row.member_id,
          memberId: row.member_id,
          siteName: row.member_name,
          date: row.ledger_business_date,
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
      if (!mediaShareBySite.has(row.memberId)) {
        mediaShareBySite.set(row.memberId, { mediaShareCents: 0, platformShareCents: 0, spendCents: 0 });
      }
      const share = mediaShareBySite.get(row.memberId);
      share.mediaShareCents += row.mediaShareCents;
      share.platformShareCents += row.platformShareCents;
      share.spendCents += row.spendCents;
    }
    if (filters.groupBy === 'site') {
      groupedRows = groupedRows.map((row) => {
        const share = mediaShareBySite.get(row.memberId) || { mediaShareCents: 0, platformShareCents: 0 };
        return { ...row, mediaShareCents: share.mediaShareCents, platformShareCents: share.platformShareCents };
      });
    }

    const sourceBuckets = new Map();
    for (const row of rows) {
      const key = `${row.member_id}|${row.personalized ? 'product-interest' : 'page-topic'}`;
      if (!sourceBuckets.has(key)) {
        sourceBuckets.set(key, {
          siteId: row.member_id,
          siteName: row.member_name,
          sourceKey: row.personalized ? 'product-interest' : 'page-topic',
          sourceSites: [],
          sourceLabel: row.personalized ? '淘宝宝商品兴趣个性化' : '当前页面主题（非个性化）',
          bucket: emptyMetrics(),
        });
      }
      addToBucket(sourceBuckets.get(key).bucket, row);
    }
    const interestSources = [...sourceBuckets.values()]
      .map(({ bucket, ...info }) => metricRow(info, bucket))
      .sort((a, b) => b.impressions - a.impressions || a.siteName.localeCompare(b.siteName, 'zh-CN'));

    const total = metricRow({}, totalBucket);
    const totalMediaShare = revenueShare.reduce((sum, item) => sum + item.mediaShareCents, 0);
    const ledgerTotal = db
      .prepare('SELECT COALESCE(SUM(amount_cents), 0) AS c FROM billing_ledger WHERE business_date BETWEEN ? AND ? ' +
        (filters.memberId ? 'AND member_id = ?' : ''))
      .get(...[filters.from, filters.to, ...(filters.memberId ? [filters.memberId] : [])]).c;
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
        consistent: total.spendCents === ledgerTotal,
        ledgerCents: ledgerTotal,
        note: '报表花费由每条有效曝光/点击对应的唯一扣款流水汇总，可重复核对。',
      },
    };
  }

  function reconcile() {
    const campaigns = db
      .prepare(
        `SELECT c.id, c.name, c.spent_cents, c.impression_reserved_cents, c.click_reserved_cents,
                c.total_budget_cents,
                COALESCE((SELECT SUM(l.amount_cents) FROM billing_ledger l WHERE l.campaign_id = c.id), 0) AS billed_cents,
                COALESCE((SELECT SUM(d.impression_price_cents) FROM ad_deliveries d
                          WHERE d.campaign_id = c.id AND d.status = 'PENDING'), 0) AS pending_impression_cents,
                COALESCE((SELECT SUM(d.click_price_cents) FROM ad_deliveries d
                          WHERE d.campaign_id = c.id AND (
                            d.status = 'PENDING'
                            OR (d.status = 'IMPRESSED' AND d.first_click_at IS NULL AND d.click_released_at IS NULL)
                          )), 0) AS pending_click_cents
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
      if (campaign.impression_reserved_cents !== campaign.pending_impression_cents) {
        issues.push({
          type: 'IMPRESSION_RESERVED_MISMATCH',
          campaignId: campaign.id,
          message: `${campaign.name}：曝光预占 ${campaign.impression_reserved_cents} 分，待确认曝光合计 ${campaign.pending_impression_cents} 分`,
        });
      }
      if (campaign.click_reserved_cents !== campaign.pending_click_cents) {
        issues.push({
          type: 'CLICK_RESERVED_MISMATCH',
          campaignId: campaign.id,
          message: `${campaign.name}：点击预占 ${campaign.click_reserved_cents} 分，待点击合计 ${campaign.pending_click_cents} 分`,
        });
      }
      if (campaign.spent_cents + campaign.impression_reserved_cents + campaign.click_reserved_cents > campaign.total_budget_cents) {
        issues.push({
          type: 'BUDGET_OVERCOMMIT',
          campaignId: campaign.id,
          message: `${campaign.name}：已花费与两类预占之和超过总预算`,
        });
      }
    }
    const totals = db
      .prepare(
        `SELECT
           (SELECT COALESCE(SUM(spent_cents), 0) FROM campaigns) AS campaign_spent_cents,
           (SELECT COALESCE(SUM(impression_reserved_cents), 0) FROM campaigns) AS impression_reserved_cents,
           (SELECT COALESCE(SUM(click_reserved_cents), 0) FROM campaigns) AS click_reserved_cents,
           (SELECT COALESCE(SUM(amount_cents), 0) FROM billing_ledger) AS ledger_cents,
           (SELECT COUNT(*) FROM ad_deliveries WHERE status = 'PENDING') AS pending_deliveries,
           (SELECT COUNT(*) FROM ad_deliveries WHERE status = 'IMPRESSED' AND click_released_at IS NULL) AS click_pending_deliveries,
           (SELECT COUNT(*) FROM billing_ledger) AS ledger_entries,
           (SELECT COALESCE(SUM(unit_price_cents), 0) FROM billing_ledger WHERE kind = 'impression') AS impression_ledger_cents,
           (SELECT COALESCE(SUM(unit_price_cents), 0) FROM billing_ledger WHERE kind = 'click') AS click_ledger_cents
         `,
      )
      .get();
    const ledgerByKind = db
      .prepare(
        `SELECT kind, COUNT(*) AS entries, COALESCE(SUM(amount_cents), 0) AS cents
         FROM billing_ledger GROUP BY kind`,
      )
      .all();
    const ledgerMap = Object.fromEntries(ledgerByKind.map((row) => [row.kind, row]));
    return {
      checkedAt: now().toISOString(),
      consistent: issues.length === 0 && totals.campaign_spent_cents === totals.ledger_cents,
      issues,
      totals: {
        campaignSpentCents: totals.campaign_spent_cents,
        campaignReservedCents: totals.impression_reserved_cents + totals.click_reserved_cents,
        impressionReservedCents: totals.impression_reserved_cents,
        clickReservedCents: totals.click_reserved_cents,
        ledgerCents: totals.ledger_cents,
        pendingDeliveries: totals.pending_deliveries,
        clickPendingDeliveries: totals.click_pending_deliveries,
        ledgerEntries: totals.ledger_entries,
        impressionLedgerEntries: ledgerMap.impression?.entries || 0,
        clickLedgerEntries: ledgerMap.click?.entries || 0,
        impressionLedgerCents: ledgerMap.impression?.cents || 0,
        clickLedgerCents: ledgerMap.click?.cents || 0,
      },
    };
  }

  return { report, reconcile, normalizeFilters, emptyMetrics };
}
