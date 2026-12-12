/**
 * 后端日期字段的统一渲染格式。
 *
 * 真相源：\`kubuddy-service/biz/service/auth.go:176\` 的
 * \`authDateLayout = "2006-01-02T15:04:05.000Z07:00"\`
 * （= Jackson 的 \`yyyy-MM-dd'T'HH:mm:ss.SSSXXX\`，与
 * \`biz/service/user_key_secret.go\` 的 \`uksecDateRe\` 同一口径）。
 *
 * ⚠️ 用**本地时区偏移**形态（\`+08:00\`），不是 \`toISOString()\` 的 \`Z\` 形态：
 * 两者后端都收，但上游 SPA 发的是偏移形态，保持同样形态可让差分台按字面比对。
 */
import dayjs from 'dayjs';

export function formatJacksonDate(date: Date): string {
  const pad = (n: number, width = 2) => String(n).padStart(width, '0');
  const offsetMin = -date.getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMin);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/**
 * 原版 `gg()` 口径的**展示**格式化（列表 / 抽屉里的时间文本）。
 *
 * 逐字口径（原版产物实证）：
 *   · 入参为 '--' ⇒ 返回 '--'；
 *   · 入参为空（'' / null / undefined）⇒ 返回**空串**（原版渲染空文本，不是 '-'）；
 *   · 早于 2000-01-01（本地时区零点）⇒ 返回 '--'；
 *   · 其余 ⇒ dayjs `YYYY-MM-DD HH:mm:ssZ`（带 '+08:00' 这类本地偏移）。
 *
 * ⚠️ 复刻此前把后端 ISO 串原样渲染（`2026-12-13T03:07:11.377+08:00`），
 *    原版是 `2026-12-13 03:07:00+08:00` ⇒ 弹窗里逐字对不上。
 */
export function formatDisplayDateTime(input?: null | string): string {
  if (input === '--') {
    return '--';
  }
  if (!input) {
    return '';
  }
  const date = dayjs(input);
  if (date.isBefore(dayjs('2000-01-01'))) {
    return '--';
  }
  return date.format('YYYY-MM-DD HH:mm:ssZ');
}

/**
 * 宽松解析后端返回的日期串（\`yyyy-MM-dd HH:mm:ss\` 或 ISO 形态）。
 *
 * Safari 对空格分隔的形态 \`new Date('2026-01-01 10:00:00')\` 会给 Invalid Date
 * ⇒ 统一把首个空格换成 \`T\` 再交给 Date；解析不出来返回 null 由调用方兜底。
 */
export function parseJacksonDate(value?: null | string): Date | null {
  if (!value) {
    return null;
  }
  const normalized = String(value).trim().replace(' ', 'T');
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? null : d;
}
