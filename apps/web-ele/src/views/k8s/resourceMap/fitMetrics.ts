/**
 * 资源全景图 —— 「适应屏幕」的纯计算（ISSUE-164）。
 *
 * 口径对齐原版 vue-flow `fitView({ padding })` 的 `getBoundingBox()`：
 *   · 内容是**实际渲染**的节点 + 分组框的极值包围盒（min x/y .. max x+w, y+h）；
 *   · avail = 视口 / (1 + 2 × padding)；
 *   · zoom = min(availW / contentW, availH / contentH)，再夹到 [minZoom, maxZoom]；
 *   · 平移把包围盒原点折进去（原版恒居中）。
 *
 * ⚠️ 不要退回用 ELK 根图尺寸（`layout.width/height`）当内容尺寸：那比真实包围盒
 *    大约 2%，首帧缩放就会比原版小约 2%（2026-12-16 43 双侧实测：
 *    原版 0.860645 / 复刻 0.843882；改成极值包围盒后两侧同口径。
 */

export interface FitBox {
  h: number;
  w: number;
  x: number;
  y: number;
}

export interface FitResult {
  /** 未夹取的原始 fit（判断是否被可读下限截断用）。 */
  fit: number;
  panX: number;
  panY: number;
  zoom: number;
}

export interface FitInput {
  boxes: FitBox[];
  /** 视口高。 */
  height: number;
  maxZoom?: number;
  minZoom?: number;
  /** vue-flow 口径的 padding（比例），默认 0.1。 */
  padding?: number;
  /** 视口宽。 */
  width: number;
}

/** 极值包围盒（空输入返回 null）。 */
export function boundingBox(
  boxes: FitBox[],
): null | { h: number; minX: number; minY: number; w: number } {
  if (boxes.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const b of boxes) {
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.w);
    maxY = Math.max(maxY, b.y + b.h);
  }
  return {
    h: Math.max(0, maxY - minY),
    minX,
    minY,
    w: Math.max(0, maxX - minX),
  };
}

/** 计算「适应屏幕」的缩放与平移（无内容返回 null）。 */
export function computeFit(input: FitInput): FitResult | null {
  const bb = boundingBox(input.boxes);
  if (!bb) return null;
  const w = input.width > 0 ? input.width : 800;
  const h = input.height > 0 ? input.height : 600;
  const padding = input.padding ?? 0.1;
  const minZoom = input.minZoom ?? 0.1;
  const maxZoom = input.maxZoom ?? 3;
  const contentW = Math.max(1, bb.w);
  const contentH = Math.max(1, bb.h);
  const availW = Math.max(1, w / (1 + 2 * padding));
  const availH = Math.max(1, h / (1 + 2 * padding));
  const fit = Math.min(availW / contentW, availH / contentH);
  const zoom = Math.min(maxZoom, Math.max(minZoom, fit));
  return {
    fit,
    panX: (w - contentW * zoom) / 2 - bb.minX * zoom,
    panY: (h - contentH * zoom) / 2 - bb.minY * zoom,
    zoom,
  };
}
