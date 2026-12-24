/**
 * vxe-table 可访问性与排序控件形态补丁 —— 对齐原版（Element Plus）。
 *
 * 原版实测（20 环境 + 原版 dist 双向取证）：
 *   · 行展开控件是 `<button class="el-table__expand-icon" aria-label="展开当前行|收起当前行"
 *     aria-expanded="true|false">`（EP 2.14 `table/src/config.mjs` 的 `expand.renderCell`）——差异 C1；
 *   · 表头排序控件是 `<button class="caret-wrapper" aria-label="按 {列名} 排序">`，
 *     内含 `<i class="sort-caret ascending">` + `<i class="sort-caret descending">`
 *     （EP 2.14 `table/src/table-header/index.mjs`），且 `th[aria-sort]` 随排序态更新——差异 C2。
 *
 * vxe-table 4.18 两者都不带：
 *   · 展开 = `span.vxe-table--expanded[.is--active] > i.vxe-table--expand-btn`
 *     ——**展开态在父级 span 的 `is--active` 类上**，按钮自身没有任何状态属性；
 *   · 排序 = `span.vxe-cell--sort` > `i.vxe-sort--asc-btn` / `i.vxe-sort--desc-btn`（图标字体）。
 *
 * ⇒ 本模块做三件事：
 *   1. 展开控件补 role/aria-label/aria-expanded（展开态从父级 span 取）；
 *   2. **把 `span.vxe-cell--sort` 换成原版同构的 `button.caret-wrapper`**（含自绘 EP 同款三角），
 *      这样 DOM 标签名、类名、aria 全与原版一致（残差「排序标签名」）；
 *   3. 排序高亮与 `th[aria-sort]` 由**页面自己的排序三态**驱动（服务端排序页拿不到 vxe 内部实例）。
 *
 * ⚠️ 页面每页 ≤100 行、不触发 vxe 虚拟滚动；替换由一个全局 MutationObserver 兜住
 *    （vxe 每次重绘表头都会重建 `span.vxe-cell--sort` ⇒ 替换必须能自动重做）。
 */

/** 展开控件文案（照 EP 的 el.table.expandRowLabel / collapseRowLabel）。 */
const EXPAND_LABEL = '展开当前行';
const COLLAPSE_LABEL = '收起当前行';

/** 排序态：某列的标题 + 方向。 */
export interface SortState {
  /** 列标题（与表头文案一致）。 */
  title: string;
  /** 排序方向。 */
  order: 'ascending' | 'descending' | 'none';
}

/** 找补丁作用域：默认整页。 */
function resolveRoot(root?: null | ParentNode): null | ParentNode {
  if (root) return root;
  return typeof document === 'undefined' ? null : document;
}

/** 该展开按钮是否处于「已展开」态。 */
function isExpanded(btn: Element): boolean {
  const host = btn.closest('.vxe-table--expanded');
  if (host?.classList.contains('is--active')) return true;
  if (btn.classList.contains('is-expanded')) return true;
  if (btn.getAttribute('aria-expanded') === 'true') return true;
  return !!btn.closest('.vxe-body--expanded-row');
}

/**
 * 给 vxe 行展开控件补 `role="button"` + `aria-label` + `aria-expanded`。
 *
 * 照 EP 的语义：展开态给「收起当前行」，否则「展开当前行」。
 */
export function patchExpandAriaLabel(root?: null | ParentNode): void {
  const scope = resolveRoot(root);
  if (!scope) return;
  scope
    .querySelectorAll<HTMLElement>(
      '.vxe-table--expand-btn, .vxe-cell--expand-btn',
    )
    .forEach((btn) => {
      const expanded = isExpanded(btn);
      const label = expanded ? COLLAPSE_LABEL : EXPAND_LABEL;
      const host = btn.closest<HTMLElement>('.vxe-table--expanded') ?? btn;

      if (host.getAttribute('role') !== 'button') {
        host.setAttribute('role', 'button');
      }
      const ariaExpanded = expanded ? 'true' : 'false';
      if (host.getAttribute('aria-expanded') !== ariaExpanded) {
        host.setAttribute('aria-expanded', ariaExpanded);
      }
      if (host.getAttribute('aria-label') !== label) {
        host.setAttribute('aria-label', label);
      }
      // 探针可能按图标粒度取值 ⇒ 按钮自身也带同一文案。
      if (btn.getAttribute('aria-label') !== label) {
        btn.setAttribute('aria-label', label);
      }
    });
}

