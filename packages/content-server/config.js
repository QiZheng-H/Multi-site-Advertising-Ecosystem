import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CONTENT_SITE_IDS,
  CONTENT_SITE_PORTS,
  DEV_REVIEW_CALLBACK_SECRET,
  DEV_SITE_KEYS,
} from '../core/defaults.js';

export const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function intEnv(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) ? value : fallback;
}

function trimBaseUrl(value) {
  return String(value).replace(/\/+$/, '');
}

export function loadContentConfig(siteId, overrides = {}) {
  if (!CONTENT_SITE_IDS.includes(siteId)) throw new Error(`未知内容站：${siteId}`);
  const envPrefix = siteId.toUpperCase();
  const port = overrides.port ?? intEnv(`${envPrefix}_PORT`, intEnv('PORT', CONTENT_SITE_PORTS[siteId]));
  const siteKey =
    overrides.siteKey ||
    process.env[`${envPrefix}_SITE_KEY`] ||
    process.env.SITE_KEY ||
    DEV_SITE_KEYS[siteId];
  return {
    serviceName: `zhitou-${siteId}`,
    siteId,
    port,
    host: overrides.host ?? '127.0.0.1',
    databasePath:
      overrides.databasePath ??
      process.env[`${envPrefix}_DATABASE_PATH`] ??
      process.env.DATABASE_PATH ??
      path.join(ROOT_DIR, 'data', `${siteId}.sqlite`),
    webDir: overrides.webDir ?? path.join(ROOT_DIR, 'apps', siteId, 'web', 'dist'),
    publicFallbackDir: overrides.publicFallbackDir ?? path.join(ROOT_DIR, 'web', 'public'),
    publicBaseUrl: trimBaseUrl(
      overrides.publicBaseUrl ??
        process.env[`${envPrefix}_PUBLIC_BASE_URL`] ??
        process.env.PUBLIC_BASE_URL ??
        `http://127.0.0.1:${port}`,
    ),
    adsBaseUrl: trimBaseUrl(overrides.adsBaseUrl ?? process.env.ADS_BASE_URL ?? 'http://127.0.0.1:3000'),
    siteKey,
    reviewCallbackSecret:
      overrides.reviewCallbackSecret ??
      process.env.ADS_REVIEW_CALLBACK_SECRET ??
      DEV_REVIEW_CALLBACK_SECRET,
    sessionDays: 30,
    contentSyncIntervalMs:
      overrides.contentSyncIntervalMs ?? intEnv('CONTENT_SYNC_INTERVAL_MS', 30000),
    adsRequestTimeoutMs: overrides.adsRequestTimeoutMs ?? intEnv('ADS_REQUEST_TIMEOUT_MS', 3000),
    syncContentRef: overrides.syncContentRef ?? process.env.SYNC_CONTENT_REF !== 'false',
    seedIfEmpty: overrides.seedIfEmpty ?? true,
    serveStatic: overrides.serveStatic ?? true,
  };
}
