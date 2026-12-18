<script setup lang="ts">
/**
 * 监控曲线（原版 CPU / 内存两张 Chart.js 折线图，43 实测 30895，2026-12-18）。
 *
 * 原版实测（外部可见的绘制行为）：
 *   - 画布 279×120（STS 详情）/ 638×120（Pod 详情），1x DPR，透明背景；
 *   - 网格线 #f4f5f7 lw1（横向每刻度、纵向每标签），轴线 rgba(0,0,0,0.1)；
 *   - 纵轴刻度文字 12px #6b7280、右对齐；纵轴标题旋转 -90° 的 12px #666666
 *     （CPU：CPU（核）；内存：内存（Mi）自适应单位）；
 *   - 横轴刻度 'HH:MM' 12px #6b7280，窄屏时旋转 -50° 并右对齐，宽屏不旋转；
 *   - 折线 lw2、无区域填充、无数据点：CPU #3b82f6，内存 #395a8f，平滑曲线。
 */
import type { MetricsSample } from '#/constants/metrics';

import { onBeforeUnmount, onMounted, ref, watch } from 'vue';

import { memoryChartLabel, METRICS_CHART_TEXT } from '#/constants/metrics';
import { memoryAxisScale } from '#/utils/quantity';

const props = defineProps<{
  kind: 'cpu' | 'memory';
  series: MetricsSample[];
}>();

const HOST_H = 120;
const COLOR_GRID = '#f4f5f7';
const COLOR_AXIS = 'rgba(0, 0, 0, 0.1)';
const COLOR_TICK = '#6b7280';
const COLOR_TITLE = '#666666';
const FONT = '12px "Helvetica Neue", Helvetica, Arial, sans-serif';

const hostRef = ref<HTMLCanvasElement>();
let observer: ResizeObserver | undefined;

function lineColor(): string {
  return props.kind === 'memory' ? '#395a8f' : '#3b82f6';
}

/** 纵轴标题（原版：CPU 固定「CPU（核）」，内存按最大值自适应单位）。 */
function axisTitle(): string {
  if (props.kind !== 'memory') return METRICS_CHART_TEXT.cpu;
  return memoryChartLabel(
    memoryAxisScale((props.series ?? []).map((d) => d.value)).label,
  );
}

function axisValue(value: number): number {
  if (props.kind !== 'memory') return value;
  const max = Math.max(0, ...(props.series ?? []).map((d) => d.value));
  return value / memoryAxisScale([max]).value;
}

/** 取「好看」的刻度步长（1/2/2.5/5 × 10^n）。 */
function niceStep(raw: number): number {
  if (!(raw > 0)) return 1;
  const exp = Math.floor(Math.log10(raw));
  const base = 10 ** exp;
  const f = raw / base;
  const factor = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return factor * base;
}

