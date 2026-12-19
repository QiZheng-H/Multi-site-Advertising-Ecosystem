import {
  ApiError,
  badRequest,
  conflict,
  forbidden,
  notFound,
  requireNumber,
  requireString,
  unauthorized,
} from '../lib/errors.js';
import {
  businessDateOf,
  formatBeijing,
} from '../lib/time.js';
import {
  aggregateInterest,
  interestOf,
  profileWindowStart,
} from '../domain/recommendation.js';
import { getContentRow, getUserRow, requireContentSession, serializeUser } from './helpers.js';
import { transaction } from '../db.js';

const ACTION_LABELS = {
  read: '有效阅读',
  finish: '读完文章',
  listen: '完整收听',
  favorite: '收藏',
  favorite_remove: '取消收藏',
};

function clampSeconds(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(value, 24 * 60 * 60));
}

function parseMeta(metaJson) {
  try {
    return JSON.parse(metaJson || '{}');
  } catch {
    return {};
  }
}

/**
 * Handles personalization consent, effective behavior events, favorites and
 * the per-user interest profile. Only persisted interest_contributions feed
 * the recommendation model; exposure/click data is deliberately excluded.
 */
export function createInterestService({ db, config, now }) {
  const topicRows = () => db.prepare('SELECT id, label, description, sort_order FROM topics ORDER BY sort_order').all();
  const siteRows = () => db.prepare('SELECT id, name, full_name FROM sites').all();

  function contributionRowsFor(userId, consentVersion) {
    return db
      .prepare(
        `SELECT site_id, content_id, topic_id, action, amount, business_date
         FROM interest_contributions
         WHERE user_id = ? AND consent_version = ?
         ORDER BY id`,
      )
      .all(userId, consentVersion)
      .map((row) => ({
        siteId: row.site_id,
        contentId: row.content_id,
        topicId: row.topic_id,
        action: row.action,
        amount: row.amount,
        businessDate: row.business_date,
      }));
  }

  /** Internal profile with aggregate plus the rows used to build it. */
  function profileForUser(userRow, { excludeSites = [], baseline = false, nowDate } = {}) {
    const today = nowDate || businessDateOf(now());
    const enabled = Boolean(userRow.personalization_enabled);
    const rows = enabled ? contributionRowsFor(userRow.id, userRow.consent_version) : [];
    const aggregate = aggregateInterest(rows, {
      todayDate: today,
      windowDays: config.interestWindowDays,
      halfLifeDays: config.interestHalfLifeDays,
      excludeSites: enabled ? excludeSites : [],
    });
    const baselineAggregate = baseline && enabled
      ? aggregateInterest(rows, {
          todayDate: today,
          windowDays: config.interestWindowDays,
          halfLifeDays: config.interestHalfLifeDays,
          excludeSites: [],
        })
      : aggregate;
    return {
      enabled,
      todayDate: today,
      contributions: rows,
      aggregate,
      baselineAggregate,
    };
  }

  function decorateAggregate(aggregate) {
    const topicsById = new Map(topicRows().map((row) => [row.id, row]));
    const sitesById = new Map(siteRows().map((row) => [row.id, row]));
    const topics = [...topicsById.values()].map((topic) => {
      const topicAggregate = aggregate.topics[topic.id] || { raw: 0, interest: 0, bySite: {}, sourceSites: [] };
      const bySite = Object.entries(topicAggregate.bySite)
        .map(([siteId, site]) => ({
          siteId,
          siteName: sitesById.get(siteId)?.full_name || sitesById.get(siteId)?.name || siteId,
          raw: site.raw,
          actions: Object.entries(site.actions)
            .map(([action, amount]) => ({
              action,
              label: ACTION_LABELS[action] || action,
              amount,
            }))
            .sort((a, b) => b.amount - a.amount),
          contributors: site.contributors,
        }))
        .sort((a, b) => b.raw - a.raw);
      return {
        id: topic.id,
        label: topic.label,
        description: topic.description,
        raw: topicAggregate.raw,
        interest: topicAggregate.interest,
        sourceSites: (topicAggregate.sourceSites || []).map((siteId) => ({
          siteId,
          siteName: sitesById.get(siteId)?.full_name || siteId,
        })),
        bySite,
      };
    });
    return {
      totalRaw: aggregate.totalRaw,
      denominator: aggregate.denominator,
      topics,
    };
  }

  function emptyAggregate() {
    return aggregateInterest([], {
      todayDate: businessDateOf(now()),
      windowDays: config.interestWindowDays,
      halfLifeDays: config.interestHalfLifeDays,
    });
  }

  /** The effective aggregate used by ranking. Disabled personalization returns a zero profile. */
  function effectiveProfile(userRow, options = {}) {
    if (!userRow || !userRow.personalization_enabled) {
      return emptyAggregate();
    }
    return profileForUser(userRow, options).aggregate;
  }

  function profileResponseForUser(userRow, options = {}) {
    const profile = profileForUser(userRow, options);
    return {
      enabled: profile.enabled,
      todayDate: profile.todayDate,
      windowDays: config.interestWindowDays,
      windowStart: profileWindowStart(profile.todayDate, config.interestWindowDays),
      halfLifeDays: config.interestHalfLifeDays,
      threshold: config.interestThreshold,
      ...decorateAggregate(profile.aggregate),
      baseline: options.baseline
        ? decorateAggregate(profile.baselineAggregate)
        : undefined,
      contributions: profile.contributions,
    };
  }

  function recentEvents(userRow, limit = 40) {
    if (!userRow.personalization_enabled) return [];
    return db
      .prepare(
        `SELECT b.id, b.event_id, b.site_id, b.content_id, b.topic_id, b.action, b.amount, b.counted,
                b.reason, b.business_date, b.meta_json, b.created_at,
                c.title AS content_title, t.label AS topic_label, s.name AS site_name
         FROM behavior_events b
         JOIN content c ON c.id = b.content_id
         JOIN topics t ON t.id = b.topic_id
         JOIN sites s ON s.id = b.site_id
         WHERE b.user_id = ? AND b.consent_version = ?
         ORDER BY b.created_at DESC, b.id DESC
         LIMIT ?`,
      )
      .all(userRow.id, userRow.consent_version, limit)
      .map((row) => ({
        id: row.id,
        eventId: row.event_id,
        siteId: row.site_id,
        siteName: row.site_name,
        contentId: row.content_id,
        contentTitle: row.content_title,
        topicId: row.topic_id,
        topicLabel: row.topic_label,
        action: row.action,
        actionLabel: ACTION_LABELS[row.action] || row.action,
        amount: row.amount,
        counted: Boolean(row.counted),
        reason: row.reason,
        businessDate: row.business_date,
        createdAt: row.created_at,
        meta: parseMeta(row.meta_json),
      }));
  }

  function eventSummaryForDuplicate(userRow, eventRow) {
    const content = getContentRow(db, eventRow.content_id);
    return {
      counted: Boolean(eventRow.counted),
      amount: eventRow.amount,
      eventId: eventRow.event_id,
      action: eventRow.action,
      topicId: eventRow.topic_id,
      topicLabel: content?.topic_label || null,
      contentId: eventRow.content_id,
      consentVersion: eventRow.consent_version,
      duplicate: true,
      reason: eventRow.reason || 'EVENT_ALREADY_RECORDED',
      businessDate: eventRow.business_date,
    };
  }

  function requireUserForEvent(session) {
    requireContentSession(session, { user: true });
    const userRow = getUserRow(db, session.userId);
    if (!userRow) throw unauthorized();
    return userRow;
  }

  function ensureConsentVersion(userRow, consentVersion) {
    if (!Number.isInteger(consentVersion)) {
      throw badRequest('INVALID_INPUT', '缺少授权版本 consentVersion');
    }
    if (consentVersion !== userRow.consent_version) {
      throw conflict('STALE_CONSENT_VERSION', '个性化版本已更新，旧行为已失效，请刷新页面后重试');
    }
  }

  function requireEnabled(userRow) {
    if (!userRow.personalization_enabled) {
      throw conflict('PERSONALIZATION_OFF', '尚未开启跨站个性化，本次行为未计入兴趣');
    }
  }

  function assertContentInSession(session, content) {
    if (content.site_id !== session.context) {
      throw forbidden('只能操作当前站点的内容');
    }
  }

  function normalizeBehavior(content, userRow, body) {
    const action = requireString(body.action, 'action', { min: 1, max: 32 });
    const meta = parseMeta(content.meta_json);
    if (action === 'read') {
      if (!['book', 'article'].includes(content.type)) {
        throw badRequest('UNSUPPORTED_ACTION', '只有图书试读或新闻正文可以记录有效阅读');
      }
      const seconds = requireNumber(body.seconds, 'seconds', { min: 0, max: 24 * 60 * 60 });
      if (seconds < 20) {
        throw badRequest('INSUFFICIENT_EFFECTIVE_TIME', '需要前台有效阅读至少 20 秒');
      }
      return {
        normalizedAction: 'read',
        amount: 1,
        meta: { seconds, contentType: content.type },
        dedupeKey: `read:${userRow.consent_version}:user:${userRow.id}:content:${content.id}:date:${body.businessDate}`,
      };
    }
    if (action === 'finish') {
      if (content.type !== 'article') {
        throw badRequest('UNSUPPORTED_ACTION', '只有新闻文章可以记录读完');
      }
      const seconds = requireNumber(body.seconds, 'seconds', { min: 0, max: 24 * 60 * 60 });
      const progressPercent = requireNumber(body.progressPercent, 'progressPercent', { min: 0, max: 100 });
      if (seconds < 20) throw badRequest('INSUFFICIENT_EFFECTIVE_TIME', '读完判断需要至少 20 秒有效阅读');
      if (progressPercent < 90) throw badRequest('INSUFFICIENT_PROGRESS', '需要阅读进度达到 90%');
      return {
        normalizedAction: 'finish',
        amount: 2,
        meta: { seconds, progressPercent },
        dedupeKey: `finish:${userRow.consent_version}:user:${userRow.id}:content:${content.id}:date:${body.businessDate}`,
        requiresRead: true,
      };
    }
    if (action === 'listen') {
      if (content.type !== 'podcast') {
        throw badRequest('UNSUPPORTED_ACTION', '只有播客单集可以记录收听');
      }
      const durationSeconds = Number(meta.durationSeconds || 0);
      const listenedSeconds = requireNumber(body.listenedSeconds, 'listenedSeconds', { min: 0, max: 24 * 60 * 60 });
      if (!(durationSeconds > 0)) throw badRequest('INVALID_CONTENT', '该单集缺少音频时长');
      if (listenedSeconds < durationSeconds * 0.5) {
        throw badRequest('INSUFFICIENT_LISTEN_TIME', '实际播放时长需达到单集的 50%');
      }
      return {
        normalizedAction: 'listen',
        amount: 3,
        meta: { listenedSeconds, durationSeconds, showName: meta.showName || '' },
        dedupeKey: `listen:${userRow.consent_version}:user:${userRow.id}:content:${content.id}:date:${body.businessDate}`,
      };
    }
    throw badRequest('UNSUPPORTED_ACTION', '不支持的互动类型');
  }

  /**
   * Record a reading/finish/listen behavior. Event IDs and behavior dedupe keys
   * are both enforced, so retries and duplicate reports never add twice.
   */
  function recordEvent(session, input = {}) {
    const userRow = requireUserForEvent(session);
    ensureConsentVersion(userRow, input.consentVersion);
    requireEnabled(userRow);
    const eventId = requireString(input.eventId, 'eventId', { min: 8, max: 160 });
    const contentId = requireString(input.contentId, 'contentId', { min: 1, max: 160 });
    const content = getContentRow(db, contentId);
    if (!content) throw notFound('内容不存在');
    assertContentInSession(session, content);

    const existingEvent = db.prepare('SELECT * FROM behavior_events WHERE event_id = ?').get(eventId);
    if (existingEvent) {
      if (existingEvent.user_id !== userRow.id) {
        throw conflict('EVENT_ID_CONFLICT', '事件编号已被占用');
      }
      return eventSummaryForDuplicate(userRow, existingEvent);
    }
    if (!input.consentVersion) {
      throw badRequest('INVALID_INPUT', '缺少授权版本');
    }

    const businessDate = businessDateOf(now());
    const nowIso = now().toISOString();
    const behavior = normalizeBehavior(content, userRow, { ...input, businessDate });

    return transaction(db, () => {
        const existingContribution = db
          .prepare('SELECT id FROM interest_contributions WHERE dedupe_key = ?')
          .get(behavior.dedupeKey);
        if (behavior.requiresRead) {
          const readKey = `read:${userRow.consent_version}:user:${userRow.id}:content:${content.id}:date:${businessDate}`;
          const readContribution = db.prepare('SELECT id FROM interest_contributions WHERE dedupe_key = ?').get(readKey);
          if (!readContribution) {
            throw new ApiError(409, 'READ_REQUIRED', '请先完成至少 20 秒的有效阅读，再记录读完');
          }
        }
        const counted = !existingContribution;
        const reason = counted ? null : 'DUPLICATE_BEHAVIOR_TODAY';
        db.prepare(
          `INSERT INTO behavior_events (event_id, user_id, consent_version, context, site_id, content_id, topic_id,
                                        action, amount, counted, reason, business_date, meta_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          eventId,
          userRow.id,
          userRow.consent_version,
          session.context,
          content.site_id,
          content.id,
          content.topic_id,
          behavior.normalizedAction,
          behavior.amount,
          counted ? 1 : 0,
          reason,
          businessDate,
          JSON.stringify(behavior.meta),
          nowIso,
        );
        if (counted) {
          db.prepare(
            `INSERT INTO interest_contributions (user_id, consent_version, site_id, content_id, topic_id, action, amount,
                                                 business_date, dedupe_key, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).run(
            userRow.id,
            userRow.consent_version,
            content.site_id,
            content.id,
            content.topic_id,
            behavior.normalizedAction,
            behavior.amount,
            businessDate,
            behavior.dedupeKey,
            nowIso,
          );
        }
        return {
          counted,
          amount: behavior.amount,
          eventId,
          action: behavior.normalizedAction,
          topicId: content.topic_id,
          topicLabel: content.topic_label,
          contentId: content.id,
          consentVersion: userRow.consent_version,
          duplicate: false,
          reason: counted ? null : 'DUPLICATE_BEHAVIOR_TODAY',
          businessDate,
        };
    });
  }

  /**
   * Favorites are part of the site's content library and remain available when
   * personalization is off. Only while personalization is enabled does adding
   * or removing a favorite change interest_contributions. No behavior event or
   * profile contribution is written while consent is disabled.
   */
  function toggleFavorite(session, input = {}) {
    const userRow = requireUserForEvent(session);
    const contentId = requireString(input.contentId, 'contentId', { min: 1, max: 160 });
    const eventId = requireString(input.eventId, 'eventId', { min: 8, max: 160 });
    if (typeof input.favorite !== 'boolean') throw badRequest('INVALID_INPUT', 'favorite 必须为布尔值');
    ensureConsentVersion(userRow, input.consentVersion);
    const content = getContentRow(db, contentId);
    if (!content) throw notFound('内容不存在');
    assertContentInSession(session, content);
    const desired = input.favorite;
    const nowDate = now();
    const nowIso = nowDate.toISOString();
    const businessDate = businessDateOf(nowDate);
    const dedupeKey = `favorite:${userRow.consent_version}:user:${userRow.id}:content:${content.id}`;

    return transaction(db, () => {
        const existingEvent = db.prepare('SELECT * FROM behavior_events WHERE event_id = ?').get(eventId);
        if (existingEvent) {
          if (existingEvent.user_id !== userRow.id) throw conflict('EVENT_ID_CONFLICT', '事件编号已被占用');
          const favorite = Boolean(
            db.prepare('SELECT 1 FROM favorites WHERE user_id = ? AND content_id = ?').get(userRow.id, content.id),
          );
          return {
            favorite,
            counted: false,
            amount: 0,
            eventId,
            action: existingEvent.action,
            topicId: content.topic_id,
            topicLabel: content.topic_label,
            consentVersion: userRow.consent_version,
            duplicate: true,
            reason: 'EVENT_ALREADY_RECORDED',
          };
        }

        const existingFavorite = db
          .prepare('SELECT 1 FROM favorites WHERE user_id = ? AND content_id = ?')
          .get(userRow.id, content.id);
        let counted = false;
        let amount = 0;
        let action = desired ? 'favorite' : 'favorite_remove';
        let reason = null;

        if (desired) {
          if (existingFavorite) {
            action = 'favorite';
            reason = 'ALREADY_FAVORITE';
          } else {
            db.prepare('INSERT INTO favorites (user_id, content_id, created_at) VALUES (?, ?, ?)').run(
              userRow.id,
              content.id,
              nowIso,
            );
            if (userRow.personalization_enabled) {
              const existingContribution = db
                .prepare('SELECT id FROM interest_contributions WHERE dedupe_key = ?')
                .get(dedupeKey);
              if (!existingContribution) {
                db.prepare(
                  `INSERT INTO interest_contributions (user_id, consent_version, site_id, content_id, topic_id, action, amount,
                                                       business_date, dedupe_key, created_at)
                   VALUES (?, ?, ?, ?, ?, 'favorite', 4, ?, ?, ?)`,
                ).run(
                  userRow.id,
                  userRow.consent_version,
                  content.site_id,
                  content.id,
                  content.topic_id,
                  businessDate,
                  dedupeKey,
                  nowIso,
                );
                counted = true;
                amount = 4;
              } else {
                reason = 'FAVORITE_ALREADY_COUNTED';
              }
            } else {
              reason = 'PERSONALIZATION_OFF';
            }
          }
        } else if (existingFavorite) {
          db.prepare('DELETE FROM favorites WHERE user_id = ? AND content_id = ?').run(userRow.id, content.id);
          if (userRow.personalization_enabled) {
            const removed = db.prepare('DELETE FROM interest_contributions WHERE dedupe_key = ?').run(dedupeKey);
            counted = Number(removed.changes) > 0;
          } else {
            reason = 'PERSONALIZATION_OFF';
          }
        } else {
          action = 'favorite_remove';
          reason = 'NOT_FAVORITE';
        }

        if (userRow.personalization_enabled) {
          db.prepare(
            `INSERT INTO behavior_events (event_id, user_id, consent_version, context, site_id, content_id, topic_id,
                                          action, amount, counted, reason, business_date, meta_json, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).run(
            eventId,
            userRow.id,
            userRow.consent_version,
            session.context,
            content.site_id,
            content.id,
            content.topic_id,
            action,
            desired ? 4 : 0,
            counted ? 1 : 0,
            reason,
            businessDate,
            JSON.stringify({}),
            nowIso,
          );
        }

        return {
          favorite: desired,
          counted,
          amount,
          eventId,
          action,
          topicId: content.topic_id,
          topicLabel: content.topic_label,
          consentVersion: userRow.consent_version,
          duplicate: false,
          reason,
        };
    });
  }

  function updatePersonalization(session, input = {}) {
    const userRow = requireUserForEvent(session);
    const hasEnabled = typeof input.enabled === 'boolean';
    const clearHistory = input.clearHistory === true;
    if (!hasEnabled && !clearHistory) {
      throw badRequest('INVALID_INPUT', '请提供 enabled 或 clearHistory');
    }
    if (input.clearHistory !== undefined && typeof input.clearHistory !== 'boolean') {
      throw badRequest('INVALID_INPUT', 'clearHistory 必须为布尔值');
    }
    const nowIso = now().toISOString();
    let cleared = false;
    let newVersion = userRow.consent_version;
    transaction(db, () => {
      if (clearHistory) {
        newVersion = userRow.consent_version + 1;
        db.prepare('DELETE FROM interest_contributions WHERE user_id = ?').run(userRow.id);
        db.prepare('DELETE FROM behavior_events WHERE user_id = ?').run(userRow.id);
        db.prepare('DELETE FROM favorites WHERE user_id = ?').run(userRow.id);
        cleared = true;
      }
      if (hasEnabled) {
        db.prepare(
          'UPDATE users SET personalization_enabled = ?, consent_version = ?, preferences_updated_at = ? WHERE id = ?',
        ).run(input.enabled ? 1 : 0, newVersion, nowIso, userRow.id);
      } else if (clearHistory) {
        db.prepare('UPDATE users SET consent_version = ?, preferences_updated_at = ? WHERE id = ?').run(
          newVersion,
          nowIso,
          userRow.id,
        );
      }
    });
    const updated = getUserRow(db, userRow.id);
    return {
      user: serializeUser(updated),
      cleared,
      consentVersion: newVersion,
      enabled: Boolean(updated.personalization_enabled),
    };
  }

  function getMyInterest(session) {
    const sessionInfo = requireContentSession(session, { user: true });
    const userRow = getUserRow(db, session.userId);
    if (!userRow) throw unauthorized();
    return {
      active: Boolean(userRow.personalization_enabled),
      ...profileResponseForUser(userRow, { baseline: false }),
      recentEvents: recentEvents(userRow),
      actionCatalog: Object.entries({
        read: { label: '有效试读或新闻正文有效阅读 20 秒', points: 1 },
        finish: { label: '新闻读完 90% 且有效阅读满 20 秒', points: 2 },
        listen: { label: '播客实际播放达到单集 50%', points: 3 },
        favorite: { label: '收藏任意内容', points: 4 },
      }).map(([action, value]) => ({ action, ...value })),
      frequencyScope: userRow.personalization_enabled ? 'account' : 'site_session',
      siteContext: sessionInfo.context,
    };
  }

  function getFavorites(session) {
    requireContentSession(session, { user: true });
    return db
      .prepare(
        `SELECT f.content_id, f.created_at, c.title, c.site_id, c.type, c.topic_id, c.cover_url
         FROM favorites f JOIN content c ON c.id = f.content_id
         WHERE f.user_id = ?
         ORDER BY f.created_at DESC`,
      )
      .all(session.userId)
      .map((row) => ({
        contentId: row.content_id,
        title: row.title,
        siteId: row.site_id,
        type: row.type,
        topicId: row.topic_id,
        coverUrl: row.cover_url,
        createdAt: row.created_at,
      }));
  }

  return {
    profileForUser,
    effectiveProfile,
    profileResponseForUser,
    decorateAggregate,
    recentEvents,
    recordEvent,
    toggleFavorite,
    updatePersonalization,
    getMyInterest,
    getFavorites,
    interestOf,
    actionLabels: ACTION_LABELS,
  };
}
