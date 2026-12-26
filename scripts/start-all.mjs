import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const entries = [
  ['ads', 'apps/ads/server/index.js'],
  ['taobaobao', 'apps/taobaobao/server/index.js'],
  ['bilili', 'apps/bilili/server/index.js'],
  ['weibobo', 'apps/weibobo/server/index.js'],
];

const children = entries.map(([name, entry]) => {
  const child = spawn(process.execPath, [path.join(ROOT, entry)], {
    cwd: ROOT,
    env: process.env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (chunk) => process.stdout.write(`[${name}] ${chunk}`));
  child.stderr.on('data', (chunk) => process.stderr.write(`[${name}] ${chunk}`));
  child.on('exit', (code, signal) => {
    console.log(`[${name}] 进程已退出（${signal || code}），其余站点不受影响。`);
  });
  return child;
});

console.log('已启动 4 个独立进程：ads:3000, taobaobao:3001, bilili:3002, weibobo:3003。Ctrl+C 可一起停止。');

let stopping = false;
function stop(signal = 'SIGTERM') {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (!child.killed) child.kill(signal);
  }
  const timer = setTimeout(() => process.exit(0), 3500);
  timer.unref();
  Promise.all(
    children.map(
      (child) =>
        new Promise((resolve) => {
          if (child.exitCode !== null || child.signalCode !== null) resolve();
          else child.once('exit', resolve);
        }),
    ),
  ).then(() => process.exit(0));
}

process.on('SIGINT', () => stop('SIGINT'));
process.on('SIGTERM', () => stop('SIGTERM'));
