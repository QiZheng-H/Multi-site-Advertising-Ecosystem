import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CONTENT_SITE_IDS,
  DEFAULT_MEMBER_BASE_URLS,
  DEV_EMAIL_HASH_SECRET,
  DEV_REVIEW_CALLBACK_SECRET,
  DEV_SITE_KEYS,
} from '../../../packages/core/defaults.js';
import { PERSONALIZED_WEIGHTS } from '../../../packages/core/domain/recommendation.js';

export const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

function intEnv(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) ? value : fallback;
}

function numberEnv(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number.parseFloat(raw);
  return Number.isFinite(value) ? value : fallback;
}

function trimBaseUrl(value) {
  return String(value).replace(/\/+$/, '');
}

function siteKeysFromEnv() {
  return {
    taobaobao: process.env.TAOBAOBAO_SITE_KEY || DEV_SITE_KEYS.taobaobao,
    bilili: process.env.BILILI_SITE_KEY || DEV_SITE_KEYS.bilili,
    weibobo: process.env.WEIBOBO_SITE_KEY || DEV_SITE_KEYS.weibobo,
  };
}

function memberBaseUrlsFromEnv() {
  return {
    taobaobao: trimBaseUrl(process.env.TAOBAOBAO_PUBLIC_BASE_URL || DEFAULT_MEMBER_BASE_URLS.taobaobao),
    bilili: trimBaseUrl(process.env.BILILI_PUBLIC_BASE_URL || DEFAULT_MEMBER_BASE_URLS.bilili),
    weibobo: trimBaseUrl(process.env.WEIBOBO_PUBLIC_BASE_URL || DEFAULT_MEMBER_BASE_URLS.weibobo),
  };
}

/** MEDIA_SHARE_RATE accepts either a percentage (70) or a fraction (0.7). */
function mediaSharePercentFromEnv() {
  const value = numberEnv('MEDIA_SHARE_RATE', 70);
  return value <= 1 ? Math.round(value * 10000) / 100 : Math.min(100, Math.max(0, value));
}

export function loadConfig(overrides = {}) {
  const port = overrides.port ?? intEnv('ADS_PORT', intEnv('PORT', 3000));
  const siteKeys = { ...siteKeysFromEnv(), ...(overrides.siteKeys || {}) };
  for (const siteId of CONTENT_SITE_IDS) {
    if (!siteKeys[siteId] || String(siteKeys[siteId]).length < 12) {
      throw new Error(`站点 ${siteId} 的 SITE_KEY 未配置或过短（至少 12 个字符）`);
    }
  }
  const impressionPriceCents = overrides.impressionPriceCents ?? intEnv('IMPRESSION_PRICE_CENTS', 2);
  const clickPriceCents = overrides.clickPriceCents ?? intEnv('CLICK_PRICE_CENTS', 20);
  return {
    serviceName: 'zhitou-ads',
    port,
    host: overrides.host ?? '127.0.0.1',
    databasePath:
      overrides.databasePath ??
      process.env.ADS_DATABASE_PATH ??
      process.env.DATABASE_PATH ??
      path.join(ROOT_DIR, 'data', 'ads.sqlite'),
    webDir: overrides.webDir ?? path.join(ROOT_DIR, 'apps', 'ads', 'web', 'dist'),
    publicFallbackDir: overrides.publicFallbackDir ?? path.join(ROOT_DIR, 'web', 'public'),
    publicBaseUrl: trimBaseUrl(
      overrides.publicBaseUrl ??
        process.env.ADS_PUBLIC_BASE_URL ??
        process.env.PUBLIC_BASE_URL ??
        `http://127.0.0.1:${port}`,
    ),
    emailHashSecret:
      overrides.emailHashSecret ?? process.env.EMAIL_HASH_SECRET ?? DEV_EMAIL_HASH_SECRET,
    reviewCallbackSecret:
      overrides.reviewCallbackSecret ??
      process.env.ADS_REVIEW_CALLBACK_SECRET ??
      DEV_REVIEW_CALLBACK_SECRET,
    reviewCallbackIntervalMs:
      overrides.reviewCallbackIntervalMs ?? intEnv('ADS_REVIEW_CALLBACK_INTERVAL_MS', 5000),
    reviewCallbackTimeoutMs:
      overrides.reviewCallbackTimeoutMs ?? intEnv('ADS_REVIEW_CALLBACK_TIMEOUT_MS', 2000),
    reviewCallbackRetryMs:
      overrides.reviewCallbackRetryMs ?? intEnv('ADS_REVIEW_CALLBACK_RETRY_MS', 5000),
    siteKeys,
    memberBaseUrls: { ...memberBaseUrlsFromEnv(), ...(overrides.memberBaseUrls || {}) },
    impressionPriceCents,
    clickPriceCents,
    reservationSeconds: overrides.reservationSeconds ?? intEnv('RESERVATION_SECONDS', 120),
    clickAttributionSeconds:
      overrides.clickAttributionSeconds ?? intEnv('CLICK_ATTRIBUTION_SECONDS', 1800),
    releaseIntervalMs: overrides.releaseIntervalMs ?? intEnv('RELEASE_INTERVAL_MS', 5000),
    contentSyncIntervalMs: overrides.contentSyncIntervalMs ?? intEnv('CONTENT_SYNC_INTERVAL_MS', 30000),
    mediaSharePercent: overrides.mediaSharePercent ?? mediaSharePercentFromEnv(),
    mediaShareRate: overrides.mediaSharePercent ?? mediaSharePercentFromEnv(),
    ruleVersion: 'product-interest-v2',
    interestWindowDays: overrides.interestWindowDays ?? intEnv('INTEREST_WINDOW_DAYS', 30),
    interestHalfLifeDays: overrides.interestHalfLifeDays ?? numberEnv('INTEREST_HALF_LIFE_DAYS', 7),
    interestThreshold: overrides.interestThreshold ?? numberEnv('INTEREST_THRESHOLD', 0.1),
    recentInterestHours: overrides.recentInterestHours ?? numberEnv('RECENT_INTEREST_HOURS', 24),
    productViewWeight: overrides.productViewWeight ?? numberEnv('PRODUCT_VIEW_WEIGHT', 2),
    weights: { ...PERSONALIZED_WEIGHTS },
    maxReservationAttempts: 3,
    adminSessionHours: 24,
    seedIfEmpty: overrides.seedIfEmpty ?? true,
    serveStatic: overrides.serveStatic ?? true,
  };
}
