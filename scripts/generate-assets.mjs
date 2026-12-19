#!/usr/bin/env node
/**
 * Generate local SVG artwork for seed covers, ad creatives and the favicon.
 * No external image CDN is required, so the demo works fully offline.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONTENT, SITES, TOPICS } from '../server/seed-data.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'web', 'public');
const COVERS = path.join(PUBLIC, 'media', 'covers');
const ADS = path.join(PUBLIC, 'media', 'ads');
fs.mkdirSync(COVERS, { recursive: true });
fs.mkdirSync(ADS, { recursive: true });

const PALETTES = {
  finance: { dark: '#10251c', dark2: '#284c37', accent: '#e7b56a', light: '#f5ecd9', ink: '#173224' },
  tech: { dark: '#0c1b2d', dark2: '#1e4260', accent: '#65d1e6', light: '#e9f4f7', ink: '#143247' },
  travel: { dark: '#263d34', dark2: '#a9663f', accent: '#f5dfb8', light: '#f7eedf', ink: '#30473d' },
  culture: { dark: '#35202f', dark2: '#75425d', accent: '#e7c489', light: '#f7efe3', ink: '#47273b' },
  sports: { dark: '#1c2c25', dark2: '#48613f', accent: '#bdda86', light: '#eef2e5', ink: '#263e30' },
  food: { dark: '#40261d', dark2: '#965332', accent: '#f4d498', light: '#f9efe0', ink: '#513021' },
};
const TOPIC_BY_ID = Object.fromEntries(TOPICS.map((topic) => [topic.id, topic]));
const SITE_BY_ID = Object.fromEntries(SITES.map((site) => [site.id, site]));

function xml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function wrapText(text, maxChars) {
  const lines = [];
  let current = '';
  for (const char of [...text]) {
    current += char;
    if ([...current].length >= maxChars) {
      lines.push(current);
      current = '';
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, 4);
}

function titleTspans(title, x, y, options = {}) {
  const { size = 56, lineHeight = 1.32, maxChars = 9, weight = 600, fill = '#fff', family = "'PingFang SC','Hiragino Sans GB','Microsoft YaHei',sans-serif", letterSpacing = '0' } = options;
  const lines = wrapText(title, maxChars);
  return `<text x="${x}" y="${y}" font-family="${family}" font-size="${size}" font-weight="${weight}" fill="${fill}" letter-spacing="${letterSpacing}">${lines
    .map((line, index) => `<tspan x="${x}" dy="${index === 0 ? 0 : size * lineHeight}">${xml(line)}</tspan>`)
    .join('')}</text>`;
}

function pageFrame() {
  return `<rect width="800" height="1000" fill="#f4efe4"/>`;
}

function bookCover(item) {
  const p = PALETTES[item.topicId];
  const lines = wrapText(item.title, 7).slice(0, 4);
  const titleStartY = 690 - (lines.length - 1) * 36;
  const titleSvg = lines
    .map((line, index) => `<tspan x="78" dy="${index === 0 ? 0 : 72}">${xml(line)}</tspan>`)
    .join('');
  const motif = {
    paper: `<circle cx="640" cy="235" r="190" fill="none" stroke="${p.accent}" stroke-width="1.5" opacity=".45"/><circle cx="640" cy="235" r="138" fill="none" stroke="${p.accent}" stroke-width="1.5" opacity=".3"/><path d="M448 242c62-52 122-52 190 0 64 49 121 50 179 2" fill="none" stroke="${p.accent}" stroke-width="4" stroke-linecap="round"/><path d="M460 274c56-40 115-40 180 0 68 42 120 42 174 2" fill="none" stroke="${p.accent}" stroke-width="2" opacity=".6"/>`,
    type: `<text x="610" y="430" text-anchor="middle" font-family="Georgia,serif" font-size="330" font-weight="700" fill="${p.accent}" opacity=".18">${xml(item.topicId.slice(0, 1).toUpperCase())}</text><line x1="470" y1="470" x2="740" y2="470" stroke="${p.accent}" opacity=".45"/><text x="605" y="452" text-anchor="middle" font-family="Georgia,serif" font-size="23" letter-spacing="6" fill="${p.accent}" opacity=".8">SHIYE BOOKS</text>`,
    waves: `<g fill="none" stroke="${p.accent}" opacity=".5"><circle cx="615" cy="255" r="180" stroke-width="1.4"/><circle cx="615" cy="255" r="132" stroke-width="1.4"/><circle cx="615" cy="255" r="84" stroke-width="1.4"/></g><text x="615" y="275" text-anchor="middle" font-family="Georgia,serif" font-size="46" fill="${p.accent}">拾页</text>`,
  };
  const motifKind = ['paper', 'waves', 'type'][item.id.charCodeAt(item.id.length - 1) % 3];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 1000" role="img" aria-label="${xml(item.title)}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${p.dark2}"/><stop offset=".55" stop-color="${p.dark}"/><stop offset="1" stop-color="#07100c"/>
    </linearGradient>
    <linearGradient id="spine" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#000" stop-opacity=".55"/><stop offset="1" stop-color="#000" stop-opacity="0"/></linearGradient>
  </defs>
  <rect width="800" height="1000" fill="url(#bg)"/>
  <g opacity=".14" stroke="${p.accent}" stroke-width="1"><path d="M0 120h800M0 240h800M0 360h800M0 480h800M0 600h800M0 720h800M0 840h800"/><path d="M120 0v1000M280 0v1000M440 0v1000M600 0v1000M760 0v1000"/></g>
  <rect x="26" y="0" width="104" height="1000" fill="url(#spine)"/>
  <text x="78" y="84" font-family="'PingFang SC','Microsoft YaHei',sans-serif" font-size="25" font-weight="600" fill="${p.light}" letter-spacing="8">拾页</text>
  <text x="722" y="82" text-anchor="end" font-family="'PingFang SC','Microsoft YaHei',sans-serif" font-size="17" fill="${p.light}" opacity=".7" letter-spacing="2">${xml(item.category)}</text>
  <line x1="78" y1="112" x2="722" y2="112" stroke="${p.accent}" opacity=".4"/>
  <g>${motif[motifKind]}</g>
  <text x="78" y="${titleStartY}" font-family="'Songti SC','STSong','Noto Serif SC',serif" font-size="66" font-weight="600" fill="${p.light}" letter-spacing="1">${titleSvg}</text>
  <text x="78" y="${titleStartY + lines.length * 72 + 12}" font-family="'PingFang SC','Microsoft YaHei',sans-serif" font-size="22" fill="${p.accent}" letter-spacing="1">${xml(item.subtitle || '')}</text>
  <line x1="78" y1="900" x2="722" y2="900" stroke="${p.accent}" opacity=".35"/>
  <text x="78" y="940" font-family="'PingFang SC','Microsoft YaHei',sans-serif" font-size="20" fill="${p.light}" opacity=".8">${xml(item.author || '拾页编辑部')} 著</text>
  <text x="722" y="940" text-anchor="end" font-family="Georgia,serif" font-size="18" fill="${p.accent}" opacity=".8">ZHITOU · SHIYE</text>
</svg>
`;
}

function articleCover(item) {
  const p = PALETTES[item.topicId];
  const number = item.id.split('-').pop();
  const lines = wrapText(item.title, 11).slice(0, 4);
  const titleSvg = lines
    .map((line, index) => `<tspan x="62" dy="${index === 0 ? 0 : 66}">${xml(line)}</tspan>`)
    .join('');
  const summaryLines = wrapText(item.summary, 29).slice(0, 2);
  const summarySvg = summaryLines
    .map((line, index) => `<tspan x="62" dy="${index === 0 ? 0 : 34}">${xml(line)}</tspan>`)
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 1000" role="img" aria-label="${xml(item.title)}">
  <defs>
    <linearGradient id="paper" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fbf7ee"/><stop offset="1" stop-color="${p.light}"/></linearGradient>
  </defs>
  <rect width="800" height="1000" fill="url(#paper)"/>
  <rect x="0" y="0" width="18" height="1000" fill="${p.dark2}"/>
  <rect x="62" y="58" width="108" height="42" rx="21" fill="${p.ink}"/>
  <text x="116" y="86" text-anchor="middle" font-family="'PingFang SC','Microsoft YaHei',sans-serif" font-size="18" font-weight="600" fill="#fff" letter-spacing="2">${xml(item.category)}</text>
  <text x="738" y="88" text-anchor="end" font-family="'PingFang SC','Microsoft YaHei',sans-serif" font-size="20" fill="${p.ink}" opacity=".65" letter-spacing="4">昼报 · 深度</text>
  <line x1="62" y1="132" x2="738" y2="132" stroke="${p.ink}" stroke-width="3"/>
  <line x1="62" y1="141" x2="738" y2="141" stroke="${p.ink}" stroke-width="1" opacity=".4"/>
  <text x="730" y="365" text-anchor="end" font-family="Georgia,'Times New Roman',serif" font-size="300" font-weight="700" fill="${p.dark2}" opacity=".12">${xml(number)}</text>
  <text x="62" y="326" font-family="'Songti SC','STSong','Noto Serif SC',serif" font-size="58" font-weight="700" fill="${p.ink}" letter-spacing="1">${titleSvg}</text>
  <line x1="62" y1="${326 + lines.length * 66 - 20}" x2="260" y2="${326 + lines.length * 66 - 20}" stroke="${p.dark2}" stroke-width="5"/>
  <text x="62" y="808" font-family="'PingFang SC','Microsoft YaHei',sans-serif" font-size="22" fill="${p.ink}" opacity=".72">${summarySvg}</text>
  <line x1="62" y1="916" x2="738" y2="916" stroke="${p.ink}" opacity=".3"/>
  <text x="62" y="956" font-family="'PingFang SC','Microsoft YaHei',sans-serif" font-size="19" fill="${p.ink}" opacity=".65">${xml(item.author || '昼报编辑部')} · ${xml(item.role || '记者')}</text>
  <text x="738" y="956" text-anchor="end" font-family="Georgia,serif" font-size="19" fill="${p.dark2}">NO. ${xml(number.padStart(2, '0'))} · ZHOUBAO</text>
</svg>
`;
}

function podcastCover(item) {
  const p = PALETTES[item.topicId];
  const lines = wrapText(item.title, 9).slice(0, 4);
  const titleSvg = lines
    .map((line, index) => `<tspan x="64" dy="${index === 0 ? 0 : 62}">${xml(line)}</tspan>`)
    .join('');
  const heights = [38, 78, 120, 64, 148, 92, 52, 112, 70, 34, 88, 46, 26];
  const bars = heights
    .map((height, index) => {
      const x = 64 + index * 28;
      return `<rect x="${x}" y="${(340 - height) / 2}" width="10" height="${height}" rx="5" fill="${p.accent}" opacity="${0.4 + (index % 4) * 0.13}"/>`;
    })
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 1000" role="img" aria-label="${xml(item.title)}">
  <defs>
    <radialGradient id="glow" cx=".68" cy=".22" r=".7"><stop offset="0" stop-color="${p.accent}" stop-opacity=".35"/><stop offset="1" stop-color="${p.dark}" stop-opacity="0"/></radialGradient>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${p.dark2}"/><stop offset="1" stop-color="${p.dark}"/></linearGradient>
  </defs>
  <rect width="800" height="1000" fill="url(#bg)"/>
  <rect width="800" height="1000" fill="url(#glow)"/>
  <circle cx="560" cy="250" r="250" fill="none" stroke="${p.accent}" stroke-opacity=".25" stroke-width="1.5"/>
  <circle cx="560" cy="250" r="186" fill="none" stroke="${p.accent}" stroke-opacity=".18" stroke-width="1.5"/>
  <circle cx="560" cy="250" r="122" fill="none" stroke="${p.accent}" stroke-opacity=".14" stroke-width="1.5"/>
  <text x="64" y="88" font-family="'PingFang SC','Microsoft YaHei',sans-serif" font-size="26" font-weight="600" fill="${p.light}" letter-spacing="8">声屿</text>
  <text x="736" y="84" text-anchor="end" font-family="'PingFang SC','Microsoft YaHei',sans-serif" font-size="18" fill="${p.light}" opacity=".7" letter-spacing="4">PODCAST</text>
  <g transform="translate(0 205)">${bars}</g>
  <text x="64" y="470" font-family="'PingFang SC','Microsoft YaHei',sans-serif" font-size="21" fill="${p.accent}" letter-spacing="3">${xml(item.showName || '')}</text>
  <text x="64" y="590" font-family="'PingFang SC','STSong','Noto Serif SC',serif" font-size="56" font-weight="600" fill="${p.light}" letter-spacing="1">${titleSvg}</text>
  <line x1="64" y1="888" x2="736" y2="888" stroke="${p.accent}" opacity=".4"/>
  <text x="64" y="934" font-family="'PingFang SC','Microsoft YaHei',sans-serif" font-size="21" fill="${p.light}" opacity=".78">主播 ${xml(item.host || '声屿')}</text>
  <text x="736" y="934" text-anchor="end" font-family="Georgia,serif" font-size="19" fill="${p.accent}" opacity=".85">${xml(item.id.split('-').pop().padStart(2, '0'))} / SHENGYU</text>
</svg>
`;
}

for (const item of CONTENT) {
  let svg;
  if (item.type === 'book') svg = bookCover(item);
  else if (item.type === 'article') svg = articleCover(item);
  else svg = podcastCover(item);
  fs.writeFileSync(path.join(COVERS, `${item.id}.svg`), svg);
}

const AD_ART = [
  { file: 'finance-weekly', topic: 'finance', kicker: '财经周刊 · 每日简报', title: '每天十分钟\n读懂财经', sub: '影响你钱包的三件事，早上七点准时抵达', mark: '10 min' },
  { file: 'code-course', topic: 'tech', kicker: '码上学院 · 零基础体验课', title: '第一个网页\n从这里开始', sub: '8 节直播体验课，先做出一个能运行的小作品', mark: '</>' },
  { file: 'photo-workshop', topic: 'travel', kicker: '一帧摄影 · 周末工作坊', title: '去街头\n拍一组照片', sub: '从观察光线开始，带走一组自己的作品', mark: '◎' },
  { file: 'culture-club', topic: 'culture', kicker: '纸间文化 · 线下读书会', title: '读完这本书\n来聊一晚', sub: '每周一场小规模读书会，把一本书读慢一点', mark: '“”' },
  { file: 'trail-gear', topic: 'sports', kicker: '山野装备 · 轻量徒步', title: '轻量上山', sub: '一日徒步真正需要的装备清单', mark: '▲' },
  { file: 'kitchen-plan', topic: 'food', kicker: '工作日厨房 · 一周晚餐', title: '今晚\n吃什么', sub: '买菜一次，备菜一次，剩下交给十分钟', mark: '10′' },
  { file: 'ai-camp', topic: 'tech', kicker: '码上学院 · AI 编程启蒙营', title: '让 AI\n成为搭档', sub: '四周线上启蒙营，做出第一个 AI 小作品', mark: 'AI' },
];

for (const art of AD_ART) {
  const p = PALETTES[art.topic];
  const titleLines = art.title.split('\n');
  const titleSize = titleLines.some((line) => line.length > 6) ? 82 : 100;
  const titleSvg = titleLines
    .map((line, index) => `<tspan x="64" dy="${index === 0 ? 0 : titleSize * 1.06}">${xml(line)}</tspan>`)
    .join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 540" role="img" aria-label="${xml(art.title.replace('\n', ' '))}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${p.dark2}"/><stop offset="1" stop-color="${p.dark}"/></linearGradient>
    <radialGradient id="glow" cx=".86" cy=".16" r=".8"><stop offset="0" stop-color="${p.accent}" stop-opacity=".46"/><stop offset="1" stop-color="${p.accent}" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="960" height="540" fill="url(#bg)"/>
  <rect width="960" height="540" fill="url(#glow)"/>
  <g opacity=".16" stroke="${p.accent}" stroke-width="1"><path d="M0 90h960M0 180h960M0 270h960M0 360h960M0 450h960"/><path d="M120 0v540M240 0v540M360 0v540M480 0v540M600 0v540M720 0v540M840 0v540"/></g>
  <circle cx="820" cy="128" r="150" fill="none" stroke="${p.accent}" stroke-opacity=".32" stroke-width="1.5"/>
  <circle cx="820" cy="128" r="96" fill="none" stroke="${p.accent}" stroke-opacity=".24" stroke-width="1.5"/>
  <text x="820" y="176" text-anchor="middle" font-family="Georgia,'Songti SC',serif" font-size="72" font-weight="600" fill="${p.accent}" opacity=".9">${xml(art.mark)}</text>
  <text x="64" y="84" font-family="'PingFang SC','Microsoft YaHei',sans-serif" font-size="19" fill="${p.accent}" letter-spacing="2">${xml(art.kicker)}</text>
  <text x="64" y="252" font-family="'Songti SC','STSong','Noto Serif SC',serif" font-size="${titleSize}" font-weight="700" fill="${p.light}" letter-spacing="1">${titleSvg}</text>
  <line x1="64" y1="448" x2="418" y2="448" stroke="${p.accent}" opacity=".45"/>
  <text x="64" y="490" font-family="'PingFang SC','Microsoft YaHei',sans-serif" font-size="21" fill="${p.light}" opacity=".8">${xml(art.sub)}</text>
  <text x="896" y="500" text-anchor="end" font-family="Georgia,serif" font-size="16" fill="${p.accent}" opacity=".7">ZHITOU ALLIANCE</text>
</svg>
`;
  fs.writeFileSync(path.join(ADS, `${art.file}.svg`), svg);
}

fs.writeFileSync(
  path.join(PUBLIC, 'favicon.svg'),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="#173224"/><path d="M17 20h30v5H17zM17 30h30v5H17zM17 40h19v5H17z" fill="#e7b56a"/><circle cx="45" cy="43" r="5" fill="#65d1e6"/></svg>\n`,
);

console.log(`生成内容封面 ${CONTENT.length} 张、广告素材 ${AD_ART.length} 张、favicon.svg`);
