/**
 * vxe-table 可访问性补丁 —— 对齐原版（Element Plus）自带的 aria 口径。
 *
 * 原版实测（20 环境 + 原版 dist 双向取证）：
 *   · 行展开控件是 `<button class="el-table__expand-icon" aria-label="展开当前行|收起当前行"
 *     aria-expanded="true|false">`（EP 2.14 `table/src/config.mjs` 的 `expand.renderCell`）——差异 C1；
 *   · 表头排序控件是 `<button class="caret-wrapper" aria-label="按 {列名} 排序">`
 *     （EP 2.14 `table/src/table-header/index.mjs`），且 `th[aria-sort]` 随排序态更新——差异 C2。
 *
 * vxe-table 4.18 两者都不带任何 aria：
 *   · 展开 = `span.vxe-table--expanded[.is--active] > i.vxe-table--expand-btn`
 *     ——**展开态在父级 span 的 `is--active` 类上**，按钮自身没有任何状态属性；
 *   · 排序 = `span.vxe-cell--sort` > `i.vxe-sort--asc-btn` / `i.vxe-sort--desc-btn`
 *     ——类名里没有 aria。
 *
 * ⚠️ 因此不能只看按钮自身（既没有 `aria-expanded` 也没有 `is-expanded`），必须向父级
 * `span.vxe-table--expanded` 取 `is--active`。可交互元素也应是那个 span（vxe 把 onClick
 * 挂在 span 上），所以 `role="button"` / `aria-expanded` 都落在 span；按钮同时补
 * `aria-label`，便于按「图标」粒度取值的探针也能读到。
 *
 * 页面每页 ≤100 行、不触发 vxe 虚拟滚动，所以「写完数据补一次」就够。
 */

const EXPAND_LABEL = '展开当前行';
const COLLAPSE_LABEL = '收起当前行';

