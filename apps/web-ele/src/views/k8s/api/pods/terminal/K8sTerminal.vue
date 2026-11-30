<script setup lang="ts">
/**
 * 容器组终端（后端菜单 component: /k8s/api/pods/terminal/K8sTerminal）。
 *
 * 路由：/k8s/:clusterId/api/v1/namespaces/:namespace/pods/:name/exec
 *   query：container（可选）/ shell（可选，默认 bash）/ charset（可选，默认 UTF-8）
 *
 * 链路：浏览器 → ws://{host}:19095/k8s-ws/... （execstream.ts 封装帧协议）
 *       → apiserver v4.channel.k8s.io → Pod 内 shell 会话。
 *
 * ⚠️ 帧协议以 kubuddy/biz/service/execws_server.go 的实现为准：
 *    后端 → 浏览器 的标准输出帧标记是 '1'（不是 '0'）。
 */

import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
} from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { Terminal } from 'xterm';
import { FitAddon } from 'xterm-addon-fit';

import { ElMessage } from '#/adapter/element-plus';
import {
  buildExecWsUrl,
  encodeHeartbeatFrame,
  encodePingFrame,
  encodeResizeFrame,
  encodeStdinFrame,
  isWelcomeMarker,
  parseExecFrame,
  WELCOME_TEXT,
} from '#/api/core/execstream';

import 'xterm/css/xterm.css';

defineOptions({ name: 'K8sTerminal' });

/** 重连退避（秒），最多 5 次。 */
const RECONNECT_DELAYS = [5, 15, 45, 45, 45];
/** 自动重连次数上限。 */
const RECONNECT_MAX = 5;
/** 心跳间隔（毫秒）。 */
const HEARTBEAT_INTERVAL = 30_000;
/** 测速间隔（毫秒）。 */
const PING_INTERVAL = 10_000;

const route = useRoute();
const router = useRouter();

const clusterId = computed(() => String(route.params.clusterId ?? ''));
const namespace = computed(() => String(route.params.namespace ?? ''));
const podName = computed(() => String(route.params.name ?? ''));
const container = computed(() => String(route.query.container ?? ''));
/** 是否整屏页（后端菜单 meta.isFull ⇒ vben noBasicLayout ⇒ 不套主布局）。 */
const isFullPage = computed(() => route.meta.noBasicLayout === true);
const shell = ref(String(route.query.shell ?? 'bash'));
const charset = ref(
  // eslint-disable-next-line unicorn/text-encoding-identifier-case -- 后端 charset 参数用 UTF-8
  String(route.query.charset ?? route.query.kb_charset ?? 'UTF-8'),
);
const fontSize = ref(14);

/** 连接状态。 */
type SocketState = 'closed' | 'connecting' | 'open';
const socketState = ref<SocketState>('closed');
const errorMessage = ref('');
const reconnectMessage = ref('');
const rttMs = ref<null | number>(null);
const historyOpen = ref(false);
const historyList = ref<string[]>([]);

const termHost = ref<HTMLDivElement | null>(null);
const term = shallowRef<null | Terminal>(null);
const fitAddon = shallowRef<FitAddon | null>(null);

/** WebSocket 事件监听器（closeSocket 时统一解绑）。 */
interface WsHandlers {
  close: (event: CloseEvent) => void;
  error: () => void;
  message: (event: MessageEvent) => void;
  open: () => void;
}

let ws: null | WebSocket = null;
let wsHandlers: null | WsHandlers = null;
let heartbeatTimer: null | number = null;
let pingTimer: null | number = null;
let reconnectTimer: null | number = null;
let reconnectAttempt = 0;
let pendingPingTs: null | number = null;
let inputLine = '';
let disposed = false;
let resizeObserver: null | ResizeObserver = null;
let lastFitWidth = 0;
let lastFitHeight = 0;

const titleText = computed(
  () => `${clusterId.value} / ${namespace.value} / ${podName.value} : 控制台`,
);
const statusText = computed(() => {
  switch (socketState.value) {
    case 'connecting': {
      return '连接中';
    }
    case 'open': {
      return '已连接';
    }
    default: {
      return '已断开';
    }
  }
});
const statusTagType = computed(() => {
  switch (socketState.value) {
    case 'connecting': {
      return 'warning';
    }
    case 'open': {
      return 'success';
    }
    default: {
      return 'danger';
    }
  }
});
const historyKey = computed(
  () =>
    `kuboard:exec-history:${clusterId.value}:${namespace.value}:${podName.value}:${container.value}`,
);

