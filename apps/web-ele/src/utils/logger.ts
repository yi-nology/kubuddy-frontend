/* oxlint-disable no-console -- 本模块是应用唯一的 console 出口：集中在此才能统一分级 / 脱敏 / 取现场。 */

/**
 * 统一日志（KuBuddy 应用层唯一的 console 出口）。
 *
 * 为什么要有它：本仓此前**没有任何日志抽象**，全应用只有 10 处零散 console，
 * 且分布在各页面里 —— 线上出问题时既拿不到请求上下文，也拿不到最近发生了什么。
 * 这里把「写日志」收敛成一个模块，换来四件事：
 *
 *   1. **分级**：debug / info / warn / error，生产默认只放行 warn 以上，
 *      调试时不必改代码 —— 浏览器里 `localStorage.setItem('kb-log-level','debug')`
 *      刷新即生效；
 *   2. **作用域**：每条日志带 `[api.request]` 这样的模块前缀，过滤时能按模块看；
 *   3. **脱敏**：authorization / token / password / secret / cookie / kubeconfig
 *      这类键名一律替换成 [REDACTED]，避免把凭据写进控制台或用户反馈的截图里；
 *   4. **现场**：最近 200 条留在内存环形缓冲里，现场可 `__KUBUDDY_LOG__.dump()`
 *      一次性导出成 JSON（用户报障时让 ta 复制这一段，比「打开 F12 复现一遍」靠谱）。
 *
 * 纪律：
 *   - 新增日志一律 `createLogger('模块名')`，不要在业务代码里直接 console.*；
 *   - 日志**必须**吞掉自身异常（序列化失败、存储不可用都不能影响业务）；
 *   - 不要记录响应体全量：大列表会把缓冲冲干净，传摘要或计数即可。
 */

/** 日志级别；`silent` 只用于运行时临时静默，不作为默认值。 */
export type LogLevel = 'debug' | 'error' | 'info' | 'silent' | 'warn';

export interface LogRecord {
  /** ISO 时间戳（导出后可读，不依赖本地时钟格式）。 */
  at: string;
  /** 附加细节（已脱敏、已限深）。 */
  detail?: unknown;
  level: LogLevel;
  message: string;
  scope: string;
  /** 进程内递增序号，便于判断两条日志的先后（同毫秒也不歧义）。 */
  seq: number;
}

const LEVEL_WEIGHT: Record<LogLevel, number> = {
  debug: 10,
  error: 40,
  info: 20,
  silent: 100,
  warn: 30,
};

/** 环形缓冲容量：够还原一次页面操作的来龙去脉，又不至于占内存。 */
const RING_SIZE = 200;
/** 序列化限深，防深层 K8s 对象把缓冲撑爆。 */
const MAX_DEPTH = 4;
const MAX_ARRAY_ITEMS = 20;
const MAX_OBJECT_KEYS = 30;
const MAX_STRING_LENGTH = 500;

const REDACTED = '[REDACTED]';

/**
 * 需要脱敏的键名（大小写不敏感，按整键匹配）。
 *
 * 只按**键名**判，不按值猜：值是随机串时无从判断，而这类敏感字段的键名是稳定的。
 * `data` / `items` 这类通用容器不在此列（它们承载的是业务数据，不是凭据）。
 */
const SENSITIVE_KEY =
  /^(access[-_]?token|api[-_]?key|authorization|client[-_]?secret|cookie|credential|id[-_]?token|kubeconfig|passwd|password|private[-_]?key|refresh[-_]?token|secret|session[-_]?id|set-cookie|signature|token|totp|totp[-_]?code)$/i;

const STORAGE_KEY = 'kb-log-level';