/** 该表头列的标题文本。 */
function headerTitle(th: Element | null): string {
  if (!th) return '';
  const titleEl = th.querySelector<HTMLElement>('.vxe-cell--title');
  return (titleEl?.textContent ?? th.textContent ?? '')
    .replaceAll(/\s+/g, ' ')
    .trim();
}

/**
 * 把 vxe 的 `span.vxe-cell--sort` 换成原版同构的 `button.caret-wrapper`。
 *
 * 替换后：
 *   · DOM 标签名 = button（原版也是 button）——残差「排序标签名」消除；
 *   · 类名 = caret-wrapper，内含 `i.sort-caret.ascending` / `i.sort-caret.descending`（原版同款）；
 *   · `aria-label` = 「按 {列名} 排序」（原版同款）；
 *   · 点击冒泡到 th ⇒ vxe 的 `sortConfig.trigger:'cell'` 照旧触发排序（不另接事件）。
 *
 * ⚠️ 三角是自绘的（vxe 自己的图标是图标字体，类名对不上原版），高亮由页面三态驱动。
 */
/**
 * 清理「错位」的排序控件。
 *
 * 背景（2026-12-14 现网实测）：vxe 的**列集变化**（自适应可选列的显隐）后，Vue 按**下标**
 * 复用表头 DOM ⇒ 已被替换成 button 的排序控件会随旧单元格漂到**别的列**上。
 * 实测 deployments 页：排序控件跑到「镜像」列，aria-label 还写着「按 创建时间 排序」；
 * 原版只有「创建时间」列有排序控件（产物 index-CK330gch.js 的列定义里其余列都没有 sortable）。
 * ⇒ 页面上多出一个原版没有的排序控件（点它还会按「创建时间」排序，行为与所在列不符）。
 *
 * 判据：排序控件的 aria-label 必须等于它**所在 th** 的列名（`按 {列名} 排序`），
 * 不等（或所在 th 没有列名）即漂移 ⇒ 删掉。
 */
export function dropMisplacedSortButtons(root?: null | ParentNode): void {
  const scope = resolveRoot(root);
  if (!scope) return;
  scope.querySelectorAll<HTMLElement>('th').forEach((th) => {
    const btn = th.querySelector<HTMLElement>('button.caret-wrapper');
    if (!btn) return;
    const title = headerTitle(th);
    const label = btn.getAttribute('aria-label') ?? '';
    if (!title || label !== `按 ${title} 排序`) btn.remove();
  });
}

export function patchSortButton(root?: null | ParentNode): void {
  const scope = resolveRoot(root);
  if (!scope) return;
  scope
    .querySelectorAll<HTMLElement>('th span.vxe-cell--sort')
    .forEach((span) => {
      const th = span.closest<HTMLElement>('th');
      const title = headerTitle(th);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'caret-wrapper';
      const asc = document.createElement('i');
      asc.className = 'sort-caret ascending';
      const desc = document.createElement('i');
      desc.className = 'sort-caret descending';
      btn.append(asc);
      btn.append(desc);
      if (title) btn.setAttribute('aria-label', `按 ${title} 排序`);
      btn.dataset.kbSortBtn = '1';
      span.replaceWith(btn);
    });
  // \u5217集\u53d8\u5316\u540e\u8868\u5934 DOM \u6309\u4e0b\u6807\u590d\u7528 \u21d2 \u6392\u5e8f\u63a7\u4ef6\u53ef\u80fd\u6f02\u5230\u522b\u7684\u5217\u4e0a \u21d2 \u6e05\u6389\u3002
  dropMisplacedSortButtons(scope);
}