/** 初始化 xterm 终端。 */
function initTerminal() {
  const host = termHost.value;
  if (!host) {
    return;
  }
  // 重连时先销毁旧实例（否则每次重连都残留一个 Terminal + FitAddon）。
  term.value?.dispose();
  term.value = null;
  fitAddon.value = null;
  host.innerHTML = '';
  const instance = new Terminal({
    cursorBlink: true,
    cursorStyle: 'block',
    fontFamily:
      'Consolas, Menlo, "Bitstream Vera Sans Mono", Monaco, "微软雅黑", monospace',
    fontSize: fontSize.value,
    lineHeight: 1.2,
    scrollback: 5000,
    theme: {
      background: '#1e1e1e',
      foreground: '#d4d4d4',
    },
  });
  const fit = new FitAddon();
  instance.loadAddon(fit);
  instance.open(host);
  instance.onData((data: string) => {
    handleInput(data);
  });
  instance.onResize(() => {
    sendResize();
  });
  term.value = instance;
  fitAddon.value = fit;
  fitTerminal();
}

/** 依据容器尺寸自适应（尺寸变化 ⇒ fit + 上报给后端）。 */
function fitTerminal() {
  const host = termHost.value;
  const fit = fitAddon.value;
  if (!host || !fit) {
    return;
  }
  const width = host.clientWidth;
  const height = host.clientHeight;
  if (width === lastFitWidth && height === lastFitHeight) {
    return;
  }
  lastFitWidth = width;
  lastFitHeight = height;
  try {
    fit.fit();
  } catch {
    // 容器还没布局好（0 宽高）时忽略
  }
  sendResize();
}

/** 建立 WebSocket 连接。 */
function connect() {
  if (disposed) {
    return;
  }
  closeSocket();
  initTerminal();
  inputLine = '';
  socketState.value = 'connecting';
  errorMessage.value = '';
  reconnectMessage.value = '';
  const url = buildExecWsUrl({
    charset: charset.value,
    clusterId: clusterId.value,
    container: container.value,
    namespace: namespace.value,
    podName: podName.value,
    shell: shell.value,
  });
  let socket: WebSocket;
  try {
    socket = new WebSocket(url);
  } catch (error) {
    socketState.value = 'closed';
    errorMessage.value = (error as Error)?.message ?? '无法建立 WebSocket 连接';
    scheduleReconnect();
    return;
  }
  ws = socket;
  const onOpen = () => {
    socketState.value = 'open';
    reconnectAttempt = 0;
    sendResize();
    term.value?.focus();
  };
  const onMessage = (event: MessageEvent) => {
    handleMessage(String(event.data));
  };
  const onError = () => {
    // close 事件随后触发，统一在那里处理
  };
  const onClose = (event: CloseEvent) => {
    if (ws === socket) {
      ws = null;
    }
    socketState.value = 'closed';
    stopHeartbeat();
    if (disposed) {
      return;
    }
    if (event.code === 1000) {
      // 正常结束（shell 退出 / 后端收尾）⇒ 不自动重连
      if (!errorMessage.value) {
        errorMessage.value = '会话已结束';
      }
      return;
    }
    if (!errorMessage.value) {
      errorMessage.value = `连接已断开（code=${event.code}）`;
    }
    scheduleReconnect();
  };
  socket.addEventListener('open', onOpen);
  socket.addEventListener('message', onMessage);
  socket.addEventListener('error', onError);
  socket.addEventListener('close', onClose);
  wsHandlers = {
    close: onClose,
    error: onError,
    message: onMessage,
    open: onOpen,
  };
  startHeartbeat();
}

/** 处理后端帧。 */
function handleMessage(raw: string) {
  const frame = parseExecFrame(raw);
  switch (frame.type) {
    case 'execError': {
      errorMessage.value = frame.reason
        ? `执行失败（code=${frame.code ?? 0}）：${frame.reason}`
        : '执行失败';
      socketState.value = 'closed';
      return;
    }
    case 'pong': {
      if (pendingPingTs !== null && frame.ts !== undefined) {
        rttMs.value = Date.now() - frame.ts;
      }
      pendingPingTs = null;
      return;
    }
    case 'stderr': {
      term.value?.write(`\r\n${frame.payload ?? ''}\r\n`);
      return;
    }
    case 'stdout': {
      const payload = frame.payload ?? '';
      if (isWelcomeMarker(payload)) {
        term.value?.write(WELCOME_TEXT);
        return;
      }
      term.value?.write(payload);
      return;
    }
    default: {
      break;
    }
  }
}

/** 键盘输入 ⇒ stdin 帧（同时记录命令历史）。 */
function handleInput(data: string) {
  if (data === '\r' || data === '\n') {
    const line = inputLine.trim();
    if (line) {
      recordHistory(line);
    }
    inputLine = '';
  } else if (data === '\u007F' || data === '\b') {
    inputLine = inputLine.slice(0, -1);
  } else if (!data.startsWith('\u001B')) {
    inputLine += data;
  }
  sendInput(data);
}

