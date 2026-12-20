/**
 * 「创建时间」范围筛选的时区换算（原版 kbCachedList 的 W() 口径）。
 *
 * 原版行为（kuboard-v4.3.7.1 frontend/dist/assets/js/kbCachedList-*.js）：
 *   · 筛选项「创建时间」是 datetimerange，valueFormat = `YYYY-MM-DD HH:mm:ss`；
 *   · 选中后按「时区」下拉把**墙上时间**换算成带毫秒与偏移的 RFC3339 再发后端：
 *       createTimeStart = fmt(tz(createTime[0], timeZone))
 *       createTimeEnd   = fmt(tz(createTime[1] + '.999', timeZone))
 *     即结束时间补 999 毫秒（闭区间到该秒末）。
 *   · 时区默认值 = 集群时区（search 模式）或浏览器时区 `tz.guess()`。
 *
 * 后端 query spec 的日期布局是 `2006-01-02T15:04:05.000Z07:00`
 * （kubuddy-service/biz/service/query_spec_gen.go），所以这里输出同形态。
 *
 * 不引 dayjs 时区插件：Intl.DateTimeFormat 已能给出任意 IANA 时区在某一瞬间的偏移，
 * 且没有额外依赖面。
 */

/** 墙上时间（`YYYY-MM-DD HH:mm:ss`，可带 1–3 位毫秒）。 */
const LOCAL_RE =
  /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?$/;

