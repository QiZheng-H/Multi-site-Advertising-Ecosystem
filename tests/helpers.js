import { loadConfig } from '../server/config.js';
import { openDatabase } from '../server/db.js';
import { seedDatabase } from '../server/seed.js';
import { createAllianceServer } from '../server/app.js';
import { hashPassword } from '../server/lib/security.js';

export const TEST_NOW = new Date('2026-12-17T01:30:00+08:00');
const TEST_PASSWORD_HASH = hashPassword('demo123');

export async function createTestEnvironment(options = {}) {
  const {
    seed = true,
    seedNow = TEST_NOW,
    configOverrides = {},
    clock: providedClock = null,
  } = options;
  const clock = providedClock || { value: new Date(seedNow) };
  const config = loadConfig({
    databasePath: ':memory:',
    serveStatic: false,
    ...configOverrides,
  });
  const db = openDatabase(':memory:');
  if (seed) seedDatabase(db, { now: seedNow });
  const nowFn = () => new Date(clock.value);
  const { server, services } = createAllianceServer({ db, config, now: nowFn, serveStatic: false });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const base = `http://127.0.0.1:${address.port}`;

  async function call(path, { token, method = 'GET', body, headers = {}, redirect = 'manual' } = {}) {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      redirect,
    });
    const text = await response.text();
    let data;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    return { status: response.status, data, headers: response.headers };
  }

  async function login(site, identifier, password) {
    const email = String(identifier).includes('@')
      ? String(identifier).trim().toLowerCase()
      : `${String(identifier).trim().toLowerCase()}@zhitou.test`;
    const result = await call('/api/auth/login', {
      method: 'POST',
      body: { site, email, password: password || (identifier === 'admin' ? 'admin123' : 'demo123') },
    });
    if (result.status !== 200) {
      throw new Error(`login failed ${site}/${identifier}: ${result.status} ${JSON.stringify(result.data)}`);
    }
    return result.data.token;
  }

  async function guest(site) {
    const result = await call('/api/auth/guest', { method: 'POST', body: { site } });
    if (result.status !== 200) throw new Error(`guest failed: ${result.status}`);
    return result.data.token;
  }

  function insertReader(username, { personalizationEnabled = true, displayName = username } = {}) {
    const result = db
      .prepare(
        `INSERT INTO users (username, email, password_hash, display_name, role, personalization_enabled, consent_version, created_at)
         VALUES (?, ?, ?, ?, 'reader', ?, 1, ?)`,
      )
      .run(
        username,
        `${String(username).trim().toLowerCase()}@zhitou.test`,
        TEST_PASSWORD_HASH,
        displayName,
        personalizationEnabled ? 1 : 0,
        new Date(seedNow).toISOString(),
      );
    return Number(result.lastInsertRowid);
  }

  async function sessionForUser(userId, site) {
    return services.auth.issueSessionForUser(userId, site).token;
  }

  async function close() {
    await new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections?.();
    });
    try {
      db.close();
    } catch {
      // ignore
    }
  }

  async function contentList(site, token) {
    const result = await call(`/api/content?site=${site}`, { token });
    return result.data.content;
  }

  return {
    base,
    server,
    services,
    db,
    clock,
    config,
    call,
    login,
    guest,
    insertReader,
    sessionForUser,
    close,
    contentList,
    seedNow,
    setNow(date) {
      clock.value = new Date(date);
    },
  };
}

export function loginCredentials(username, role) {
  return {
    email: String(username).includes('@')
      ? String(username).trim().toLowerCase()
      : `${String(username).trim().toLowerCase()}@zhitou.test`,
    password: username === 'admin' ? 'admin123' : 'demo123',
  };
}
