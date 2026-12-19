import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function intEnv(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) ? value : fallback;
}

export function loadConfig(overrides = {}) {
  const cpmCents = overrides.cpmCents ?? intEnv('CPM_CENTS', 2000);
  return {
    port: overrides.port ?? intEnv('PORT', 3000),
    host: overrides.host ?? process.env.HOST ?? '0.0.0.0',
    databasePath: overrides.databasePath ?? process.env.DATABASE_PATH ?? path.join(ROOT_DIR, 'data', 'alliance.sqlite'),
    webDir: overrides.webDir ?? path.join(ROOT_DIR, 'web', 'dist'),
    publicFallbackDir: path.join(ROOT_DIR, 'web', 'public'),
    cpmCents,
    impressionPriceCents: overrides.impressionPriceCents ?? Math.max(1, Math.round(cpmCents / 1000)),
    reservationSeconds: overrides.reservationSeconds ?? intEnv('RESERVATION_SECONDS', 120),
    releaseIntervalMs: overrides.releaseIntervalMs ?? intEnv('RELEASE_INTERVAL_MS', 5000),
    mediaSharePercent: overrides.mediaSharePercent ?? 70,
    ruleVersion: 'relevance-v1',
    interestWindowDays: 30,
    interestHalfLifeDays: 7,
    interestThreshold: 0.15,
    weights: { interest: 60, pageMatch: 30, priority: 10 },
    maxReservationAttempts: 3,
    sessionDays: 30,
    adminSessionHours: 24,
    seedIfEmpty: true,
    serveStatic: true,
  };
}