function clockText(tsMs: number): string {
  const date = new Date(tsMs);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function draw() {
  const canvas = hostRef.value;
  if (!canvas) return;
  const cssW = Math.max(120, Math.round(canvas.clientWidth || 279));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(HOST_H * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, HOST_H);

  const list = props.series ?? [];

  // 纵轴范围：原版 Chart.js 从 0 起、顶部取「好看」的刻度值。
  let maxValue = 0;
  for (const d of list) {
    const v = axisValue(d.value);
    if (Number.isFinite(v) && v > maxValue) maxValue = v;
  }
  const step = niceStep(maxValue > 0 ? maxValue / 3 : 1);
  const topValue = Math.max(step, Math.ceil(maxValue / step) * step);
  const tickCount = Math.round(topValue / step) + 1;
  const ticks: string[] = [];
  for (let i = 0; i < tickCount; i++) {
    const v = i * step;
    ticks.push(
      Number.isInteger(v) || step >= 1
        ? String(Math.round(v * 100) / 100)
        : String(Number(v.toPrecision(2))),
    );
  }

  // 几何：原版 279×120 时 plot 左 59.5、右 278、上 10、下 73.5。
  const top = 10;
  const bottom = HOST_H - 46.5;
  const title = axisTitle();
  ctx.font = FONT;
  const labelW = Math.max(...ticks.map((t) => ctx.measureText(t).width));
  const left = Math.min(cssW * 0.5, Math.ceil(22 + labelW + 10.5));
  const right = cssW - 1;

  ctx.lineWidth = 1;
  ctx.setLineDash([]);
  ctx.textBaseline = 'middle';

  // 横向网格 + 左侧刻度短线（#f4f5f7）。
  ctx.strokeStyle = COLOR_GRID;
  ctx.beginPath();
  for (let i = 0; i < ticks.length; i++) {
    const y =
      Math.round((bottom - (i / (ticks.length - 1)) * (bottom - top)) * 2) / 2;
    ctx.moveTo(left + 0.5, y);
    ctx.lineTo(right, y);
    ctx.moveTo(left - 8, y);
    ctx.lineTo(left - 0.5, y);
  }

  // 纵向网格 + 下方刻度短线：数据点按标签步长抽稀。
  const n = list.length;
  const rotated = cssW < 420 && n > 1;
  const minGap = rotated ? 28 : 36;
  const pointGap = n > 1 ? (right - left) / (n - 1) : 0;
  const labelStep = Math.max(1, Math.ceil(minGap / Math.max(pointGap, 0.001)));
  const labelIdx: number[] = [];
  for (let i = 0; i < n; i += labelStep) labelIdx.push(i);
  if (list.length > 0) {
    const xs = (i: number) =>
      n > 1 ? left + 0.25 + (i / (n - 1)) * (right - left - 0.25) : left + 0.25;
    for (const i of labelIdx) {
      const x = Math.round(xs(i)) + 0.5;
      ctx.moveTo(x, top);
      ctx.lineTo(x, bottom - 0.5);
      ctx.moveTo(x, bottom + 0.5);
      ctx.lineTo(x, bottom + 8.2);
    }
  }
  ctx.stroke();

  // 轴线（rgba(0,0,0,0.1)）。
  ctx.strokeStyle = COLOR_AXIS;
  ctx.beginPath();
  ctx.moveTo(left, top);
  ctx.lineTo(left, bottom);
  ctx.moveTo(left - 0.5, bottom);
  ctx.lineTo(cssW, bottom);
  ctx.stroke();

  // 纵轴刻度文字（右对齐，x = left - 10.5）。
  ctx.fillStyle = COLOR_TICK;
  ctx.font = FONT;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < ticks.length; i++) {
    const y = bottom - (i / (ticks.length - 1)) * (bottom - top);
    ctx.fillText(ticks[i] ?? '', left - 10.5, y + 0.24);
  }

  // 纵轴标题（旋转 -90°，中心在 (11.2, 绘图区中点)）。
  ctx.save();
  ctx.translate(11.2, (top + bottom) / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = COLOR_TITLE;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 0, 0);
  ctx.restore();

  if (list.length === 0) return;

  // 横轴标签（'HH:MM'）：窄画布旋转 -50° 并右对齐，宽画布居中。
  ctx.fillStyle = COLOR_TICK;
  ctx.font = FONT;
  const xs = (i: number) =>
    n > 1 ? left + 0.25 + (i / (n - 1)) * (right - left - 0.25) : left + 0.25;
  for (const i of labelIdx) {
    const text = clockText(list[i]?.ts_ms ?? 0);
    if (!text) continue;
    const x = xs(i);
    if (rotated) {
      ctx.save();
      ctx.translate(x - 5.5, bottom + 11.24);
      ctx.rotate((-50 * Math.PI) / 180);
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, 0, 0);
      ctx.restore();
    } else {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, x, bottom + 29.1);
    }
  }

  // 折线（lw2，无填充，无数据点，平滑曲线，裁剪到绘图区）。
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top - 1, cssW - left, bottom - top + 2);
  ctx.clip();
  const ys = (i: number) => {
    const v = axisValue(list[i]?.value ?? 0);
    const ratio = topValue > 0 ? v / topValue : 0;
    return bottom - Math.max(0, Math.min(1, ratio)) * (bottom - top);
  };
  if (n === 1) {
    ctx.fillStyle = lineColor();
    ctx.beginPath();
    ctx.arc(xs(0), ys(0), 1.5, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.strokeStyle = lineColor();
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(xs(0), ys(0));
    const t = 0.3;
    for (let i = 0; i < n - 1; i++) {
      const x0 = xs(i);
      const y0 = ys(i);
      const x1 = xs(i + 1);
      const y1 = ys(i + 1);
      const dx = (x1 - x0) * t;
      ctx.bezierCurveTo(x0 + dx, y0, x1 - dx, y1, x1, y1);
    }
    ctx.stroke();
  }
  ctx.restore();
}

onMounted(() => {
  draw();
  if (typeof ResizeObserver !== 'undefined' && hostRef.value) {
    observer = new ResizeObserver(() => draw());
    observer.observe(hostRef.value);
  }
});

watch(
  () => props.series,
  () => draw(),
  { deep: true },
);

onBeforeUnmount(() => observer?.disconnect());
</script>

<template>
  <div class="metrics-series-chart">
    <canvas ref="hostRef" class="metrics-series-chart-canvas"></canvas>
  </div>
</template>

<style scoped>
.metrics-series-chart {
  width: 100%;
  height: 120px;
}

.metrics-series-chart-canvas {
  display: block;
  width: 100%;
  height: 120px;
}
</style>