/** 浏览器时区（原版 `dayjs.tz.guess()` = `Intl.DateTimeFormat().resolvedOptions().timeZone`）。 */
export function guessTimeZone(): string {
  try {
    return new Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/** 时区不可用时退回浏览器时区（Intl 对未知时区会抛 RangeError）。 */
function safeZone(timeZone: string): string {
  const tz = (timeZone ?? '').trim();
  if (!tz) return guessTimeZone();
  try {
    // 仅校验时区合法性：非法时区构造/格式化会抛 RangeError
    new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(0);
    return tz;
  } catch {
    return guessTimeZone();
  }
}

/**
 * 某一瞬间在指定时区的偏移（分钟，东八区 = +480）。
 *
 * 做法：把该瞬间按目标时区格式化回墙上时间，再与 UTC 瞬间相减。
 */
export function zoneOffsetMinutes(instantMs: number, timeZone: string): number {
  const dtf = new Intl.DateTimeFormat('en-US', {
    day: '2-digit',
    hour: '2-digit',
    hour12: false,
    minute: '2-digit',
    month: '2-digit',
    second: '2-digit',
    timeZone,
    year: 'numeric',
  });
  const parts: Record<string, number | undefined> = {};
  for (const p of dtf.formatToParts(new Date(instantMs))) {
    if (p.type !== 'literal') parts[p.type] = Number(p.value);
  }
  // noUncheckedIndexedAccess 下取字段要显式兜底（缺字段按 0 算，偏移只会落到 0）
  const num = (key: string): number => {
    const v = parts[key];
    return typeof v === 'number' && Number.isFinite(v) ? v : 0;
  };
  // 个别引擎在午夜给 hour=24
  const hour = num('hour') === 24 ? 0 : num('hour');
  const asUtc = Date.UTC(
    num('year'),
    num('month') - 1,
    num('day'),
    hour,
    num('minute'),
    num('second'),
  );
  return Math.round((asUtc - instantMs) / 60_000);
}

/** 偏移分钟 ⇒ `+08:00` / `-05:00` / `+05:30`。 */
function formatOffset(minutes: number): string {
  const sign = minutes < 0 ? '-' : '+';
  const abs = Math.abs(minutes);
  const hh = String(Math.floor(abs / 60)).padStart(2, '0');
  const mm = String(abs % 60).padStart(2, '0');
  return `${sign}${hh}:${mm}`;
}

/**
 * 墙上时间 + 时区 ⇒ RFC3339（带毫秒与偏移）。
 *
 * @param local 形如 `2026-12-09 10:00:00`（也接受 `T` 分隔与 `.SSS`）
 * @param timeZone IANA 时区名
 * @param ms 毫秒（原版结束时间用 999）
 * @returns 形如 `2026-12-09T10:00:00.000+08:00`；输入不合法返回空串
 */
export function toRfc3339InZone(
  local: string,
  timeZone: string,
  ms = 0,
): string {
  const m = LOCAL_RE.exec((local ?? '').trim());
  if (!m) return '';
  const [, y, mo, d, h, mi, s] = m;
  const tz = safeZone(timeZone);
  // 输入自带毫秒时以输入为准（原版只给结束时间补 .999，其余原样透传）
  const millis = m[7]
    ? Number(m[7].padEnd(3, '0'))
    : Number(String(ms).padStart(3, '0').slice(0, 3));
  // 先把墙上时间当 UTC 估一次偏移，再用修正后的瞬间取第二次（跨 DST 边界才准）。
  const wallAsUtc = Date.UTC(
    Number(y),
    Number(mo) - 1,
    Number(d),
    Number(h),
    Number(mi),
    Number(s),
    millis,
  );
  let offset = zoneOffsetMinutes(wallAsUtc, tz);
  const instant = wallAsUtc - offset * 60_000;
  const offset2 = zoneOffsetMinutes(instant, tz);
  if (offset2 !== offset) offset = offset2;
  return `${y}-${mo}-${d}T${h}:${mi}:${s}.${String(millis).padStart(
    3,
    '0',
  )}${formatOffset(offset)}`;
}

/**
 * 「时区」下拉的选项（原版 KbTimeZonePicker 的 5 组 39 项，逐项一致：
 * 分组标签、时区值、偏移文案、中文名）。
 */
export interface TimeZoneOption {
  label: string;
  offset: string;
  value: string;
}

export interface TimeZoneGroup {
  label: string;
  timezones: TimeZoneOption[];
}

export const TIMEZONE_GROUPS: TimeZoneGroup[] = [
  {
    label: '亚洲',
    timezones: [
      { label: '上海', offset: 'UTC+08:00', value: 'Asia/Shanghai' },
      { label: '香港', offset: 'UTC+08:00', value: 'Asia/Hong_Kong' },
      { label: '台北', offset: 'UTC+08:00', value: 'Asia/Taipei' },
      { label: '新加坡', offset: 'UTC+08:00', value: 'Asia/Singapore' },
      { label: '东京', offset: 'UTC+09:00', value: 'Asia/Tokyo' },
      { label: '首尔', offset: 'UTC+09:00', value: 'Asia/Seoul' },
      { label: '曼谷', offset: 'UTC+07:00', value: 'Asia/Bangkok' },
      { label: '雅加达', offset: 'UTC+07:00', value: 'Asia/Jakarta' },
      { label: '达卡', offset: 'UTC+06:00', value: 'Asia/Dhaka' },
      { label: '新德里', offset: 'UTC+05:30', value: 'Asia/Kolkata' },
      { label: '卡拉奇', offset: 'UTC+05:00', value: 'Asia/Karachi' },
      { label: '迪拜', offset: 'UTC+04:00', value: 'Asia/Dubai' },
      { label: '德黑兰', offset: 'UTC+03:30', value: 'Asia/Tehran' },
    ],
  },
  {
    label: '欧洲',
    timezones: [
      { label: '伦敦', offset: 'UTC+00:00', value: 'Europe/London' },
      { label: '都柏林', offset: 'UTC+00:00', value: 'Europe/Dublin' },
      { label: '巴黎', offset: 'UTC+01:00', value: 'Europe/Paris' },
      { label: '柏林', offset: 'UTC+01:00', value: 'Europe/Berlin' },
      { label: '罗马', offset: 'UTC+01:00', value: 'Europe/Rome' },
      { label: '赫尔辛基', offset: 'UTC+02:00', value: 'Europe/Helsinki' },
      { label: '雅典', offset: 'UTC+02:00', value: 'Europe/Athens' },
      { label: '莫斯科', offset: 'UTC+03:00', value: 'Europe/Moscow' },
    ],
  },
  {
    label: '美洲',
    timezones: [
      { label: '纽约', offset: 'UTC-05:00', value: 'America/New_York' },
      { label: '多伦多', offset: 'UTC-05:00', value: 'America/Toronto' },
      { label: '芝加哥', offset: 'UTC-06:00', value: 'America/Chicago' },
      { label: '丹佛', offset: 'UTC-07:00', value: 'America/Denver' },
      { label: '洛杉矶', offset: 'UTC-08:00', value: 'America/Los_Angeles' },
      { label: '安克雷奇', offset: 'UTC-09:00', value: 'America/Anchorage' },
      { label: '加拉加斯', offset: 'UTC-04:00', value: 'America/Caracas' },
      {
        label: '布宜诺斯艾利斯',
        offset: 'UTC-03:00',
        value: 'America/Argentina/Buenos_Aires',
      },
      { label: '圣保罗', offset: 'UTC-03:00', value: 'America/Sao_Paulo' },
    ],
  },
  {
    label: '大洋洲',
    timezones: [
      { label: '悉尼', offset: 'UTC+10:00', value: 'Australia/Sydney' },
      { label: '布里斯班', offset: 'UTC+10:00', value: 'Australia/Brisbane' },
      { label: '奥克兰', offset: 'UTC+12:00', value: 'Pacific/Auckland' },
      { label: '斐济', offset: 'UTC+12:00', value: 'Pacific/Fiji' },
    ],
  },
  {
    label: '其他',
    timezones: [
      { label: '夏威夷', offset: 'UTC-10:00', value: 'Pacific/Honolulu' },
      { label: '中途岛', offset: 'UTC-11:00', value: 'Pacific/Midway' },
      { label: '亚速尔群岛', offset: 'UTC-01:00', value: 'Atlantic/Azores' },
      {
        label: '南乔治亚',
        offset: 'UTC-02:00',
        value: 'Atlantic/South_Georgia',
      },
      { label: '努美阿', offset: 'UTC+11:00', value: 'Pacific/Noumea' },
    ],
  },
];
