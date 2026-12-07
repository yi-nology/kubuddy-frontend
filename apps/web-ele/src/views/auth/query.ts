/**
 * auth 三页（用户 / 用户组 / 角色）的「页面状态 → 请求参数」口径。
 *
 * 为什么单独抽出来：这三页的过滤项在 UI 上都摆着，但此前**只把其中一部分发出去**
 * ——「创建时间」范围、用户组「状态」、角色「作用域类型」都停在页面上，后端明明
 * 支持（`biz/service/auth.go` 的 listUser / listGroup / listRole 都解析
 * status / scopeType / startTime / endTime）⇒ 用户填了筛选却拿到未筛选的列表。
 * 把映射收成纯函数，三页共用一份，避免再次漏项，也便于单测。
 *
 * 时间口径：后端 `authDateLayout = "2006-01-02T15:04:05.000Z07:00"`；
 * `Date#toISOString()` 是同一形态（毫秒 + Z），Go 的 Z07:00 也接受 "Z"。
 */

/** 每页档位（与原版 el-pagination 的下拉一致）。 */
export const AUTH_PAGE_SIZES = [10, 20, 50, 100] as const;

/** 默认每页条数（原版实测 20）。 */
export const AUTH_PAGE_SIZE_DEFAULT = 20;

/** 分页请求参数。 */
export interface AuthPaging {
  pageNum: number;
  pageSize: number;
}

/** 时间范围请求参数。 */
export interface AuthTimeRange {
  endTime?: string;
  startTime?: string;
}

/**
 * 时间值 → 后端可解析的参数。
 *
 * 空值 / 非法日期一律返回 undefined（=「不发这个参数」）。绝不能把
 * `Invalid Date` 变成 `"Invalid Date"` 发出去 —— 后端会回 400。
 */
export function toAuthTimeParam(value: unknown): string | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime())) return undefined;
  return date.toISOString();
}

/** `el-date-picker`（datetimerange）的值 → `{startTime,endTime}`。 */
export function buildAuthTimeRange(range: unknown): AuthTimeRange {
  if (!Array.isArray(range) || range.length < 2) return {};
  const startTime = toAuthTimeParam(range[0]);
  const endTime = toAuthTimeParam(range[1]);
  const out: AuthTimeRange = {};
  if (startTime) out.startTime = startTime;
  if (endTime) out.endTime = endTime;
  return out;
}

/**
 * 丢掉空参数。
 *
 * 后端按「参数是否存在」判分支（`authQueryPresent`）；把 `''` 发出去会让
 * `name LIKE '%' + '' + '%'` 这类条件生效 —— 看着像没筛选，实际走了另一条路径。
 */
export function compactParams<T extends Record<string, unknown>>(
  params: T,
): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined) continue;
    if (typeof value === 'string' && value === '') continue;
    out[key] = value;
  }
  return out as Partial<T>;
}

/**
 * 组装列表请求：筛选条件 + 分页，空值一律不发。
 *
 * 抽成函数是为了让「翻页 / 筛选 → 请求参数」这条链可被单测覆盖：
 * 传 `pageNum: 2` 就必须真的发出 `pageNum: 2`（此前写死 1 ⇒ 永远拿第 1 页）。
 */
export function buildAuthQuery<T extends Record<string, unknown>>(
  filters: T,
  paging: AuthPaging,
): Partial<AuthPaging & T> {
  return compactParams({
    ...filters,
    pageNum: paging.pageNum,
    pageSize: paging.pageSize,
  });
}

/**
 * 页码收敛：删除 / 过滤后当前页可能已越界。
 *
 * 例：第 6 页只有 1 行，删掉后 total 变 100、pageSize 20 ⇒ 只有 5 页，
 * 当前页必须回到 5，否则会停在空页上。
 */
export function clampAuthPage(
  pageNum: number,
  pageSize: number,
  total: number,
): number {
  const size = pageSize > 0 ? pageSize : AUTH_PAGE_SIZE_DEFAULT;
  const safeTotal = Number.isFinite(total) ? Math.max(0, total) : 0;
  const lastPage = Math.max(1, Math.ceil(safeTotal / size));
  if (!Number.isFinite(pageNum) || pageNum < 1) return 1;
  return Math.min(Math.floor(pageNum), lastPage);
}

/**
 * 服务端没给 `total` 时的保守估算。
 *
 * 服务端分页下「本页行数」不是总数；但个别分支（如 webhook 未开启时的空页）
 * 会省略 total。此时至少保证 `(pageNum-1)*pageSize + 本页行数` 不为负。
 */
export function resolveAuthTotal(
  rawTotal: unknown,
  pageNum: number,
  pageSize: number,
  rowCount: number,
): number {
  // ⚠️ `Number(null) === 0`：null/undefined 是「没给」，不是「总数 0」。
  const total =
    rawTotal === null || rawTotal === undefined || rawTotal === ''
      ? Number.NaN
      : Number(rawTotal);
  if (Number.isFinite(total) && total >= 0) return total;
  const offset = Math.max(0, (pageNum - 1) * pageSize);
  return offset + Math.max(0, rowCount);
}