/** 找补丁作用域：默认整页。 */
function resolveRoot(root?: ParentNode | null): ParentNode | null {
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
export function patchExpandAriaLabel(root?: ParentNode | null): void {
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

/**
 * 给 vxe 表头排序控件补 `role="button"` + `aria-label="按 {列名} 排序"`。
 *
 * 列名取同一 `th` 里的 `.vxe-cell--title`（取不到就退回 `th` 自身文本）。
 */
export function patchSortAriaLabel(root?: ParentNode | null): void {
  const scope = resolveRoot(root);
  if (!scope) return;
  scope
    .querySelectorAll<HTMLElement>(
      'th .vxe-cell--sort, .vxe-header--column .vxe-cell--sort',
    )
    .forEach((el) => {
      const th = el.closest<HTMLElement>('th, .vxe-header--column');
      const titleEl = th?.querySelector<HTMLElement>('.vxe-cell--title');
      const title = (titleEl?.textContent ?? th?.textContent ?? '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!title) return;
      const label = `按 ${title} 排序`;
      if (el.getAttribute('aria-label') !== label) {
        el.setAttribute('aria-label', label);
      }
      if (el.getAttribute('role') !== 'button') {
        el.setAttribute('role', 'button');
      }
      // 原版是真正的 <button> ⇒ 可聚焦、可回车/空格触发。vxe 给的是 span + i 图标，
      // 这里补 tabindex 与键盘激活，让 role=button 不是空壳。
      if (!el.hasAttribute('tabindex')) {
        el.setAttribute('tabindex', '0');
      }
      if (!el.dataset['kbSortKeybound']) {
        el.dataset['kbSortKeybound'] = '1';
        el.addEventListener('keydown', (ev) => {
          if (ev.key !== 'Enter' && ev.key !== ' ') return;
          ev.preventDefault();
          const asc = el.querySelector<HTMLElement>('.vxe-sort--asc-btn');
          const desc = el.querySelector<HTMLElement>('.vxe-sort--desc-btn');
          const target =
            asc?.classList.contains('sort--active') && desc
              ? desc
              : (asc ?? desc);
          target?.click();
        });
      }

      // 排序态：原版 EP 在 th 上写 aria-sort（ascending / descending），vxe 没有。
      // vxe 的当前排序态只体现在图标类上：i.vxe-sort--asc-btn.sort--active / desc 同构。
      if (th) {
        const asc = !!th.querySelector('.vxe-sort--asc-btn.sort--active');
        const desc = !!th.querySelector('.vxe-sort--desc-btn.sort--active');
        const ariaSort = asc ? 'ascending' : desc ? 'descending' : 'none';
        if (th.getAttribute('aria-sort') !== ariaSort) {
          th.setAttribute('aria-sort', ariaSort);
        }
      }
    });
}

/**
 * 按**已知状态**给某一列的表头写排序态：`aria-sort` + 排序箭头高亮。
 *
 * 适用场景：页面自己持有排序三态（服务端排序、每次写数据都重建列的表格）。
 * 这类表格里 vxe 的 `column.order` 会被列重建冲掉 ⇒ ① 图标推导不出排序态，
 * ② `i.vxe-sort--asc-btn.sort--active` 也不会点亮。此时以**页面状态**为准，
 * 比从 DOM 猜更可靠：既补上 `th[aria-sort]`（原版 EP 由组件维护该属性），
 * 也补上 vxe 自己用的高亮类，让箭头与语义一致。
 *
 * @param title 列标题（与表头文案一致，按 `按 {title} 排序` 定位到同一控件）
 * @param order 'ascending' | 'descending' | 'none'
 */
export function markSortState(
  title: string,
  order: 'ascending' | 'descending' | 'none',
  root?: ParentNode | null,
): void {
  const scope = resolveRoot(root);
  if (!scope || !title) return;
  scope.querySelectorAll<HTMLElement>('th').forEach((th) => {
    const titleEl = th.querySelector<HTMLElement>('.vxe-cell--title');
    const text = (titleEl?.textContent ?? th.textContent ?? '')
      .replace(/\s+/g, ' ')
      .trim();
    if (text !== title) return;
    if (th.getAttribute('aria-sort') !== order) {
      th.setAttribute('aria-sort', order);
    }
    // 点亮 vxe 的排序箭头（类名与 vxe 渲染时一致）。
    th
      .querySelectorAll<HTMLElement>('.vxe-sort--asc-btn, .vxe-sort--desc-btn')
      .forEach((icon) => {
        const asc = icon.classList.contains('vxe-sort--asc-btn');
        const active =
          order === 'ascending' ? asc : order === 'descending' ? !asc : false;
        icon.classList.toggle('sort--active', active);
      });
  });
}

/**
 * 持续保持排序箭头高亮：vxe 每次重绘表头都会把图标 class 重置
 * （图标高亮由内部 `column.order` 决定，而服务端排序页拿不到 vxe 的内部实例）。
 * ⇒ 用 MutationObserver 盯住表头，重绘后立即按页面状态补回高亮与 aria-sort。
 *
 * @param getState 返回当前排序态（标题 + 方向）；返回 null 表示没有排序。
 */
let sortStateObserver: MutationObserver | null = null;

export function watchSortState(
  root: ParentNode | null,
  getState: () => { title: string; order: 'ascending' | 'descending' | 'none' } | null,
): void {
  sortStateObserver?.disconnect();
  const scope = resolveRoot(root);
  if (!scope || typeof MutationObserver === 'undefined') return;
  const apply = () => {
    const state = getState();
    if (!state) return;
    markSortState(state.title, state.order, scope);
  };
  sortStateObserver = new MutationObserver(() => apply());
  sortStateObserver.observe(scope, {
    attributes: true,
    childList: true,
    subtree: true,
    attributeFilter: ['class'],
  });
  apply();
}

/** 一次补齐（展开 + 排序）。表格数据写完 / 展开态变化后各调用一次。 */
export function patchVxeA11y(root?: ParentNode | null): void {
  patchExpandAriaLabel(root);
  patchSortAriaLabel(root);
}