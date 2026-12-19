#!/usr/bin/env node
/**
 * Generate local, offline-playable podcast clips from the seed copy using
 * macOS text-to-speech. Generated `.m4a` files and manifest.json are kept in
 * web/public/media/audio so the demo can run without regenerating audio.
 *
 * Run with: npm run generate-audio
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONTENT } from '../server/seed-data.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'web', 'public', 'media', 'audio');
const TMP_DIR = path.join(ROOT, '.tmp', 'audio');

function hasCommand(command) {
  try {
    execFileSync('which', [command], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

if (!hasCommand('say') || !hasCommand('afconvert') || !hasCommand('afinfo')) {
  console.error('未找到 macOS 的 say / afconvert / afinfo，无法生成播客音频。现有音频与 manifest 可直接使用。');
  process.exit(1);
}

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(TMP_DIR, { recursive: true });
const manifestPath = path.join(OUT_DIR, 'manifest.json');
let manifest = {};
try {
  manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
} catch {
  manifest = {};
}

const podcasts = CONTENT.filter((item) => item.type === 'podcast' && item.audioText);
let generated = 0;
for (const item of podcasts) {
  const aiffPath = path.join(TMP_DIR, `${item.id}.aiff`);
  const m4aPath = path.join(OUT_DIR, `${item.id}.m4a`);
  try {
    execFileSync('say', ['-v', 'Tingting', '-r', '178', '-o', aiffPath, item.audioText], { stdio: 'pipe' });
    execFileSync('afconvert', ['-f', 'm4af', '-d', 'aac', '-b', '64000', aiffPath, m4aPath], { stdio: 'pipe' });
    const info = execFileSync('afinfo', [m4aPath], { encoding: 'utf8' });
    const match = /estimated duration:\s*([0-9.]+)\s*sec/.exec(info);
    const durationSeconds = match ? Number(match[1]) : null;
    if (!durationSeconds) throw new Error('无法读取音频时长');
    manifest[item.id] = {
      durationSeconds: Number(durationSeconds.toFixed(3)),
      bytes: fs.statSync(m4aPath).size,
      voice: 'Tingting',
      generatedAt: new Date().toISOString(),
    };
    generated += 1;
    console.log(`${item.id}  ${durationSeconds.toFixed(2)}s  ${(manifest[item.id].bytes / 1024).toFixed(0)} KB  ${item.title}`);
  } catch (error) {
    console.error(`生成失败：${item.id}`, error.message);
  } finally {
    try {
      fs.rmSync(aiffPath, { force: true });
    } catch {
      // ignore
    }
  }
}

fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
console.log(`\n已生成 ${generated}/${podcasts.length} 段音频，清单写入 ${path.relative(ROOT, manifestPath)}`);