const ENV_DEV = Boolean(
  (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV,
);

/** 运行时可调级别：默认开发 debug、生产 warn。 */
let currentLevel: LogLevel = ENV_DEV ? 'debug' : 'warn';

const ring: LogRecord[] = [];
let seq = 0;

function isLogLevel(value: unknown): value is LogLevel {
  return (
    typeof value === 'string' &&
    Object.prototype.hasOwnProperty.call(LEVEL_WEIGHT, value)
  );
}

/** 读持久化的级别（存储不可用 ⇒ 忽略，保持默认）。 */
function loadLevelOverride(): void {
  try {
    const stored = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (isLogLevel(stored)) {
      currentLevel = stored;
    }
  } catch {
    // 隐私模式下 localStorage 可能抛异常 ⇒ 忽略
  }
}

/**
 * 把任意值转成可安全序列化的结构。
 *
 * 三件必须做的事：循环引用打标（否则 JSON.stringify 直接抛）、
 * 敏感键脱敏、长度/深度截断。读属性本身也可能抛（getter），逐项 try。
 */
function sanitize(
  value: unknown,
  depth = 0,
  seen = new WeakSet<object>(),
): unknown {
  for (;;) {
    if (value === null || value === undefined) return value;

    const type = typeof value;

    if (type === 'string') {
      const text = value as string;
      return text.length > MAX_STRING_LENGTH
        ? `${text.slice(0, MAX_STRING_LENGTH)}…(+ ${text.length - MAX_STRING_LENGTH})`
        : text;
    }
    if (type === 'number' || type === 'boolean' || type === 'bigint')
      return value;
    if (type === 'function') return '[Function]';
    if (type === 'symbol') return String(value);

    if (value instanceof Date) {
      return Number.isNaN(value.getTime())
        ? 'Invalid Date'
        : value.toISOString();
    }

    if (value instanceof Error) {
      return {
        message: value.message,
        name: value.name,
        stack: value.stack,
      };
    }

    if (depth >= MAX_DEPTH) {
      return Array.isArray(value) ? '[Array]' : '[Object]';
    }

    if (seen.has(value as object)) return '[Circular]';
    seen.add(value as object);

    if (Array.isArray(value)) {
      const items = value
        .slice(0, MAX_ARRAY_ITEMS)
        .map((item) => sanitize(item, depth + 1, seen));
      if (value.length > MAX_ARRAY_ITEMS) {
        items.push(`…(+ ${value.length - MAX_ARRAY_ITEMS})`);
      }
      seen.delete(value as object);
      return items;
    }

    if (value instanceof Map) {
      seen.delete(value as object);
      value = Object.fromEntries(value);
      continue;
    }
    if (value instanceof Set) {
      seen.delete(value as object);
      value = [...value];
      continue;
    }

    const source = value as Record<string, unknown>;
    // Secret 的敏感内容藏在 data / stringData 的值里（键名不可预判）
    const secretLike = source.kind === 'Secret';
    const out: Record<string, unknown> = {};
    let count = 0;
    for (const [key, entry] of Object.entries(source)) {
      if (count >= MAX_OBJECT_KEYS) {
        out['…'] = `(+ ${Object.keys(source).length - MAX_OBJECT_KEYS} keys)`;
        break;
      }
      if (SENSITIVE_KEY.test(key)) {
        out[key] = REDACTED;
      } else if (secretLike && (key === 'data' || key === 'stringData')) {
        out[key] = redactValues(entry);
      } else {
        try {
          out[key] = sanitize(entry, depth + 1, seen);
        } catch (error) {
          out[key] = `[Unreadable: ${(error as Error)?.message ?? 'error'}]`;
        }
      }
      count += 1;
    }
    // 只在「祖先链」上判重：同一对象被两个兄弟字段引用是正常结构，不该报 Circular
    seen.delete(value as object);
    return out;
  }
}

/**
 * Secret 类对象的 `data` / `stringData`：键名是用户自定义的
 * （`foo` / `config.yaml` / `tls.crt` 都可能出现），按名字判不出来
 * ⇒ 只能按「这是个 Secret」整体脱敏，**保留键名**便于对账。
 */
function redactValues(value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return REDACTED;
  }
  const out: Record<string, unknown> = {};
  const keys = Object.keys(value as Record<string, unknown>).slice(
    0,
    MAX_OBJECT_KEYS,
  );
  for (const key of keys) {
    out[key] = REDACTED;
  }
  return out;
}