function sendInput(data: string) {
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    return;
  }
  ws.send(encodeStdinFrame(data));
}

/** 上报终端尺寸。 */
function sendResize() {
  const instance = term.value;
  if (!instance || !ws || ws.readyState !== WebSocket.OPEN) {
    return;
  }
  ws.send(encodeResizeFrame({ cols: instance.cols, rows: instance.rows }));
}

/** 心跳 + 测速定时器。 */
function startHeartbeat() {
  stopHeartbeat();
  heartbeatTimer = window.setInterval(() => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(encodeHeartbeatFrame());
    } else {
      stopHeartbeat();
    }
  }, HEARTBEAT_INTERVAL);
  pingTimer = window.setInterval(() => {
    sendPing();
  }, PING_INTERVAL);
}

function stopHeartbeat() {
  if (heartbeatTimer !== null) {
    window.clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  if (pingTimer !== null) {
    window.clearInterval(pingTimer);
    pingTimer = null;
  }
}

/** 发起一次测速。 */
function sendPing() {
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    return;
  }
  const timestamp = Date.now();
  pendingPingTs = timestamp;
  ws.send(encodePingFrame(timestamp));
}

/** 关闭当前连接（解绑事件监听，避免触发 onclose 里的重连逻辑）。 */
function closeSocket() {
  const socket = ws;
  const handlers = wsHandlers;
  ws = null;
  wsHandlers = null;
  if (!socket) {
    return;
  }
  if (handlers) {
    socket.removeEventListener('open', handlers.open);
    socket.removeEventListener('message', handlers.message);
    socket.removeEventListener('error', handlers.error);
    socket.removeEventListener('close', handlers.close);
  }
  try {
    socket.close(1000, 'switch');
  } catch {
    // noop
  }
}

/** 断线后按退避策略重连。 */
function scheduleReconnect() {
  if (disposed) {
    return;
  }
  if (reconnectAttempt >= RECONNECT_MAX) {
    reconnectMessage.value = '自动重连已用尽，请手动重连';
    return;
  }
  const delay =
    RECONNECT_DELAYS[Math.min(reconnectAttempt, RECONNECT_DELAYS.length - 1)] ??
    5;
  reconnectAttempt += 1;
  reconnectMessage.value = `正在重连（${reconnectAttempt}/${RECONNECT_MAX}），${delay}s 后重试`;
  reconnectTimer = window.setTimeout(() => {
    reconnectTimer = null;
    connect();
  }, delay * 1000);
}

/** 手动重连。 */
function reconnectNow() {
  if (reconnectTimer !== null) {
    window.clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  reconnectAttempt = 0;
  reconnectMessage.value = '';
  errorMessage.value = '';
  connect();
}

/** 清屏。 */
function clearScreen() {
  term.value?.clear();
}

/** 复制选中内容。 */
async function copySelection() {
  const selection = term.value?.getSelection() ?? '';
  if (!selection) {
    ElMessage.info('请先选中终端内容');
    return;
  }
  try {
    await navigator.clipboard.writeText(selection);
    ElMessage.success('已复制到剪贴板');
  } catch {
    ElMessage.warning('复制失败，请手动选择后复制');
  }
}

/** 切换 shell（改 query + 重连）。 */
async function onShellChange(next: string) {
  if (next === shell.value) {
    return;
  }
  shell.value = next;
  await router.replace({ query: { ...route.query, shell: next } });
  reconnectNow();
}

/** 调整字体大小。 */
function onFontSizeChange(value = 14) {
  const size = value;
  fontSize.value = size;
  const instance = term.value;
  if (instance) {
    instance.options.fontSize = size;
  }
  lastFitWidth = 0;
  lastFitHeight = 0;
  fitTerminal();
}

/** 命令历史（sessionStorage 持久）。 */
function loadHistory() {
  try {
    const raw = sessionStorage.getItem(historyKey.value);
    const parsed = raw ? JSON.parse(raw) : [];
    historyList.value = Array.isArray(parsed) ? (parsed as string[]) : [];
  } catch {
    historyList.value = [];
  }
}

function recordHistory(command: string) {
  const list = historyList.value.filter((item) => item !== command);
  list.unshift(command);
  historyList.value = list.slice(0, 200);
  try {
    sessionStorage.setItem(historyKey.value, JSON.stringify(historyList.value));
  } catch {
    // 隐私模式下 sessionStorage 可能不可写 ⇒ 忽略
  }
}

function clearHistory() {
  historyList.value = [];
  try {
    sessionStorage.removeItem(historyKey.value);
  } catch {
    // noop
  }
}

/** 把历史命令贴到终端。 */
function pasteHistory(command: string) {
  term.value?.paste(command);
  term.value?.focus();
}

onMounted(async () => {
  loadHistory();
  await nextTick();
  connect();
  if (termHost.value && typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => {
      fitTerminal();
    });
    resizeObserver.observe(termHost.value);
  }
});

