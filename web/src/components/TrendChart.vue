<script setup lang="ts">
import { computed } from 'vue';
import { formatNumber } from '../lib/format';

const props = defineProps<{
  data: { date: string; impressions: number; clicks: number; spendCents: number }[];
}>();

const WIDTH = 760;
const HEIGHT = 236;
const LEFT = 40;
const RIGHT = 18;
const TOP = 18;
const BOTTOM = 38;

const maxImpressions = computed(() => Math.max(1, ...props.data.map((item) => item.impressions)));
const maxClicks = computed(() => Math.max(1, ...props.data.map((item) => item.clicks)));
const hasData = computed(() => props.data.some((item) => item.impressions > 0 || item.clicks > 0));
const totalImpressions = computed(() => props.data.reduce((sum, item) => sum + item.impressions, 0));
const totalClicks = computed(() => props.data.reduce((sum, item) => sum + item.clicks, 0));

const plotWidth = WIDTH - LEFT - RIGHT;
const plotHeight = HEIGHT - TOP - BOTTOM;
const slot = computed(() => plotWidth / Math.max(1, props.data.length));
const barWidth = computed(() => Math.min(30, slot.value * 0.38));

const bars = computed(() =>
  props.data.map((item, index) => {
    const height = (item.impressions / maxImpressions.value) * plotHeight;
    return {
      date: item.date,
      label: item.date.slice(5).replace('-', '/'),
      x: LEFT + index * slot.value + (slot.value - barWidth.value) / 2,
      y: TOP + (plotHeight - height),
      width: barWidth.value,
      height: Math.max(height, item.impressions > 0 ? 2 : 0),
      value: item.impressions,
      clicks: item.clicks,
      spendCents: item.spendCents,
      center: LEFT + index * slot.value + slot.value / 2,
    };
  }),
);

function clickPointY(bar: { clicks: number }): number {
  const y = TOP + (plotHeight - (bar.clicks / maxClicks.value) * plotHeight);
  return Math.max(TOP, Math.min(TOP + plotHeight, y));
}

const clickPoints = computed(() => bars.value.map((bar) => `${bar.center},${clickPointY(bar)}`).join(' '));

const gridLines = [0, 0.25, 0.5, 0.75, 1].map((ratio) => {
  const raw = maxImpressions.value * ratio;
  return {
    y: TOP + (1 - ratio) * plotHeight,
    value: maxImpressions.value < 8 ? (Number.isInteger(raw) ? String(raw) : raw.toFixed(1)) : formatNumber(Math.round(raw)),
  };
});
</script>

<template>
  <div class="trend-chart">
    <div class="chart-legend">
      <span class="legend-item"><i class="bar-dot" />有效曝光</span>
      <span class="legend-item"><i class="line-dot" />有效点击</span>
      <span class="chart-totals">近 7 天曝光 <strong>{{ formatNumber(totalImpressions) }}</strong> · 点击 <strong>{{ formatNumber(totalClicks) }}</strong></span>
    </div>
    <div v-if="!hasData" class="chart-empty">
      <div class="chart-empty-copy">
        <strong>近 7 天还没有有效曝光</strong>
        <span>在内容站完成一次可见 1 秒的广告展示后，这里会出现趋势。</span>
      </div>
    </div>
    <svg v-else :viewBox="`0 0 ${WIDTH} ${HEIGHT}`" class="chart-svg" role="img" aria-label="近 7 天有效曝光与点击趋势">
      <defs>
        <linearGradient id="trend-bar-gradient" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#5269f0" stop-opacity="0.96" />
          <stop offset="1" stop-color="#8ea0ff" stop-opacity="0.62" />
        </linearGradient>
        <linearGradient id="trend-area-gradient" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#11a092" stop-opacity="0.15" />
          <stop offset="1" stop-color="#11a092" stop-opacity="0" />
        </linearGradient>
      </defs>
      <g class="grid">
        <template v-for="line in gridLines" :key="line.y">
          <line :x1="LEFT" :x2="WIDTH - RIGHT" :y1="line.y" :y2="line.y" />
          <text :x="LEFT - 10" :y="line.y + 3" text-anchor="end">{{ line.value }}</text>
        </template>
      </g>
      <g>
        <rect
          v-for="bar in bars"
          :key="bar.date"
          :x="bar.x"
          :y="bar.y"
          :width="bar.width"
          :height="bar.height"
          rx="6"
          fill="url(#trend-bar-gradient)"
        >
          <title>{{ bar.label }} · 曝光 {{ formatNumber(bar.value) }}，点击 {{ formatNumber(bar.clicks) }}</title>
        </rect>
      </g>
      <polyline :points="clickPoints" class="click-line" />
      <g>
        <template v-for="bar in bars" :key="`dot-${bar.date}`">
          <circle v-if="bar.clicks > 0" :cx="bar.center" :cy="clickPointY(bar)" r="3.3" class="click-dot" />
        </template>
      </g>
      <g class="x-axis">
        <text v-for="bar in bars" :key="bar.date" :x="bar.center" :y="HEIGHT - 14" text-anchor="middle">{{ bar.label }}</text>
      </g>
    </svg>
  </div>
</template>

<style scoped>
.trend-chart {
  position: relative;
  width: 100%;
}

.chart-legend {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 14px;
  margin-bottom: 6px;
  color: var(--muted);
  font-size: 11px;
}

.legend-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.bar-dot {
  width: 8px;
  height: 8px;
  border-radius: 3px;
  background: var(--accent);
}

.line-dot {
  width: 12px;
  height: 2px;
  border-radius: 2px;
  background: var(--accent-2);
}

.chart-totals {
  margin-left: auto;
}

.chart-totals strong {
  color: var(--ink);
  font-weight: 650;
}

.chart-svg {
  width: 100%;
  height: auto;
  overflow: visible;
}

.grid line {
  stroke: var(--line);
  stroke-width: 1;
  stroke-dasharray: 3 4;
}

.grid text,
.x-axis text {
  fill: var(--muted);
  font-size: 10px;
  font-family: var(--font-mono);
}

.click-line {
  fill: none;
  stroke: var(--accent-2);
  stroke-width: 2.2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.click-dot {
  fill: var(--surface);
  stroke: var(--accent-2);
  stroke-width: 2;
}

.chart-empty {
  position: relative;
  min-height: 200px;
  display: grid;
  place-items: center;
  border: 1px dashed var(--line);
  border-radius: 14px;
  background-color: var(--surface-2);
  background-image: linear-gradient(var(--line) 1px, transparent 1px);
  background-size: 100% 44px;
}

.chart-empty-copy {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 14px 20px;
  border-radius: 12px;
  background: var(--surface);
  border: 1px solid var(--line);
  text-align: center;
}

.chart-empty-copy strong {
  color: var(--ink-soft);
  font-size: 13px;
}

.chart-empty-copy span {
  color: var(--muted);
  font-size: 11px;
}
</style>
