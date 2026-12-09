/**
 * exec 终端 WebSocket 客户端（后端 :19095 标准库服务，ISSUE-021）。
 *
 * 后端真相来源：kubuddy/biz/service/execws_server.go
 *
 * 端点：
 *   ws://{host}:19095/k8s-ws/{clusterId}/api/v1/namespaces/{namespace}/pods/{pod}/exec
 *     ?stdin=true&stdout=true&stderr=true&tty=true&command={shell}&charset=UTF-8
 *     [&container=xxx]&access_token={JWT}&kb_protocol_type=text
 *
 * 帧协议（TEXT 帧，首字符为标记）：
 *   浏览器 → 后端
 *     '0' + base64(stdin)                    键盘输入
 *     '0'（空 payload）                      30s 心跳
 *     '4' + base64('{"Width":C,"Height":R}')  终端尺寸（连上后立刻发一次）
 *     '9PING{ts}'                            10s 测速
 *   后端 → 浏览器
 *     '1' + base64(stdout)                   标准输出（后端实现用 '1'；
 *                                           原版文档写 '0'，两种都兼容）
 *     '3' + base64(错误原文)                  错误帧
 *     '9PONG{ts}'                            测速应答
 *     '1' + base64('[ExecError]code=N;reason=...')  失败收尾（触发重连入口）
 *
 * 欢迎语：后端连上集群后下发 '[WelcomeKuboard]' / '[WelcomeKuboard2]' 标记。
 * 鉴权：浏览器 WS 无法自定义头 ⇒ JWT 走 access_token 查询参数。
 */

import { useAccessStore } from '@kubuddy/stores';

/** 后端流式服务端口（标准库 net/http；与 Hertz 主端口分离）。 */
export const STREAM_PORT = 19_095;

/** 环境变量：覆盖流式服务基址（默认按当前页面主机 + 19095 推导）。 */
const STREAM_BASE_ENV_KEY = 'VITE_KB_STREAM_BASE';

/** 后端欢迎语标记（第一条 stdout 帧的载荷）。 */
export const WELCOME_MARKER = '[WelcomeKuboard]';
/** 后端欢迎语标记（第二条 stdout 帧的载荷）。 */
export const WELCOME_MARKER_2 = '[WelcomeKuboard2]';

/** 欢迎横幅文案（前端渲染用）。 */
export const WELCOME_TEXT =
  '\r\n  欢迎使用 KuBuddy。\r\n  您在此终端中的操作将被记录到审计日志。\r\n';

/** 后端错误帧标记。 */
export const EXEC_ERROR_MARKER = '[ExecError]';

/** 帧首字符常量。 */
export const EXEC_FRAME = {
  /** 浏览器 → 后端：心跳空帧。 */
  Heartbeat: '0',
  /** 浏览器 → 后端：测速（'9PING{ts}'）。 */
  Ping: '9',
  /** 浏览器 → 后端：终端尺寸（'4' + base64(JSON)）。 */
  Resize: '4',
  /** 浏览器 → 后端：stdin（'0' + base64）。 */
  Stdin: '0',
  /** 后端 → 浏览器：测速应答（'9PONG{ts}'）。 */
  Pong: '9',
  /** 后端 → 浏览器：标准输出（旧协议用 '0'）。 */
  StdoutLegacy: '0',
  /** 后端 → 浏览器：标准输出（当前后端实现用 '1'）。 */
  Stdout: '1',
  /** 后端 → 浏览器：错误原文。 */
  Stderr: '3',
} as const;

/** exec 连接的入参。 */
export interface ExecStreamParams {
  /** 终端字符集（UTF-8 / GBK / GB18030 / GB2312）。 */
  charset?: string;
  /** 集群 uid（后端按 clusterId.split('.')[0] 做 RBAC 判定）。 */
  clusterId: string;
  /** 目标容器（留空则由 apiserver 选默认容器）。 */
  container?: string;
  /**
   * 显式命令参数（**多值**）。
   *
   * apiserver 的 exec 把 command 当 argv 数组：`['/bin/sh','-c','ls -l']`
   * 才是「用 sh 执行这条命令」；给一个带空格的串会被当成单个可执行文件名。
   * 后端 execws_server.go 逐个透传 `r.URL.Query()["command"]`，支持多值。
   * 给了它就不再用 `shell`。
   */
  commands?: string[];
  /** 命名空间。 */
  namespace: string;
  /** Pod 名。 */
  podName: string;
  /** 交互 shell（bash / sh / …）。 */
  shell?: string;
  /** 是否开 stdin（交互终端 true；一次性命令 false）。 */
  stdin?: boolean;
  /** 访问令牌（JWT）；缺省从 vben 令牌 store 取。 */
  token?: string;
  /** 是否开 tty（交互终端 true；一次性命令 false）。 */
  tty?: boolean;
}

