/**
 * 资源全景图 —— 详情抽屉「相关」页的卡片模型。
 *
 * 口径对齐原版 DetailsDrawer 的 related 计算：
 *   - 按「对方节点」聚合多条边，关系标签去重后用 ", " 连接；
 *   - 方向：both（双向）/ out（上游，对方指向当前对象）/ in（下游，当前对象指向对方）；
 *   - 排序：out → in → both，再按对方名称本地化排序；
 *   - 「相关 (N)」的 N 是聚合后的对方节点数，不是边数。
 */
import type { GraphEdge, GraphNode } from './graph';

export type RelatedDirection = 'both' | 'in' | 'out';

export interface RelatedCard {
  direction: RelatedDirection;
  key: string;
  kind: string;
  label: string;
  namespace: string;
  nodeId: string;
  relationText: string;
}

export function buildRelatedCards(
  edges: GraphEdge[],
  selectedId: string,
  nodeById: Map<string, GraphNode>,
): RelatedCard[] {
  if (!selectedId) return [];
  const acc = new Map<
    string,
    { direction: RelatedDirection; labels: string[] }
  >();
  // 逐字对齐原版 DetailsDrawer 的 I 计算：默认方向先取 in/out，再按当前值翻转
  // （原版首次命中就会翻成 both，多条边继续在 both/in/out 之间切换；标签去重）。
  for (const e of edges) {
    const label = e.label || '';
    if (e.source === selectedId && e.target !== selectedId) {
      const item = acc.get(e.target) ?? { direction: 'in', labels: [] };
      item.direction = item.direction === 'in' ? 'both' : 'in';
      item.labels.push(label);
      acc.set(e.target, item);
    }
    if (e.target === selectedId && e.source !== selectedId) {
      const item = acc.get(e.source) ?? { direction: 'out', labels: [] };
      item.direction = item.direction === 'out' ? 'both' : 'out';
      item.labels.push(label);
      acc.set(e.source, item);
    }
  }
  const order: Record<RelatedDirection, number> = { both: 2, in: 1, out: 0 };
  const out: RelatedCard[] = [];
  for (const [nodeId, info] of acc) {
    const node = nodeById.get(nodeId);
    if (!node) continue;
    const labels = [...new Set(info.labels.filter(Boolean))];
    out.push({
      direction: info.direction,
      key: `${info.direction}-${nodeId}`,
      kind: node.kind || '?',
      label: node.label,
      namespace: node.namespace || '',
      nodeId,
      relationText: labels.join(', '),
    });
  }
  return out.toSorted(
    (a, b) =>
      order[a.direction] - order[b.direction] || a.label.localeCompare(b.label),
  );
}