onBeforeUnmount(() => {
  disposed = true;
  stopHeartbeat();
  if (reconnectTimer !== null) {
    window.clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  resizeObserver?.disconnect();
  resizeObserver = null;
  closeSocket();
  term.value?.dispose();
  term.value = null;
  fitAddon.value = null;
});
</script>

<template>
  <div class="kb-terminal-page" :class="{ 'kb-full-page': isFullPage }">
    <div class="kb-terminal-head">
      <span class="kb-terminal-title">{{ titleText }}</span>
      <el-tag :type="statusTagType" size="small">{{ statusText }}</el-tag>
      <el-tag v-if="container" size="small" type="info">
        容器 {{ container }}
      </el-tag>
      <el-tag v-if="rttMs !== null" size="small" type="info">
        {{ rttMs }} ms
      </el-tag>
    </div>

    <div class="kb-terminal-toolbar">
      <el-button size="small" @click="clearScreen">清屏</el-button>
      <el-select
        :model-value="shell"
        size="small"
        style="width: 110px"
        @change="onShellChange"
      >
        <el-option label="bash" value="bash" />
        <el-option label="sh" value="sh" />
      </el-select>
      <el-button size="small" @click="copySelection">复制</el-button>
      <el-button size="small" @click="historyOpen = !historyOpen">
        命令历史
      </el-button>
      <el-button size="small" @click="clearHistory">清空历史</el-button>
      <el-button size="small" @click="reconnectNow">重连</el-button>
      <el-button size="small" @click="sendPing">测速</el-button>
      <span class="kb-toolbar-label">字体大小</span>
      <el-input-number
        :max="24"
        :min="10"
        :model-value="fontSize"
        size="small"
        style="width: 110px"
        @change="onFontSizeChange"
      />
    </div>

    <el-alert
      v-if="errorMessage"
      class="kb-terminal-alert"
      :closable="false"
      :title="errorMessage"
      type="error"
    >
      <el-button size="small" type="danger" @click="reconnectNow">
        重新连接
      </el-button>
    </el-alert>
    <el-alert
      v-if="reconnectMessage"
      class="kb-terminal-alert"
      :closable="false"
      :title="reconnectMessage"
      type="warning"
    />

    <div ref="termHost" class="kb-terminal-area"></div>

    <aside v-if="historyOpen" class="kb-history-panel">
      <div class="kb-history-head">命令历史</div>
      <div v-if="historyList.length === 0" class="kb-history-empty">
        暂无历史记录
      </div>
      <div v-else class="kb-history-items">
        <div
          v-for="(item, index) in historyList"
          :key="`${index}-${item}`"
          class="kb-history-item"
          @click="pasteHistory(item)"
        >
          {{ item }}
        </div>
      </div>
      <div class="kb-history-desc">
        在本终端每次回车执行的命令会自动记录到这里
      </div>
    </aside>
  </div>
</template>

<style scoped lang="scss">
.kb-terminal-page {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 8px;
  height: 100%;
  padding: 12px;
}

/* 整屏页（不套主布局）⇒ 占满视口高度。 */
.kb-full-page {
  height: 100vh;
}

.kb-terminal-head {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.kb-terminal-title {
  font-size: 15px;
  font-weight: 600;
}

.kb-terminal-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.kb-toolbar-label {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.kb-terminal-alert {
  margin: 0;
}

.kb-terminal-area {
  box-sizing: border-box;
  flex: 1 1 auto;
  height: calc(100vh - 230px);
  min-height: 320px;
  padding: 8px;
  overflow: hidden;
  background: #1e1e1e;
  border-radius: 6px;
}

.kb-terminal-area :deep(.xterm) {
  height: 100%;
}

.kb-terminal-area :deep(.xterm-viewport) {
  background-color: transparent !important;
}

.kb-history-panel {
  max-height: 220px;
  padding: 10px 12px;
  overflow: auto;
  border: 1px solid var(--el-border-color-light);
  border-radius: 6px;
}

.kb-history-head {
  margin-bottom: 6px;
  font-weight: 600;
}

.kb-history-empty {
  margin-bottom: 6px;
  color: var(--el-text-color-secondary);
}

.kb-history-item {
  padding: 2px 4px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 13px;
  cursor: pointer;

  &:hover {
    background: var(--el-fill-color-light);
  }
}

.kb-history-desc {
  margin-top: 6px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