/** 后端帧类型。 */
export type ExecFrameType =
  | 'execError'
  | 'ping'
  | 'pong'
  | 'stderr'
  | 'stdout'
  | 'unknown';

/** 解析后的后端帧。 */
export interface ExecFrame {
  /** 错误码（execError 帧）。 */
  code?: number;
  /** 帧载荷（已 base64 解码）。 */
  payload?: string;
  /** 错误原因（execError 帧）。 */
  reason?: string;
  /** 测速时间戳（ping / pong 帧）。 */
  ts?: number;
  /** 帧类型。 */
  type: ExecFrameType;
}

/** 终端尺寸。 */
export interface ExecTerminalSize {
  cols: number;
  rows: number;
}

/**
 * 取访问令牌（vben 令牌 store）。
 * store 未就绪时返回空串（调用方据此不带 Authorization / access_token）。
 */
export function resolveAccessToken(): string {
  try {
    return useAccessStore().accessToken ?? '';
  } catch {
    return '';
  }
}

/**
 * 流式服务基址（http://host:19095）。
 * 可用 VITE_KB_STREAM_BASE 覆盖（反向代理把流式服务挂在别的端口/路径时用）。
 */
export function streamBaseUrl(): string {
  // import.meta.env 由 Vite 注入；非 Vite 环境下为 undefined ⇒ 容错取环境变量。
  const env = import.meta.env as Record<string, string | undefined> | undefined;
  const override = env?.[STREAM_BASE_ENV_KEY];
  if (override) {
    return override.replace(/\/+$/, '');
  }
  // ★ 容器内 19095 **不对外暴露**：NodePort 范围是 30000-32767，服务把流式端口
  //   映射到 nodePort 30894（主端口 30893 + 1，两套部署清单一致）。
  //   浏览器访问的是 nodePort ⇒ 写死 19095 会直接连不上（连接被拒，不是 404）。
  //   故：页面带端口时按「主端口 + 1」推导流式端口；无端口（同源 80/443）时兜底 19095。
  const pagePort = location.port;
  const n = pagePort ? Number(pagePort) : Number.NaN;
  // 只有 NodePort 形态（端口在 30000-32767）才套用「主端口 + 1」：
  //   - 80/443（同源反代）流式端口由反代负责，不推导；
  //   - 本地 dev（19090 等）后端流式端口仍是容器内 19095，不推导。
  if (Number.isInteger(n) && n >= 30_000 && n <= 32_767) {
    return `${location.protocol}//${location.hostname}:${n + 1}`;
  }
  return `${location.protocol}//${location.hostname}:${STREAM_PORT}`;
}

/** 流式服务 WS 基址（ws://host:19095）。 */
export function streamWsBaseUrl(): string {
  return streamBaseUrl()
    .replace(/^http:/, 'ws:')
    .replace(/^https:/, 'wss:');
}

/** 文本 → base64（UTF-8；btoa 只认 Latin1，中文必须走 TextEncoder）。 */
export function encodeBase64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCodePoint(byte);
  }
  return btoa(binary);
}

/** base64 → UTF-8 文本；非法 base64 抛错（调用方自行兜底）。 */
export function decodeBase64Utf8(text: string): string {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) {
    bytes[index] = binary.codePointAt(index) ?? 0;
  }
  return new TextDecoder('utf-8').decode(bytes);
}

/** shell 名 → apiserver command 参数（bash/sh 走绝对路径，其余原样）。 */
export function shellCommand(shell: string): string {
  switch (shell) {
    case 'bash': {
      return '/bin/bash';
    }
    case 'sh': {
      return '/bin/sh';
    }
    default: {
      return shell;
    }
  }
}

