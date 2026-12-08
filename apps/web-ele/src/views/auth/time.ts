import dayjs from 'dayjs';

/**
 * auth 三页（用户 / 用户组 / 角色）的时间戳渲染口径 —— 对齐原版。
 *
 * 取证（2026-12-07，两侧各拿 admin token 同打 `GET /api/auth.*.cn/v4/role`）：
 *   · 原版：`metadata.createTime = "2026-12-07T16:14:20.319+08:00"`
 *   · 复刻：`metadata.createTime = "2026-12-07T19:11:34.003+08:00"`
 *   ⇒ **两侧 API 契约同形**（都是 ISO-8601 带毫秒）⇒ 差异不在后端，在**前端渲染**：
 *     原版表格显示 `2026-12-07 16:14:20+08:00`（空格分隔 / 秒精度 / 无毫秒），
 *     复刻此前直接把原始串显示成 `2026-12-07T19:11:34.003+08:00`。
 *
 * 空值口径：空 ⇒ `--`（与原版表格里的空单元格一致）。
 */
/**
 * 仅日期口径（原版展开块里「失效日期 / 密码失效日期」就是纯日期，不带时区）。
 *
 * `YYYY-MM-DD`；空值 ⇒ `--`（与原版空单元格一致）。
 */
export function formatAuthDate(v: unknown): string {
  if (v === undefined || v === null || v === '') return '--';
  const d = dayjs(v as string);
  return d.isValid() ? d.format('YYYY-MM-DD') : String(v);
}

export function formatAuthTime(v: unknown): string {
  if (v === undefined || v === null || v === '') return '--';
  const d = dayjs(v as string);
  return d.isValid() ? d.format('YYYY-MM-DD HH:mm:ssZ') : String(v);
}
