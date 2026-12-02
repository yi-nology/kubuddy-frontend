/**
 * K8s 资源数量解析（逐字移植原版 kbQuantityUtil-Df1DzE4_.js）。
 *
 * 原版导出：
 *   - `f` = parseCPU（导出名 b）
 *   - `d` = parseMemory（导出名 a）
 *   - `a` = Math.round(parseCPU * 1e3)（导出名 p，mCPU）
 *   - `h` = legacy 内存单位换算（导出名 c，本项目未使用，故未移植）
 *
 * 语义要点（照抄原版，勿"优化"）：
 *   - 空/null ⇒ 0；负数 ⇒ 0；NaN/非有限值 ⇒ 0；
 *   - parseCPU 判定顺序 n → u → m → k → 裸数字（顺序影响 "1m" 之类结果）；
 *   - parseMemory 判定顺序 Ki → Mi → Gi → Ti → Pi → Ei → k/K → M → G → T → P → E → parseInt；
 *     末尾裸数字用 **parseInt**（不是 parseFloat），与原版一致。
 */

/** CPU 数量 ⇒ 核数（原版 kbQuantityUtil `f`）。 */
export function parseCPU(raw: unknown): number {
  if (raw === null || raw === undefined) return 0;
  const text = String(raw).trim();
  if (!text) return 0;
  try {
    let value: number;
    if (text.endsWith('n')) {
      value = Number.parseFloat(text.slice(0, -1)) / 1e9;
    } else if (text.endsWith('u')) {
      value = Number.parseFloat(text.slice(0, -1)) / 1e6;
    } else if (text.endsWith('m')) {
      value = Number.parseFloat(text.slice(0, -1)) / 1e3;
    } else if (text.endsWith('k')) {
      value = Number.parseFloat(text.slice(0, -1)) * 1e3;
    } else {
      value = Number.parseFloat(text);
    }
    return Number.isFinite(value) ? Math.max(value, 0) : 0;
  } catch {
    return 0;
  }
}

/** CPU 数量 ⇒ mCPU（原版 kbQuantityUtil `a`）。 */
export function parseCPUMilli(raw: unknown): number {
  return Math.round(parseCPU(raw) * 1e3);
}

const KIB = 1024;
const MIB = KIB * 1024;
const GIB = MIB * 1024;
const TIB = GIB * 1024;
const PIB = TIB * 1024;
const EIB = PIB * 1024;

/** 内存数量 ⇒ 字节（原版 kbQuantityUtil `d`）。 */
export function parseMemory(raw: unknown): number {
  if (raw === null || raw === undefined) return 0;
  const text = String(raw).trim();
  if (!text) return 0;
  try {
    let value: number;
    if (text.endsWith('Ki')) {
      value = Number.parseFloat(text.slice(0, -2)) * KIB;
    } else if (text.endsWith('Mi')) {
      value = Number.parseFloat(text.slice(0, -2)) * MIB;
    } else if (text.endsWith('Gi')) {
      value = Number.parseFloat(text.slice(0, -2)) * GIB;
    } else if (text.endsWith('Ti')) {
      value = Number.parseFloat(text.slice(0, -2)) * TIB;
    } else if (text.endsWith('Pi')) {
      value = Number.parseFloat(text.slice(0, -2)) * PIB;
    } else if (text.endsWith('Ei')) {
      value = Number.parseFloat(text.slice(0, -2)) * EIB;
    } else if (text.endsWith('k') || text.endsWith('K')) {
      value = Number.parseFloat(text.slice(0, -1)) * 1e3;
    } else if (text.endsWith('M')) {
      value = Number.parseFloat(text.slice(0, -1)) * 1e6;
    } else if (text.endsWith('G')) {
      value = Number.parseFloat(text.slice(0, -1)) * 1e9;
    } else if (text.endsWith('T')) {
      value = Number.parseFloat(text.slice(0, -1)) * 1e12;
    } else if (text.endsWith('P')) {
      value = Number.parseFloat(text.slice(0, -1)) * 1e15;
    } else if (text.endsWith('E')) {
      value = Number.parseFloat(text.slice(0, -1)) * 1e18;
    } else {
      value = Number.parseInt(text, 10);
    }
    return Number.isFinite(value) ? Math.max(value, 0) : 0;
  } catch {
    return 0;
  }
}

/**
 * 内存序列的纵轴单位（逐字移植原版 MetricsScraperChartMemory-FoXfRxy2.js 的 `f` computed）。
 *
 * 原版：
 *   let e = {label:'bytes', value:1}
 *   let max = 序列最大值
 *   const c = {bytes:'Ki', Ki:'Mi', Mi:'Gi', Gi:'Ti', Ti:'Pi'}
 *   while (max > 1e3) { e.label = c[e.label] || e.label; e.value *= 1024; max /= 1024 }
 *
 * ⚠️ 阈值是 1e3、步长是 1024 —— 原版如此，勿"修正"成 1024/1024。
 */
export function memoryAxisScale(values: number[]): {
  label: string;
  value: number;
} {
  let scale = { label: 'bytes', value: 1 };
  if (!values || values.length === 0) return scale;
  let max = 0;
  for (const value of values) {
    if (value > max) max = value;
  }
  const nextUnit: Record<string, string> = {
    Gi: 'Ti',
    Ki: 'Mi',
    Mi: 'Gi',
    Ti: 'Pi',
    bytes: 'Ki',
  };
  while (max > 1e3) {
    scale = {
      label: nextUnit[scale.label] ?? scale.label,
      value: scale.value * 1024,
    };
    max /= 1024;
  }
  return scale;
}

/** 时间戳 ⇒ 图表 X 轴标签 HH:mm:ss（原版 chartTime 的时钟格式）。 */
export function formatClock(tsMs: number): string {
  const date = new Date(tsMs);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}
