/**
 * 容器日志流客户端（后端 :19095 标准库服务，ISSUE-004）。
 *
 * 后端真相来源：kubuddy/biz/service/logstream_server.go
 *
 * 端点（**不是 WebSocket**，是 HTTP chunked 流）：
 *   GET {httpBase}/k8s-ws/logstream?clusterId=&namespace=&podName=&tailLines=
 *   鉴权：Authorization: Bearer {JWT}（后端 CORS 已放行该头）
 *   行为：JWT 校验 → RBAC（pods/log）→ 集群 apiserver follow=true&tailLines 拉流 → 边读边吐。
 *
 * 前端行为：fetch + ReadableStream 逐块读取；行缓冲保留最近 N 行。
 *
 * ⚠️ 共享的基址/令牌解析放在 execstream.ts：本次交付只新增这两个流式客户端文件，
 *    不再拆第三个共享文件 ⇒ 直接复用，避免两份实现漂移。
 */

import { resolveAccessToken, streamBaseUrl } from '#/api/core/execstream';

/** 日志默认初始行数（对齐后端默认值）。 */
export const DEFAULT_TAIL_LINES = 2000;

/** 日志视图默认保留行数。 */
export const DEFAULT_MAX_LINES = 5000;

/** 日志流请求入参。 */
export interface LogStreamParams {
  /** 集群 uid。 */
  clusterId: string;
  /**
   * 目标容器（可选）。
   *
   * 后端（biz/service/logstream_server.go）会把它原样带进上游
   * `pods/log?container=<name>`。这条**必须**透传：Pod 有多个容器时，
   * apiserver 收到不带 container 的 pods/log 请求直接回 400
   * 「a container name must be specified for pod <pod>, choose one of: [...]」
   * ⇒ 多容器 Pod 的日志页只剩一条错误。留空则不带该参数。
   */
  container?: string;
  /** 命名空间。 */
  namespace: string;
  /** Pod 名。 */
  podName: string;
  /** 初始行数（tailLines）。 */
  tailLines?: number | string;
  /** 访问令牌（JWT）；缺省从 vben 令牌 store 取。 */
  token?: string;
  /**
   * 字符编码（UTF-8 / GBK，原版下拉）。
   *
   * 后端 logstream 目前不读该参数（原样字节流）；前端按它做客户端解码
   * （见 readLogStream 的 charset），同时透传到查询串以便后端后续支持。
   */
  charset?: string;
}

/** 构造日志流 URL。 */
export function buildLogStreamUrl(params: LogStreamParams): string {
  const {
    charset,
    clusterId,
    container,
    namespace,
    podName,
    tailLines = DEFAULT_TAIL_LINES,
  } = params;
  const query = new URLSearchParams({
    clusterId,
    namespace,
    podName,
    tailLines: String(tailLines),
  });
  if (container) {
    query.set('container', container);
  }
  if (charset) {
    query.set('charset', charset);
  }
  return `${streamBaseUrl()}/k8s-ws/logstream?${query.toString()}`;
}

/**
 * 打开日志流。
 * 响应头到达（resolve）⇒ 后端已连上集群日志流，可标记「已连接」。
 * 非 2xx / 无 body ⇒ 抛错（错误信息带后端返回的正文）。
 */
export async function openLogStream(
  params: LogStreamParams,
  signal?: AbortSignal,
): Promise<Response> {
  const token = params.token ?? resolveAccessToken();
  const response = await fetch(buildLogStreamUrl(params), {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    method: 'GET',
    signal,
  });
  if (!response.ok || !response.body) {
    const detail = await response.text().catch(() => '');
    const suffix = detail.trim() ? `：${detail.trim()}` : '';
    throw new Error(`日志流请求失败（HTTP ${response.status}）${suffix}`);
  }
  return response;
}

/**
 * 按所选字符编码构造流式 TextDecoder（#83）。
 *
 * 非 UTF-8（GBK 等）由浏览器本地解码；编码名非法时退回 UTF-8（不抛异常）。
 */
export function createLogDecoder(charset?: string): TextDecoder {
  const label = String(charset ?? '').trim();
  if (label && label.toLowerCase() !== 'utf8') {
    try {
      return new TextDecoder(label);
    } catch {
      // 不支持的编码名 ⇒ 退回 UTF-8
    }
  }
  return new TextDecoder('utf-8');
}

/**
 * 逐块读取日志流（按 charset 增量解码；缺省 UTF-8）。
 * 流结束（done）或读取出错时结束循环。
 */
export async function readLogStream(
  response: Response,
  onChunk: (text: string) => void,
  charset?: string,
): Promise<void> {
  const reader = response.body?.getReader();
  if (!reader) {
    return;
  }
  const decoder = createLogDecoder(charset);
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    if (!value) {
      continue;
    }
    const text = decoder.decode(value, { stream: true });
    if (text) {
      onChunk(text);
    }
  }
  const tail = decoder.decode();
  if (tail) {
    onChunk(tail);
  }
}

/** 去掉 ANSI 控制序列（纯文本视图用）。 */
// eslint-disable-next-line no-control-regex
const ANSI_PATTERN = /\u001B\[[0-?]*[ -/]*[@-~]/g;

/** 去掉 ANSI 控制序列。 */
export function stripAnsi(text: string): string {
  return text.replaceAll(ANSI_PATTERN, '');
}

/**
 * 按行保留最近 N 行的日志缓冲。
 * 分片行会暂存在 pending 里，等下一段补齐再入行。
 */
export class LogLineBuffer {
  /** 已完成的行（只读视图）。 */
  get content(): readonly string[] {
    return this.lines;
  }
  /** 行上限。 */
  get maxLines(): number {
    return this.limit;
  }
  /** 当前保留的行数。 */
  get size(): number {
    return this.lines.length;
  }

  /** 行上限。 */
  private limit: number;

  /** 已完成的行。 */
  private lines: string[] = [];

  /** 尚未遇到换行的残行。 */
  private pending = '';

  constructor(limit: number = DEFAULT_MAX_LINES) {
    this.limit = Math.max(1, limit);
  }

  /** 追加一段文本，返回本次补齐的行。 */
  append(chunk: string): string[] {
    const merged = this.pending + chunk;
    const parts = merged.split('\n');
    this.pending = parts.pop() ?? '';
    const completed = parts.map((line) => line.replace(/\r$/, ''));
    if (completed.length > 0) {
      this.lines.push(...completed);
      this.trim();
    }
    return completed;
  }

  /** 清空。 */
  clear(): void {
    this.lines = [];
    this.pending = '';
  }

  /** 把残行收尾成一行（流结束时调用）。 */
  flush(): string[] {
    if (!this.pending) {
      return [];
    }
    const last = this.pending;
    this.pending = '';
    this.lines.push(last.replace(/\r$/, ''));
    this.trim();
    return [last];
  }

  /** 调整行上限（超出部分从头部丢弃）。 */
  setLimit(limit: number): void {
    this.limit = Math.max(1, limit);
    this.trim();
  }

  /** 拼成整段文本（下载 / 复制用）。 */
  toText(): string {
    return this.lines.join('\n');
  }

  /** 行数超限 ⇒ 从头部丢弃。 */
  private trim(): void {
    if (this.lines.length > this.limit) {
      this.lines = this.lines.slice(this.lines.length - this.limit);
    }
  }
}
