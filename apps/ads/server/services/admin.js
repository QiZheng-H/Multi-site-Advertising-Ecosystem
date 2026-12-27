import {
  notFound,
} from '../../../../packages/core/errors.js';
import { sha256 } from '../../../../packages/core/security.js';
import {
  addDaysToDate,
  businessDateOf,
} from '../../../../packages/core/time.js';
import { contentSummary, parseJson, requireAdmin, requireBackoffice } from './helpers.js';

function safeInt(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function windowDates(today, days) {
  const dates = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) dates.push(addDaysToDate(today, -offset));
  return dates;
}

const MEMBER_ORDER = `CASE id WHEN 'taobaobao' THEN 1 WHEN 'bilili' THEN 2 WHEN 'weibobo' THEN 3 ELSE 9 END`;

/**
 * Admin-only lab options/decision log plus the role-scoped dashboard shared by
 * the backoffice shell.
 */
export function createAdminService({ db, config, now, campaigns, reports, interest }) {
  function maskSubject(row) {
    if (row.uid) {
      const digest = sha256(`user:${row.uid}`).slice(0, 6).toUpperCase();
      return { kind: 'user', ref: `U-${digest}`, label: `授权用户 ${digest}` };
    }
    const digest = sha256(`session:${row.site_session_id}`).slice(0, 6).toUpperCase();
    return { kind: 'guest', ref: `G-${digest}`, label: `访客会话 ${digest}` };
  }

  function labOptions(adminSession) {
    requireAdmin(adminSession);
    const users = db
      .prepare(
        `SELECT g.uid AS id,
                'reader-' || g.uid AS username,
                '读者 #' || g.uid AS display_name,
                p.personalization_enabled, p.consent_version, p.updated_at AS preferences_updated_at
         FROM global_users g
         LEFT JOIN user_prefs p ON p.uid = g.uid
         ORDER BY g.uid`,
      )
      .all()
      .map((row) => ({
        id: row.id,
        username: row.username,
        email: `hash:${String(row.id).padStart(4, '0')}`,
        displayName: row.display_name,
        personalizationEnabled: Boolean(row.personalization_enabled),
        consentVersion: row.consent_version,
        preferencesUpdatedAt: row.preferences_updated_at,
      }));
    const members = db.prepare(`SELECT * FROM members ORDER BY ${MEMBER_ORDER}`).all();
    const sites = members.map((member) => {
      const slots = db.prepare('SELECT * FROM slots WHERE member_id = ? ORDER BY id').all(member.id);
      const contents = db
        .prepare(
          `SELECT cr.content_id AS id, cr.member_id, cr.content_type AS type, cr.topic_id, cr.title,
                  cr.subtitle, cr.category, cr.summary, cr.cover_url, cr.meta_json, cr.duration_seconds,
                  t.label AS topic_label, m.name AS member_name, t.sort_order AS topic_sort
           FROM content_ref cr
           JOIN topics t ON t.id = cr.topic_id
           JOIN members m ON m.id = cr.member_id
           WHERE cr.member_id = ?
           ORDER BY t.sort_order, cr.content_id`,
        )
        .all(member.id)
        .map((row) => ({
          ...contentSummary(row),
          type: row.type,
          topicId: row.topic_id,
          topicSort: row.topic_sort,
        }));
      return {
        id: member.id,
        name: member.name,
        fullName: member.full_name,
        kind: member.kind,
        status: member.status,
        slots: slots.map((slot) => ({
          id: slot.id,
          name: slot.name,
          pageType: slot.page_type,
          placement: slot.placement,
          spec: slot.spec,
          enabled: Boolean(slot.enabled),
        })),
        content: contents,
      };
    });
    return {
      users,
      sites,
      members,
      topics: db.prepare('SELECT id, label, description FROM topics ORDER BY sort_order').all(),
      weights: config.weights,
      threshold: config.interestThreshold,
      ruleVersion: config.ruleVersion,
      interest: {
        windowDays: config.interestWindowDays,
        halfLifeDays: config.interestHalfLifeDays,
        threshold: config.interestThreshold,
        productViewWeight: config.productViewWeight,
        recentHours: config.recentInterestHours,
      },
      pricing: {
        impressionPriceCents: config.impressionPriceCents,
        clickPriceCents: config.clickPriceCents,
      },
    };
  }

  function listDecisions(adminSession, query = {}) {
    requireAdmin(adminSession);
    const limit = Math.min(Math.max(safeInt(query.limit, 50), 1), 200);
    const offset = Math.max(safeInt(query.offset, 0), 0);
    const where = [];
    const params = [];
    if (query.status && ['FILLED', 'NO_FILL'].includes(query.status)) {
      where.push('r.status = ?');
      params.push(query.status);
    }
    if (query.siteId || query.memberId) {
      where.push('r.member_id = ?');
      params.push(query.siteId || query.memberId);
    }
    if (query.decisionNo) {
      where.push('r.decision_no = ?');
      params.push(String(query.decisionNo).trim());
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const rows = db
      .prepare(
        `SELECT r.*, s.name AS site_name, sl.name AS slot_name, c.title AS content_title,
                d.delivery_token, d.status AS delivery_status, d.impression_at, d.first_click_at, d.expires_at
         FROM ad_requests r
         LEFT JOIN members s ON s.id = r.member_id
         LEFT JOIN slots sl ON sl.id = r.slot_id
         LEFT JOIN content_ref c ON c.content_id = r.content_id
         LEFT JOIN ad_deliveries d ON d.id = r.delivery_id
         ${whereSql}
         ORDER BY r.created_at DESC, r.id DESC
         LIMIT ? OFFSET ?`,
      )
      .all(...params, limit, offset);
    const total = db.prepare(`SELECT COUNT(*) AS c FROM ad_requests r ${whereSql}`).get(...params).c;
    return {
      items: rows.map((row) => {
        const winner = parseJson(row.winner_json, null);
        const candidates = parseJson(row.candidates_json, []);
        const response = parseJson(row.response_json, {});
        return {
          decisionNo: row.decision_no,
          createdAt: row.created_at,
          businessDate: row.business_date,
          siteId: row.member_id,
          memberId: row.member_id,
          siteName: row.site_name,
          slotId: row.slot_id,
          slotName: row.slot_name,
          contentId: row.content_id,
          contentTitle: row.content_title,
          status: row.status,
          subject: maskSubject(row),
          ruleVersion: row.rule_version,
          candidateCount: Array.isArray(candidates) ? candidates.length : 0,
          eligibleCount: Array.isArray(candidates) ? candidates.filter((item) => item.eligible).length : 0,
          winner: winner
            ? {
                campaignId: winner.campaignId,
                campaignName: winner.campaignName,
                productId: winner.productId,
                productName: winner.productName,
                totalScore: winner.score?.total ?? null,
                personalized: Boolean(winner.personalized),
              }
            : null,
          adTitle: response.ad?.title || response.creative?.title || null,
          personalized: Boolean(response.personalized),
          deliveryStatus: row.delivery_status || null,
          impressionAt: row.impression_at || null,
          firstClickAt: row.first_click_at || null,
          expiresAt: row.expires_at || null,
          reasons: response.ad?.reasons || response.reasons || [],
        };
      }),
      total,
      limit,
      offset,
    };
  }

  function getDecision(adminSession, decisionNo) {
    requireAdmin(adminSession);
    const row = db
      .prepare(
        `SELECT r.*, s.name AS site_name, sl.name AS slot_name, c.title AS content_title,
                d.status AS delivery_status, d.impression_at, d.first_click_at, d.expires_at,
                d.impression_price_cents, d.click_price_cents, d.personalized AS delivery_personalized,
                d.creative_version AS delivery_creative_version
         FROM ad_requests r
         LEFT JOIN members s ON s.id = r.member_id
         LEFT JOIN slots sl ON sl.id = r.slot_id
         LEFT JOIN content_ref c ON c.content_id = r.content_id
         LEFT JOIN ad_deliveries d ON d.id = r.delivery_id
         WHERE r.decision_no = ?`,
      )
      .get(decisionNo);
    if (!row) throw notFound('决策记录不存在');
    const response = parseJson(row.response_json, {});
    const ad = response.ad ? { ...response.ad } : null;
    if (ad) {
      delete ad.deliveryToken;
      delete ad.clickUrl;
    }
    return {
      decisionNo: row.decision_no,
      createdAt: row.created_at,
      businessDate: row.business_date,
      siteId: row.member_id,
      memberId: row.member_id,
      siteName: row.site_name,
      slotId: row.slot_id,
      slotName: row.slot_name,
      contentId: row.content_id,
      contentTitle: row.content_title,
      pageTopic: row.page_topic,
      status: row.status,
      subject: maskSubject(row),
      ruleVersion: row.rule_version,
      requestId: row.request_id,
      candidates: parseJson(row.candidates_json, []),
      winner: parseJson(row.winner_json, null),
      decided: {
        ad,
        filled: Boolean(response.filled),
        reasons: response.reasons || [],
        fallback: response.fallback || null,
        personalized: Boolean(response.personalized),
      },
      delivery: row.delivery_status
        ? {
            status: row.delivery_status,
            impressionAt: row.impression_at || null,
            firstClickAt: row.first_click_at || null,
            expiresAt: row.expires_at,
            impressionPriceCents: row.impression_price_cents,
            clickPriceCents: row.click_price_cents,
            creativeVersion: row.delivery_creative_version,
          }
        : null,
    };
  }

  function ledgerTotals(whereSql, params) {
    return db
      .prepare(
        `SELECT COALESCE(SUM(CASE WHEN l.kind = 'impression' THEN 1 ELSE 0 END), 0) AS impressions,
                COALESCE(SUM(CASE WHEN l.kind = 'click' THEN 1 ELSE 0 END), 0) AS clicks,
                COALESCE(SUM(l.amount_cents), 0) AS spend_cents
         FROM billing_ledger l
         JOIN campaigns c ON c.id = l.campaign_id
         WHERE ${whereSql}`,
      )
      .get(...params);
  }

  function requestTotals(whereSql, params) {
    return db
      .prepare(
        `SELECT COUNT(*) AS requests,
                COALESCE(SUM(CASE WHEN status = 'FILLED' THEN 1 ELSE 0 END), 0) AS filled
         FROM ad_requests WHERE ${whereSql}`,
      )
      .get(...params);
  }

  function reportForRange(session, from, to, groupBy) {
    return reports.report(session, { from, to, groupBy });
  }

  function dashboard(session) {
    requireBackoffice(session);
    const nowDate = now();
    const today = businessDateOf(nowDate);
    const from = addDaysToDate(today, -6);
    const role = session.user.role;
    const memberId = session.user.memberId || null;
    const metrics = {};
    let trendReport;
    let breakdownReport;
    let pendingQueued = [];
    let reconciliation = null;

    if (role === 'admin') {
      const requests = requestTotals('business_date = ?', [today]);
      const deliveries = ledgerTotals('l.business_date = ?', [today]);
      const campaignItems = campaigns.listCampaigns(session, {}).items;
      const pending = campaignItems.filter((item) => item.effectiveStatus === 'PENDING_REVIEW');
      metrics.todayRequests = requests.requests;
      metrics.todayFilledRequests = requests.filled;
      metrics.fillRate = requests.requests > 0 ? requests.filled / requests.requests : null;
      metrics.todayImpressions = deliveries.impressions;
      metrics.todayClicks = deliveries.clicks;
      metrics.todayCtr = deliveries.impressions > 0 ? deliveries.clicks / deliveries.impressions : null;
      metrics.todaySpendCents = deliveries.spend_cents;
      metrics.todayAvgCpcCents = deliveries.clicks > 0 ? deliveries.spend_cents / deliveries.clicks : null;
      metrics.pendingReviewCount = pending.length;
      metrics.activeCampaignCount = campaignItems.filter((item) => item.effectiveStatus === 'ACTIVE').length;
      metrics.pausedCampaignCount = campaignItems.filter((item) => item.effectiveStatus === 'PAUSED').length;
      metrics.scheduledCampaignCount = campaignItems.filter((item) => item.effectiveStatus === 'SCHEDULED').length;
      metrics.totalCampaignCount = campaignItems.length;
      metrics.reservedCents = campaignItems.reduce((sum, item) => sum + item.reservedCents, 0);
      metrics.spentCents = campaignItems.reduce((sum, item) => sum + item.spentCents, 0);
      metrics.totalBudgetCents = campaignItems.reduce((sum, item) => sum + item.totalBudgetCents, 0);
      metrics.memberCount = db.prepare('SELECT COUNT(*) AS c FROM members').get().c;
      metrics.siteCount = db.prepare("SELECT COUNT(*) AS c FROM members WHERE kind = 'media'").get().c;
      metrics.slotCount = db.prepare('SELECT COUNT(*) AS c FROM slots').get().c;
      metrics.readerCount = db.prepare('SELECT COUNT(*) AS c FROM global_users').get().c;
      const todayShare = reportForRange(session, today, today, 'site');
      metrics.todayMediaShareCents = todayShare.totals.mediaShareCents;
      metrics.todayPlatformShareCents = todayShare.totals.platformShareCents;
      pendingQueued = pending.slice(0, 5);
      reconciliation = reports.reconcile();
      metrics.ledgerConsistent = reconciliation.consistent;
      trendReport = reportForRange(session, from, today, 'day');
      breakdownReport = reportForRange(session, from, today, 'site');
    } else if (role === 'advertiser') {
      const campaignItems = campaigns.listCampaigns(session, {}).items;
      const deliveries = ledgerTotals('l.business_date = ? AND l.member_id = ?', [today, 'taobaobao']);
      const pending = campaignItems.filter((item) => item.effectiveStatus === 'PENDING_REVIEW');
      metrics.todayImpressions = deliveries.impressions;
      metrics.todayClicks = deliveries.clicks;
      metrics.todayCtr = deliveries.impressions > 0 ? deliveries.clicks / deliveries.impressions : null;
      metrics.todaySpendCents = deliveries.spend_cents;
      metrics.todayAvgCpcCents = deliveries.clicks > 0 ? deliveries.spend_cents / deliveries.clicks : null;
      metrics.pendingReviewCount = pending.length;
      metrics.activeCampaignCount = campaignItems.filter((item) => item.effectiveStatus === 'ACTIVE').length;
      metrics.pausedCampaignCount = campaignItems.filter((item) => item.effectiveStatus === 'PAUSED').length;
      metrics.scheduledCampaignCount = campaignItems.filter((item) => item.effectiveStatus === 'SCHEDULED').length;
      metrics.totalCampaignCount = campaignItems.length;
      metrics.totalBudgetCents = campaignItems.reduce((sum, item) => sum + item.totalBudgetCents, 0);
      metrics.spentCents = campaignItems.reduce((sum, item) => sum + item.spentCents, 0);
      metrics.reservedCents = campaignItems.reduce((sum, item) => sum + item.reservedCents, 0);
      pendingQueued = pending.slice(0, 5);
      trendReport = reportForRange(session, from, today, 'day');
      breakdownReport = reportForRange(session, from, today, 'campaign');
    } else {
      const deliveries = ledgerTotals('l.business_date = ? AND l.member_id = ?', [today, memberId]);
      const requests = requestTotals('member_id = ? AND business_date = ?', [memberId, today]);
      metrics.todayRequests = requests.requests;
      metrics.todayFilledRequests = requests.filled;
      metrics.fillRate = requests.requests > 0 ? requests.filled / requests.requests : null;
      metrics.todayImpressions = deliveries.impressions;
      metrics.todayClicks = deliveries.clicks;
      metrics.todayCtr = deliveries.impressions > 0 ? deliveries.clicks / deliveries.impressions : null;
      metrics.todaySpendCents = deliveries.spend_cents;
      metrics.todayAvgCpcCents = deliveries.clicks > 0 ? deliveries.spend_cents / deliveries.clicks : null;
      metrics.enabledSlots = db.prepare('SELECT COUNT(*) AS c FROM slots WHERE member_id = ? AND enabled = 1').get(memberId).c;
      metrics.totalSlots = db.prepare('SELECT COUNT(*) AS c FROM slots WHERE member_id = ?').get(memberId).c;
      const todayReport = reportForRange(session, today, today, 'site');
      metrics.todayMediaShareCents = todayReport.totals.mediaShareCents;
      metrics.todayPlatformShareCents = todayReport.totals.platformShareCents;
      trendReport = reportForRange(session, from, today, 'day');
      breakdownReport = reportForRange(session, from, today, 'slot');
    }

    const byDate = new Map(trendReport.rows.map((row) => [row.date, row]));
    const trend = windowDates(today, 7).map((date) => {
      const row = byDate.get(date);
      return {
        date,
        impressions: row?.impressions || 0,
        clicks: row?.clicks || 0,
        spendCents: row?.spendCents || 0,
      };
    });

    const memberName = memberId ? db.prepare('SELECT name FROM members WHERE id = ?').get(memberId)?.name || memberId : null;
    return {
      generatedAt: nowDate.toISOString(),
      today,
      range: { from, to: today },
      role,
      metrics,
      trend,
      breakdown: {
        groupBy: breakdownReport.filters.groupBy,
        rows: breakdownReport.rows,
        totals: breakdownReport.totals,
      },
      pendingCampaigns: pendingQueued,
      reconciliation,
      site: role === 'publisher' ? { id: memberId, name: memberName } : null,
      member: role !== 'admin' ? { id: memberId, name: memberName } : null,
      organization: role === 'advertiser' ? { id: memberId, name: memberName } : null,
    };
  }

  return { labOptions, listDecisions, getDecision, dashboard, maskSubject };
}
