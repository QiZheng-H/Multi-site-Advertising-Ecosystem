#!/usr/bin/env node
/**
 * 知投 · 三站广告联盟 — 决策接口压测脚本（纯 Node.js，不依赖 k6/JMeter）
 *
 * 为什么要自带压测器：验收环境通常只装了 Node，本脚本用可复现的方式完成
 * “多计划分散负载 / 单一热门计划”两类请求，并在结束后校验预算、流水与频次
 * 不变量。每轮使用独立数据库，互不影响。
 *
 * 运行：
 *   npm run loadtest
 *   LOADTEST_QUICK=1 npm run loadtest   # 约 1/4 时长的开发机自检
 *
 * 可选环境变量：
 *   LOADTEST_USERS=200                 压测账号数
 *   LOADTEST_PORT=3456                 服务端口（默认自动寻找空闲端口）
 *   LOADTEST_DURATION=10               每个决策阶段的时长（秒）
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { loadConfig } from '../server/config.js';
import { openDatabase } from '../server/db.js';
import { seedDatabase } from '../server/seed.js';
import { createServices } from '../server/services/index.js';
import { createReportService } from '../server/services/reports.js';
import { hashPassword } from '../server/lib/security.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RESULTS_DIR = path.join(ROOT, 'results');
const TMP_DIR = path.join(ROOT, '.tmp');
const QUICK = process.env.LOADTEST_QUICK === '1';
const USER_COUNT = Math.max(10, Number.parseInt(process.env.LOADTEST_USERS || '200', 10));
const DURATION = QUICK ? Math.max(2, Math.round(Number(process.env.LOADTEST_DURATION || '10') / 3)) : Number(process.env.LOADTEST_DURATION || '10');
const TOPICS = ['finance', 'tech', 'travel', 'culture', 'sports', 'food'];

function log(message) {
  console.log(message);
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
}

async function waitForHealth(baseUrl, timeoutMs = 15000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(`${baseUrl}/api/health`);
      if (response.ok) return;
    } catch {
      // retry
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error('服务未能在 15 秒内就绪');
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)];
}

function circularMean(values) {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function prepareFixtureDatabase(mode, dbPath) {
  const config = loadConfig({ databasePath: dbPath });
  const now = new Date();
  const db = openDatabase(dbPath);
  seedDatabase(db, { now });
  const fixture = {
    users: [],
    campaigns: [],
    contexts: mode === 'multi' ? TOPICS : ['tech'],
  };

  const passwordHash = hashPassword('demo123');
  const insertUser = db.prepare(
    `INSERT INTO users (username, email, password_hash, display_name, role, personalization_enabled, consent_version, created_at)
     VALUES (?, ?, ?, ?, 'reader', 1, 1, ?)`,
  );
  for (let i = 0; i < USER_COUNT; i += 1) {
    const name = `lt_${mode}_${String(i).padStart(3, '0')}`;
    const result = insertUser.run(name, `${name}@loadtest.zhitou.test`, passwordHash, `压测用户${i}`, now.toISOString());
    fixture.users.push(Number(result.lastInsertRowid));
  }

  const startAt = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const endAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();
  const nowIso = now.toISOString();
  const insertCampaign = db.prepare(
    `INSERT INTO campaigns (name, advertiser_org_id, topic_id, review_status, paused, start_at, end_at,
                            total_budget_cents, spent_cents, reserved_cents, frequency_per_day, priority,
                            creative_version, created_at, updated_at)
     VALUES (?, 'code_academy', ?, 'APPROVED', 0, ?, ?, ?, 0, 0, ?, 1.0, 1, ?, ?)`,
  );
  const insertCreative = db.prepare(
    `INSERT INTO campaign_creatives (campaign_id, slot_id, title, body, cta_text, landing_url, image_url, created_at, updated_at)
     VALUES (?, 'zhoubao_feed', ?, ?, '查看详情', ?, '/media/ads/code-course.svg', ?, ?)`,
  );
  for (const topic of fixture.contexts) {
    const name = `压测-${mode === 'multi' ? '多计划' : '单计划'}-${topic}`;
    const result = insertCampaign.run(
      name,
      topic,
      startAt,
      endAt,
      100_000_000,
      100_000,
      nowIso,
      nowIso,
    );
    const campaignId = Number(result.lastInsertRowid);
    insertCreative.run(
      campaignId,
      `压测标题-${mode}-${topic}`,
      `压测正文-${mode}-${topic}，用于观察高并发下的决策与预占。`,
      `/landing/loadtest-${mode}-${topic}`,
      nowIso,
      nowIso,
    );
    fixture.campaigns.push({ id: campaignId, name, topic });
  }

  const services = createServices({ db, config, now: () => new Date() });
  fixture.tokens = fixture.users.map((userId) => services.auth.issueSessionForUser(userId, 'zhoubao').token);
  db.close();
  return fixture;
}

function spawnServer(port, dbPath, mode) {
  const logPath = path.join(TMP_DIR, `loadtest-${mode}-${process.pid}.log`);
  const logFd = fs.openSync(logPath, 'w');
  const child = spawn('node', ['server/index.js'], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      DATABASE_PATH: dbPath,
      SEED_IF_EMPTY: 'true',
    },
    stdio: ['ignore', logFd, logFd],
  });
  return { child, logFd, logPath };
}

function clientFor(port) {
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1500, maxFreeSockets: 500 });
  function request({ method = 'POST', path: requestPath, body, token }) {
    return new Promise((resolve, reject) => {
      const payload = body !== undefined ? JSON.stringify(body) : undefined;
      const req = http.request(
        {
          host: '127.0.0.1',
          port,
          path: requestPath,
          method,
          agent,
          headers: {
            Accept: 'application/json',
            ...(payload !== undefined
              ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
              : {}),
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
        },
        (res) => {
          const chunks = [];
          res.on('data', (chunk) => chunks.push(chunk));
          res.on('end', () => {
            const text = Buffer.concat(chunks).toString('utf8');
            let data = null;
            if (text) {
              try {
                data = JSON.parse(text);
              } catch {
                data = null;
              }
            }
            resolve({ status: res.statusCode, data });
          });
        },
      );
      req.on('error', reject);
      if (payload !== undefined) req.write(payload);
      req.end();
    });
  }
  return { request, agent };
}

let requestSerial = 0;
function nextId(prefix) {
  requestSerial += 1;
  return `${prefix}-${String(requestSerial).padStart(8, '0')}`;
}

async function runStage({ label, targetRps, durationSeconds, mode, fixture, port, mixed = false }) {
  const client = clientFor(port);
  const total = Math.round(targetRps * durationSeconds);
  const latencySamples = new Array(total).fill(0);
  const counters = {
    scheduled: total,
    completedDecisions: 0,
    filled: 0,
    noFill: 0,
    decisionErrors: 0,
    statusCounts: {},
  };
  const followups = {
    confirm: { attempted: 0, ok: 0, duplicate: 0, error: 0 },
    click: { attempted: 0, ok: 0, error: 0 },
    event: { attempted: 0, ok: 0, counted: 0, error: 0 },
  };
  let sent = 0;
  let decisionsInFlight = 0;
  let followupsInFlight = 0;
  let drainedResolve;
  const drained = new Promise((resolve) => {
    drainedResolve = resolve;
  });
  const startedAt = performance.now();

  const contexts = fixture.contexts;
  function maybeDrain() {
    if (sent >= total && decisionsInFlight === 0 && followupsInFlight === 0) drainedResolve();
  }

  function launchConfirm(token, contentId, deliveryToken, clickWanted) {
    followups.confirm.attempted += 1;
    followupsInFlight += 1;
    client
      .request({
        method: 'POST',
        path: '/api/ads/impressions',
        token,
        body: { deliveryToken },
      })
      .then((response) => {
        if (response.status === 200 && response.data?.status === 'IMPRESSED') {
          if (response.data.duplicate) followups.confirm.duplicate += 1;
          else followups.confirm.ok += 1;
          if (clickWanted) launchClick(deliveryToken);
        } else {
          followups.confirm.error += 1;
        }
      })
      .catch(() => {
        followups.confirm.error += 1;
      })
      .finally(() => {
        followupsInFlight -= 1;
        maybeDrain();
      });
  }

  function launchClick(deliveryToken) {
    followups.click.attempted += 1;
    followupsInFlight += 1;
    client
      .request({ method: 'GET', path: `/go/${deliveryToken}` })
      .then((response) => {
        if (response.status === 302) followups.click.ok += 1;
        else followups.click.error += 1;
      })
      .catch(() => {
        followups.click.error += 1;
      })
      .finally(() => {
        followupsInFlight -= 1;
        maybeDrain();
      });
  }

  function launchEvent(token, contentId) {
    followups.event.attempted += 1;
    followupsInFlight += 1;
    client
      .request({
        method: 'POST',
        path: '/api/events',
        token,
        body: {
          eventId: nextId('load-event'),
          action: 'read',
          contentId,
          seconds: 21,
          consentVersion: 1,
        },
      })
      .then((response) => {
        if (response.status === 200) {
          followups.event.ok += 1;
          if (response.data?.counted) followups.event.counted += 1;
        } else {
          followups.event.error += 1;
        }
      })
      .catch(() => {
        followups.event.error += 1;
      })
      .finally(() => {
        followupsInFlight -= 1;
        maybeDrain();
      });
  }

  function finishDecision(index, token, contentId, result, error) {
    decisionsInFlight -= 1;
    counters.completedDecisions += 1;
    if (error) {
      counters.decisionErrors += 1;
      maybeDrain();
      return;
    }
    counters.statusCounts[result.status] = (counters.statusCounts[result.status] || 0) + 1;
    if (result.status === 200 && result.data) {
      if (result.data.filled) {
        counters.filled += 1;
        if (mixed) {
          const deliveryToken = result.data.ad?.deliveryToken;
          if (deliveryToken) {
            const confirm = Math.random() < 0.7;
            const click = confirm && Math.random() < 0.12;
            if (confirm) launchConfirm(token, contentId, deliveryToken, click);
          }
          if (Math.random() < 0.12) launchEvent(token, contentId);
        }
      } else {
        counters.noFill += 1;
      }
    } else {
      counters.decisionErrors += 1;
    }
    maybeDrain();
  }

  function launchDecision(index) {
    decisionsInFlight += 1;
    const token = fixture.tokens[index % fixture.tokens.length];
    const context = contexts[index % contexts.length];
    const contentId = `zhoubao-${context}-1`;
    const requestId = nextId(`load-${mode}-${label.replace(/[^a-z0-9]+/gi, '')}`);
    const start = performance.now();
    client
      .request({
        method: 'POST',
        path: '/api/ads/decide',
        token,
        body: { slotId: 'zhoubao_feed', contentId, requestId },
      })
      .then((result) => {
        latencySamples[index] = performance.now() - start;
        finishDecision(index, token, contentId, result, null);
      })
      .catch((error) => {
        latencySamples[index] = performance.now() - start;
        finishDecision(index, token, contentId, null, error);
      });
  }

  function schedule() {
    const elapsed = performance.now() - startedAt;
    const shouldBeSent = Math.min(total, Math.floor((elapsed / 1000) * targetRps));
    while (sent < shouldBeSent) {
      launchDecision(sent);
      sent += 1;
    }
    if (sent < total) {
      setTimeout(schedule, 20);
    } else {
      maybeDrain();
    }
  }

  schedule();
  await drained;
  const finishedAt = performance.now();
  client.agent.destroy();

  const sorted = [...latencySamples].sort((a, b) => a - b);
  const wallSeconds = Math.max(0.001, (finishedAt - startedAt) / 1000);
  const totalHttpRequests =
    counters.completedDecisions +
    followups.confirm.attempted +
    followups.click.attempted +
    followups.event.attempted;
  const result = {
    label,
    mode,
    targetRps,
    durationSeconds,
    mixed,
    scheduledDecisions: total,
    completedDecisions: counters.completedDecisions,
    filled: counters.filled,
    noFill: counters.noFill,
    decisionErrors: counters.decisionErrors,
    errorRate: counters.completedDecisions > 0 ? counters.decisionErrors / counters.completedDecisions : 0,
    achievedDecisionRps: total / wallSeconds,
    wallSeconds,
    latencyMs: {
      p50: percentile(sorted, 50),
      p95: percentile(sorted, 95),
      p99: percentile(sorted, 99),
      avg: sorted.length ? circularMean(sorted) : 0,
      max: sorted[sorted.length - 1] || 0,
    },
    statusCounts: counters.statusCounts,
    followups,
    totalHttpRequests,
    throughputAllHttp: totalHttpRequests / wallSeconds,
  };
  log(
    `  ${label.padEnd(12)} 目标 ${String(targetRps).padStart(3)} rps × ${String(durationSeconds).padStart(2)}s ` +
      `| 决策 ${String(total).padStart(4)}，付费 ${String(counters.filled).padStart(4)}，无填充 ${String(counters.noFill).padStart(3)}，` +
      `错误 ${counters.decisionErrors} | 延迟 p50 ${result.latencyMs.p50.toFixed(1)}ms / p95 ${result.latencyMs.p95.toFixed(1)}ms / p99 ${result.latencyMs.p99.toFixed(1)}ms ` +
      `| 实际决策 ${result.achievedDecisionRps.toFixed(0)} rps${mixed ? `，额外请求 ${totalHttpRequests - total}` : ''}`,
  );
  return result;
}

async function verifyDatabase(dbPath) {
  const config = loadConfig({ databasePath: dbPath });
  const db = openDatabase(dbPath);
  try {
    const reconcileService = createReportService({ db, config, now: () => new Date() });
    const reconciliation = reconcileService.reconcile();
    const overcommitted = db
      .prepare('SELECT COUNT(*) AS c FROM campaigns WHERE spent_cents + reserved_cents > total_budget_cents')
      .get().c;
    const frequencyMismatch = db
      .prepare(
        `SELECT f.campaign_id, f.frequency_key, f.business_date,
                f.reserved_count,
                f.impression_count,
                (SELECT COUNT(*) FROM ad_deliveries d
                 WHERE d.campaign_id = f.campaign_id AND d.frequency_key = f.frequency_key
                   AND d.business_date = f.business_date AND d.status = 'PENDING') AS pending_deliveries,
                (SELECT COUNT(*) FROM ad_deliveries d
                 WHERE d.campaign_id = f.campaign_id AND d.frequency_key = f.frequency_key
                   AND d.business_date = f.business_date AND d.status = 'IMPRESSED') AS impressed_deliveries
         FROM campaign_frequency f
         WHERE f.reserved_count <> (SELECT COUNT(*) FROM ad_deliveries d
                                    WHERE d.campaign_id = f.campaign_id AND d.frequency_key = f.frequency_key
                                      AND d.business_date = f.business_date AND d.status = 'PENDING')
            OR f.impression_count <> (SELECT COUNT(*) FROM ad_deliveries d
                                      WHERE d.campaign_id = f.campaign_id AND d.frequency_key = f.frequency_key
                                        AND d.business_date = f.business_date AND d.status = 'IMPRESSED')`,
      )
      .all();
    const ledgerDuplicates = db
      .prepare('SELECT COUNT(*) AS total, COUNT(DISTINCT delivery_id) AS distinct_deliveries FROM billing_ledger')
      .get();
    const campaignRows = db
      .prepare("SELECT COUNT(*) AS c, COALESCE(SUM(reserved_cents), 0) AS reserved, COALESCE(SUM(spent_cents), 0) AS spent FROM campaigns")
      .get();
    return {
      reconciliation,
      overcommittedCampaigns: overcommitted,
      frequencyMismatchRows: frequencyMismatch,
      ledgerDuplicates: {
        entries: ledgerDuplicates.total,
        distinctDeliveries: ledgerDuplicates.distinct_deliveries,
      },
      totals: { ...campaignRows },
      consistent:
        reconciliation.consistent &&
        overcommitted === 0 &&
        frequencyMismatch.length === 0 &&
        ledgerDuplicates.total === ledgerDuplicates.distinct_deliveries,
    };
  } finally {
    db.close();
  }
}

async function runMode(mode, port) {
  const dbPath = path.join(TMP_DIR, `loadtest-${mode}-${process.pid}.sqlite`);
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      fs.rmSync(`${dbPath}${suffix}`, { force: true });
    } catch {
      // ignore
    }
  }
  log(`\n▶ ${mode === 'multi' ? '多计划分散负载' : '单一热门计划'}（独立数据库，${USER_COUNT} 个压测账号）`);
  const fixture = prepareFixtureDatabase(mode, dbPath);
  const { child, logFd, logPath } = spawnServer(port, dbPath, mode);
  const results = [];
  try {
    await waitForHealth(`http://127.0.0.1:${port}`);
    const stages = [
      { label: '决策-50rps', targetRps: 50, durationSeconds: DURATION, mixed: false },
      { label: '决策-200rps', targetRps: 200, durationSeconds: DURATION, mixed: false },
      { label: '决策-500rps', targetRps: 500, durationSeconds: DURATION, mixed: false },
      { label: '混合-200rps', targetRps: 200, durationSeconds: Math.max(3, Math.round(DURATION * 0.8)), mixed: true },
    ];
    for (const stage of stages) {
      const result = await runStage({
        label: stage.label,
        targetRps: stage.targetRps,
        durationSeconds: stage.durationSeconds,
        mode,
        fixture,
        port,
        mixed: stage.mixed,
      });
      results.push(result);
    }
  } finally {
    child.kill('SIGTERM');
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 4000);
      child.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
    });
    try {
      fs.closeSync(logFd);
    } catch {
      // ignore
    }
  }

  const verification = await verifyDatabase(dbPath);
  const serverLog = fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8') : '';
  const serverErrors = serverLog
    .split('\n')
    .filter((line) => line.includes('unexpected error') || line.includes('Error:'));
  const modeResult = {
    mode,
    users: USER_COUNT,
    campaigns: fixture.campaigns,
    stages: results,
    verification,
    serverErrors,
    databasePath: path.relative(ROOT, dbPath),
  };
  log(
    `  数据校验：${verification.consistent ? '通过（预算未超支、流水与已花费一致、频次与投放状态一致）' : '失败'}` +
      ` · 账本条目 ${verification.reconciliation.totals.ledgerEntries} · 已花费 ${verification.reconciliation.totals.campaignSpentCents} 分`,
  );
  if (serverErrors.length) log(`  服务端异常日志：\n${serverErrors.slice(0, 6).join('\n')}`);
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      fs.rmSync(`${dbPath}${suffix}`, { force: true });
    } catch {
      // ignore
    }
  }
  try {
    fs.rmSync(logPath, { force: true });
  } catch {
    // ignore
  }
  return modeResult;
}

function renderSummary(data) {
  const lines = [];
  lines.push('# 压测结果摘要');
  lines.push('');
  lines.push(`- 执行时间：${data.generatedAt}`);
  lines.push(`- 运行环境：${data.environment.node} · ${data.environment.platform}/${data.environment.arch} · ${data.environment.cpuModel} × ${data.environment.cpuCount} · ${data.environment.totalMemoryGb} GB RAM`);
  lines.push(`- 目标：决策接口 P95 < 150 ms、异常率 < 1%、预算超支 0、重复扣费 0`);
  lines.push(`- 说明：决策请求由固定 200 账号（可配置）发出；混合阶段在 70% 付费返回后追加曝光确认，并抽样追加点击与有效阅读事件。`);
  lines.push('');
  lines.push('| 模式 | 阶段 | 目标决策 RPS | 时长 | 付费 | 无填充 | 错误 | 实际决策 RPS | P50 | P95 | P99 | 额外 HTTP 请求 |');
  lines.push('| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const mode of data.modes) {
    for (const stage of mode.stages) {
      lines.push(
        `| ${mode.mode === 'multi' ? '多计划' : '单一热门'} | ${stage.label} | ${stage.targetRps} | ${stage.durationSeconds}s | ${stage.filled} | ${stage.noFill} | ${stage.decisionErrors} | ${stage.achievedDecisionRps.toFixed(0)} | ${stage.latencyMs.p50.toFixed(1)} ms | ${stage.latencyMs.p95.toFixed(1)} ms | ${stage.latencyMs.p99.toFixed(1)} ms | ${stage.totalHttpRequests - stage.completedDecisions} |`,
      );
    }
  }
  lines.push('');
  lines.push('## 校验');
  lines.push('');
  for (const mode of data.modes) {
    const v = mode.verification;
    lines.push(`- **${mode.mode === 'multi' ? '多计划' : '单一热门'}**：${v.consistent ? '通过' : '失败'}；超支计划 ${v.overcommittedCampaigns} 个，频次不一致 ${v.frequencyMismatchRows.length} 行，流水 ${v.reconciliation.totals.ledgerEntries} 笔，已花费 ${v.reconciliation.totals.campaignSpentCents} 分，预占 ${v.reconciliation.totals.campaignReservedCents} 分`);
  }
  lines.push('');
  lines.push('> 这是本机课程环境的实测数据，不代表生产容量；生产容量需在目标服务器上用 k6/JMeter 复测。');
  lines.push('');
  return lines.join('\n');
}

async function main() {
  fs.mkdirSync(RESULTS_DIR, { recursive: true });
  fs.mkdirSync(TMP_DIR, { recursive: true });
  const portEnv = Number.parseInt(process.env.LOADTEST_PORT || '', 10);
  const port = Number.isFinite(portEnv) && portEnv > 0 ? portEnv : await getFreePort();
  const data = {
    generatedAt: new Date().toISOString(),
    quickMode: QUICK,
    environment: {
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      cpuModel: os.cpus()[0]?.model || 'unknown',
      cpuCount: os.cpus().length,
      totalMemoryGb: (os.totalmem() / 1024 ** 3).toFixed(1),
      durationSeconds: DURATION,
      users: USER_COUNT,
    },
    modes: [],
  };
  try {
    for (const mode of ['multi', 'hot']) {
      data.modes.push(await runMode(mode, port));
    }
  } finally {
    // Every database is removed per mode; nothing global is left to clean.
  }
  const timestamp = data.generatedAt.replace(/[:.]/g, '-');
  const jsonPath = path.join(RESULTS_DIR, `loadtest-results-${QUICK ? 'quick' : 'full'}.json`);
  const mdPath = path.join(RESULTS_DIR, `loadtest-summary-${QUICK ? 'quick' : 'full'}.md`);
  fs.writeFileSync(jsonPath, JSON.stringify(data, null, 2));
  fs.writeFileSync(mdPath, renderSummary(data));
  log(`\n结果已写入 ${path.relative(ROOT, jsonPath)} 与 ${path.relative(ROOT, mdPath)}`);
  const failed = data.modes.some((modeResult) => !modeResult.verification.consistent);
  if (failed) process.exitCode = 1;
}

await main();