/** 构造 exec WebSocket URL。 */
export function buildExecWsUrl(params: ExecStreamParams): string {
  const {
    // eslint-disable-next-line unicorn/text-encoding-identifier-case -- 后端 charset 参数用 UTF-8
    charset = 'UTF-8',
    clusterId,
    container,
    commands,
    namespace,
    podName,
    shell = 'bash',
    stdin,
    token,
    tty,
  } = params;
  const accessToken = token ?? resolveAccessToken();
  const query = new URLSearchParams({
    charset,
    stderr: 'true',
    stdin: stdin === false ? 'false' : 'true',
    stdout: 'true',
    tty: tty === false ? 'false' : 'true',
  });
  if (commands && commands.length > 0) {
    // 多值 command ⇒ argv 数组（后端逐个透传）。
    for (const one of commands) {
      query.append('command', one);
    }
  } else {
    query.set('command', shellCommand(shell));
  }
  if (container) {
    query.set('container', container);
  }
  if (accessToken) {
    query.set('access_token', accessToken);
  }
  query.set('kb_protocol_type', 'text');
  const path = [
    'k8s-ws',
    encodeURIComponent(clusterId),
    'api',
    'v1',
    'namespaces',
    encodeURIComponent(namespace),
    'pods',
    encodeURIComponent(podName),
    'exec',
  ].join('/');
  return `${streamWsBaseUrl()}/${path}?${query.toString()}`;
}

/** 浏览器 → 后端：stdin 帧。 */
export function encodeStdinFrame(text: string): string {
  return `${EXEC_FRAME.Stdin}${encodeBase64Utf8(text)}`;
}

/** 浏览器 → 后端：心跳空帧（30s 一次）。 */
export function encodeHeartbeatFrame(): string {
  return EXEC_FRAME.Heartbeat;
}

/** 浏览器 → 后端：终端尺寸帧（'4' + base64({"Width":C,"Height":R})）。 */
export function encodeResizeFrame(size: ExecTerminalSize): string {
  const payload = JSON.stringify({
    Height: size.rows,
    Width: size.cols,
  });
  return `${EXEC_FRAME.Resize}${encodeBase64Utf8(payload)}`;
}

/** 浏览器 → 后端：测速帧（'9PING{ts}'）。 */
export function encodePingFrame(timestamp: number): string {
  return `${EXEC_FRAME.Ping}PING${timestamp}`;
}

/** 解析后端错误帧文本（'[ExecError]code=N;reason=...'）。 */
export function parseExecError(text: string): {
  code: number;
  reason: string;
} {
  const codeMatch = /code=(\d+)/.exec(text);
  const reasonMatch = /;reason=([\s\S]*)$/.exec(text);
  return {
    code: codeMatch ? Number.parseInt(codeMatch[1] ?? '0', 10) : 0,
    reason: reasonMatch?.[1] ?? text,
  };
}

/** 是否为后端欢迎语标记。 */
export function isWelcomeMarker(text: string): boolean {
  return text === WELCOME_MARKER || text === WELCOME_MARKER_2;
}

/**
 * 解析后端帧。
 *
 * 后端 → 浏览器 的三种形态：
 *   ① '9PONG{ts}' / '9PING{ts}'  裸文本测速帧
 *   ② '[ExecError]code=N;reason=…' 裸文本错误帧
 *   ③ '<标记>' + base64(载荷)  其余帧
 */
export function parseExecFrame(raw: string): ExecFrame {
  const text = String(raw ?? '');
  if (text.startsWith('9PONG')) {
    return { ts: parseTimestamp(text.slice(5)), type: 'pong' };
  }
  if (text.startsWith('9PING')) {
    return { ts: parseTimestamp(text.slice(5)), type: 'ping' };
  }
  if (text.startsWith(EXEC_ERROR_MARKER)) {
    const { code, reason } = parseExecError(text);
    return { code, payload: text, reason, type: 'execError' };
  }
  const marker = text.charAt(0);
  const payload = safeDecodeBase64(text.slice(1));
  if (marker === EXEC_FRAME.Stderr) {
    return { payload, type: 'stderr' };
  }
  if (marker === EXEC_FRAME.Stdout || marker === EXEC_FRAME.StdoutLegacy) {
    if (payload.startsWith(EXEC_ERROR_MARKER)) {
      const { code, reason } = parseExecError(payload);
      return { code, payload, reason, type: 'execError' };
    }
    return { payload, type: 'stdout' };
  }
  return { payload, type: 'unknown' };
}

/** base64 解码（非法 base64 退化为原文）。 */
function safeDecodeBase64(text: string): string {
  if (!text) {
    return '';
  }
  try {
    return decodeBase64Utf8(text);
  } catch {
    return text;
  }
}

/** 解析测速时间戳（非数字 ⇒ undefined）。 */
function parseTimestamp(text: string): number | undefined {
  const timestamp = Number.parseInt(text, 10);
  return Number.isNaN(timestamp) ? undefined : timestamp;
}