function write(
  level: LogLevel,
  scope: string,
  message: string,
  detail?: unknown,
): void {
  try {
    const record: LogRecord = {
      at: new Date().toISOString(),
      level,
      message,
      scope,
      seq: (seq += 1),
    };
    if (detail !== undefined) {
      record.detail = sanitize(detail);
    }

    // 缓冲只留 warn 以上 + 全部（缓冲容量有限，debug 海量会冲掉现场）——
    // 这里仍全部记录，靠容量淘汰；定位问题时 dump 出来按 level 过滤即可。
    ring.push(record);
    if (ring.length > RING_SIZE) {
      ring.splice(0, ring.length - RING_SIZE);
    }

    if (LEVEL_WEIGHT[level] < LEVEL_WEIGHT[currentLevel]) {
      return;
    }

    const prefix = `[kb:${scope}]`;
    const lead = `${prefix} ${message}`;
    switch (level) {
      case 'debug': {
        console.debug(
          lead,
          ...(record.detail === undefined ? [] : [record.detail]),
        );
        break;
      }
      case 'error': {
        console.error(
          lead,
          ...(record.detail === undefined ? [] : [record.detail]),
        );
        break;
      }
      case 'info': {
        console.info(
          lead,
          ...(record.detail === undefined ? [] : [record.detail]),
        );
        break;
      }
      case 'warn': {
        console.warn(
          lead,
          ...(record.detail === undefined ? [] : [record.detail]),
        );
        break;
      }
      // silent 不输出
    }
  } catch {
    // 日志失败绝不影响业务
  }
}

export interface Logger {
  /** 派生一个子作用域（`api` → `api.request`）。 */
  child: (sub: string) => Logger;
  debug: (message: string, detail?: unknown) => void;
  error: (message: string, detail?: unknown) => void;
  info: (message: string, detail?: unknown) => void;
  trace: () => string;
  warn: (message: string, detail?: unknown) => void;
}

/** 建一个带作用域的 logger；同一 scope 反复调用没有副作用。 */
export function createLogger(scope: string): Logger {
  const logger: Logger = {
    child: (sub: string) => createLogger(`${scope}.${sub}`),
    debug: (message, detail) => write('debug', scope, message, detail),
    error: (message, detail) => write('error', scope, message, detail),
    info: (message, detail) => write('info', scope, message, detail),
    trace: () => `${scope}#${seq + 1}`,
    warn: (message, detail) => write('warn', scope, message, detail),
  };
  return logger;
}

/** 当前级别。 */
export function getLogLevel(): LogLevel {
  return currentLevel;
}

/** 运行时改级别（同时落 localStorage，刷新后仍生效）。 */
export function setLogLevel(level: LogLevel): void {
  currentLevel = level;
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, level);
  } catch {
    // 忽略：只影响「刷新后是否保留」
  }
}

/** 取出缓冲快照（副本，外部改不到内部状态）。 */
export function dumpLogs(): LogRecord[] {
  return ring.map((item) => ({ ...item }));
}

/** 清空缓冲。 */
export function clearLogs(): void {
  ring.length = 0;
}

/** 慢操作阈值（毫秒）。 */
export const SLOW_THRESHOLD_MS = 1500;

/**
 * 高精度计时（performance.now 不可用时退回 Date.now）。
 *
 * 单独导出是为了让请求中间件与页面耗时统计共用同一套口径。
 */
export function nowMs(): number {
  return typeof performance !== 'undefined' &&
    typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

/** 把 Error / 未知值统一成可打印摘要（不重复打栈）。 */
export function describeError(error: unknown): {
  message: string;
  name: string;
} {
  if (error instanceof Error) {
    return { message: error.message, name: error.name };
  }
  if (typeof error === 'string') {
    return { message: error, name: 'string' };
  }
  const record = error as null | Record<string, unknown>;
  const message =
    (typeof record?.message === 'string' && record.message) || 'unknown error';
  return { message, name: 'unknown' };
}

/** 应用级 logger（bootstrap / 全局兜底用）。 */
export const appLogger = createLogger('app');

/**
 * 暴露现场入口给开发者控制台：
 *   __KUBUDDY_LOG__.dump()   // 导出最近 200 条
 *   __KUBUDDY_LOG__.level()  // 看当前级别
 *   __KUBUDDY_LOG__.setLevel('debug')
 */
function installDebugHandle(): void {
  try {
    (globalThis as unknown as Record<string, unknown>).__KUBUDDY_LOG__ = {
      clear: clearLogs,
      dump: dumpLogs,
      level: getLogLevel,
      setLevel: setLogLevel,
    };
  } catch {
    // 忽略
  }
}

loadLevelOverride();
installDebugHandle();
