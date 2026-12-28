#!/usr/bin/env node
/** Generate local SVG covers and product images for the four-site demo (offline). */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRODUCTS, MEDIA_CONTENT } from '../packages/demo-data/seed-data.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const COVERS = path.join(ROOT, 'web', 'public', 'media', 'covers');
const PRODUCTS_DIR = path.join(ROOT, 'web', 'public', 'media', 'products');
fs.mkdirSync(COVERS, { recursive: true });
fs.mkdirSync(PRODUCTS_DIR, { recursive: true });
const palettes = ['#f5e7d8', '#e7eef5', '#e8f1ea', '#f3e8f2', '#e9eef8', '#f8ecd9'];
const accents = ['#b3522e', '#22688c', '#3e7d5c', '#8a4a7e', '#3a5d9e', '#b07a1e'];
const esc = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
function wrapTitle(title) {
  const chars = Array.from(String(title));
  if (chars.length <= 15) return [String(title)];
  const punctuation = String(title).search(/[：:，,]/);
  const breakAt = punctuation >= 5 && punctuation <= 15
    ? punctuation + 1
    : Math.ceil(chars.length / 2);
  const lines = [chars.slice(0, breakAt).join('')];
  let rest = chars.slice(breakAt).join('');
  while (rest.length > 15) {
    lines.push(rest.slice(0, 15));
    rest = rest.slice(15);
  }
  if (rest) lines.push(rest);
  return lines.slice(0, 3);
}
let generatedCovers = 0;
let generatedProducts = 0;
for (const [i, item] of MEDIA_CONTENT.entries()) {
  if (item.coverPath) continue;
  const tone = i % 6;
  const typeLabel = item.id.startsWith('bili_') ? 'bilili · 视频' : '微博博 · 图文';
  const titleLines = wrapTitle(item.title);
  const titleSize = titleLines.length === 1 ? 52 : 46;
  const titleSvg = titleLines
    .map((line, index) => `<text x="56" y="${titleLines.length === 1 ? 330 : 286 + index * 62}" font-family="PingFang SC,Microsoft YaHei,sans-serif" font-size="${titleSize}" font-weight="700" fill="#ffffff">${esc(line)}</text>`)
    .join('');
  const subtitleY = titleLines.length === 1 ? 396 : 286 + (titleLines.length - 1) * 62 + 62;
  const wrappedSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${palettes[tone]}"/><stop offset="1" stop-color="${accents[tone]}" stop-opacity="0.55"/></linearGradient></defs><rect width="960" height="540" fill="url(#g)"/><circle cx="820" cy="100" r="150" fill="#fff" fill-opacity="0.18"/><circle cx="120" cy="480" r="190" fill="#fff" fill-opacity="0.16"/><text x="56" y="82" font-family="PingFang SC,Microsoft YaHei,sans-serif" font-size="26" fill="#fff" fill-opacity="0.88">${esc(typeLabel)} · ${esc(item.category)}</text>${titleSvg}<text x="56" y="${subtitleY}" font-family="PingFang SC,Microsoft YaHei,sans-serif" font-size="24" fill="#fff" fill-opacity="0.9">${esc(item.subtitle || item.author)}</text></svg>`;
  fs.writeFileSync(path.join(COVERS, `${item.id}.svg`), wrappedSvg);
  generatedCovers += 1;
}
for (const [i, item] of PRODUCTS.entries()) {
  if (item.imagePath && !item.imagePath.endsWith('.svg')) continue;
  const tone = i % 6;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="720" viewBox="0 0 960 720"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${palettes[tone]}"/><stop offset="1" stop-color="${accents[tone]}" stop-opacity="0.7"/></linearGradient></defs><rect width="960" height="720" fill="url(#g)"/><rect x="110" y="150" width="740" height="420" rx="36" fill="#fff" fill-opacity="0.22"/><text x="480" y="118" text-anchor="middle" font-family="PingFang SC,Microsoft YaHei,sans-serif" font-size="26" fill="#fff" fill-opacity="0.9">淘宝宝 · ${esc(item.category)}</text><text x="480" y="388" text-anchor="middle" font-family="PingFang SC,Microsoft YaHei,sans-serif" font-size="56" font-weight="700" fill="#ffffff">${esc(item.name)}</text><text x="480" y="468" text-anchor="middle" font-family="PingFang SC,Microsoft YaHei,sans-serif" font-size="30" fill="#fff" fill-opacity="0.92">¥${(item.priceCents / 100).toFixed(2)}</text></svg>`;
  fs.writeFileSync(path.join(PRODUCTS_DIR, `${item.productId}.svg`), svg);
  generatedProducts += 1;
}
console.log(`generated ${generatedCovers} fallback covers and ${generatedProducts} fallback product images`);