/**
 * 按**已知状态**给各列表头写排序态：`th[aria-sort]` + `button.caret-wrapper` 的高亮类。
 *
 * 适用场景：页面自己持有排序三态（服务端排序、每次写数据都重建列的表格），
 * vxe 的 `column.order` 会随列重建丢失 ⇒ 从图标推导不出排序态，
 * 此时以**页面状态**为准（比从 DOM 猜更可靠）。
 *
 * @param states 当前生效的排序（可多列；未列出的列按 'none' 处理）
 */
export function markSortStates(
  states: SortState[],
  root?: null | ParentNode,
): void {
  const scope = resolveRoot(root);
  if (!scope) return;
  const byTitle = new Map(states.map((s) => [s.title, s.order]));
  scope.querySelectorAll<HTMLElement>('th').forEach((th) => {
    const title = headerTitle(th);
    const order = byTitle.get(title) ?? 'none';
    if (th.getAttribute('aria-sort') !== order) {
      th.setAttribute('aria-sort', order);
    }
    const btn = th.querySelector<HTMLElement>('button.caret-wrapper');
    if (!btn) return;
    // 原版 EP 的激活口径：button 上加 ascending / descending。
    btn.classList.toggle('ascending', order === 'ascending');
    btn.classList.toggle('descending', order === 'descending');
  });
}

/**
 * 注册排序态来源并启动全局观察器。
 *
 * 观察器负责两件事：
 *   1. vxe 重绘表头后把新的 `span.vxe-cell--sort` 再替换成 `button.caret-wrapper`；
 *   2. 每次 DOM 变化后按页面三态刷新高亮与 `aria-sort`。
 *
 * provider 是闭包（读页面的 ref）⇒ 排序状态一变，高亮自动跟上。
 */
let sortObserver: MutationObserver | null = null;
let sortStateProvider: (() => SortState[]) | null = null;

export function watchSortStates(
  getStates: () => SortState[],
  root?: null | ParentNode,
): void {
  sortStateProvider = getStates;
  const scope = resolveRoot(root);
  if (!scope || typeof MutationObserver === 'undefined') return;
  if (sortObserver) {
    sortObserver.disconnect();
  }
  const apply = () => {
    patchSortButton(scope);
    if (sortStateProvider) markSortStates(sortStateProvider(), scope);
  };
  sortObserver = new MutationObserver(() => apply());
  sortObserver.observe(scope, {
    attributes: true,
    childList: true,
    subtree: true,
    attributeFilter: ['class'],
  });
  apply();
}

/**
 * 断开全局排序观察器并清掉页面闭包（#78）。
 *
 * 组件卸载时必须调用：观察器与 `sortStateProvider` 是模块级的，不清理会跨页存活
 * （旧页面的 ref 被闭包持有，且下一次列表页挂载前仍持续响应 DOM 变化）。
 */
export function disposeSortObserver(): void {
  sortObserver?.disconnect();
  sortObserver = null;
  sortStateProvider = null;
}

/**
 * 给 vxe 表头排序控件补 `role="button"` + `aria-label="按 {列名} 排序"`。
 *
 * 列名取同一 `th` 里的 `.vxe-cell--title`（取不到就退回 `th` 自身文本）。
 * ⚠️ 排序控件被 `patchSortButton` 换成 button 后，这里只补 aria-label，不再动结构。
 */
export function patchSortAriaLabel(root?: null | ParentNode): void {
  const scope = resolveRoot(root);
  if (!scope) return;
  scope
    .querySelectorAll<HTMLElement>(
      'th .vxe-cell--sort, .vxe-header--column .vxe-cell--sort',
    )
    .forEach((el) => {
      const th = el.closest<HTMLElement>('th, .vxe-header--column');
      const title = headerTitle(th);
      if (!title) return;
      const label = `按 ${title} 排序`;
      if (el.getAttribute('aria-label') !== label) {
        el.setAttribute('aria-label', label);
      }
      if (el.getAttribute('role') !== 'button') {
        el.setAttribute('role', 'button');
      }
    });
}

/** 一次补齐（展开 + 排序控件形态）。表格数据写完 / 展开态变化后各调用一次。 */
export function patchVxeA11y(root?: null | ParentNode): void {
  patchExpandAriaLabel(root);
  patchSortButton(root);
  patchSortAriaLabel(root);
}
