<script setup lang="ts">
/**
 * 容器组日志（后端菜单 component: /k8s/api/pods/terminal/K8sTerminalLogs）。
 *
 * 路由：/k8s/:clusterId/api/v1/namespaces/:namespace/pods/:name/log
 *   query：container（可选）
 *
 * 链路：浏览器 → GET {httpBase}/k8s-ws/logstream?clusterId=&namespace=&podName=&tailLines=
 *       → 集群 apiserver pods/log?follow=true → chunked 增量返回。
 *   （后端 logstream 是 **HTTP 流**，不是 WebSocket ⇒ 用 fetch + ReadableStream。）
 *
 * ⚠️ 当前后端 logstream handler 只读 clusterId/namespace/podName/tailLines，
 *    container 参数会被忽略（返回 Pod 默认容器的日志）⇒ 容器选择器带提示。
 */

import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';

import { ElMessage } from '#/adapter/element-plus';
import {
  DEFAULT_MAX_LINES,
  DEFAULT_TAIL_LINES,
  LogLineBuffer,
  openLogStream,
  readLogStream,
  stripAnsi,
} from '#/api/core/logstream';
import { requestClient } from '#/api/request';

defineOptions({ name: 'K8sTerminalLogs' });

const route = useRoute();

const clusterId = computed(() => String(route.params.clusterId ?? ''));
const namespace = computed(() => String(route.params.namespace ?? ''));
const podName = computed(() => String(route.params.name ?? ''));
/** 是否整屏页（后端菜单 meta.isFull ⇒ vben noBasicLayout ⇒ 不套主布局）。 */
const isFullPage = computed(() => route.meta.noBasicLayout === true);

/** 容器列表（来自 Pod spec）。 */
const containerOptions = ref<string[]>([]);
/** 选中的容器。 */
const selectedContainer = ref(String(route.query.container ?? ''));
/** 初始行数（tailLines，变化后需点「重新加载」生效）。 */
const tailLines = ref(DEFAULT_TAIL_LINES);
/** 视图保留的行数上限。 */
const maxLines = ref(DEFAULT_MAX_LINES);
/** 跟随（关闭＝视图冻结，缓冲仍继续累积）。 */
const follow = ref(true);
/** 自动滚动到底部。 */
const autoScroll = ref(true);
/** 多行折行。 */
const wrapLines = ref(true);
/** 字体大小。 */
const fontSize = ref(13);

const lines = ref<string[]>([]);
const logBox = ref<HTMLDivElement | null>(null);
const connecting = ref(false);
const connected = ref(false);
const errorMessage = ref('');

const buffer = new LogLineBuffer(DEFAULT_MAX_LINES);
let abortController: AbortController | null = null;
let disposed = false;

const titleText = computed(
  () => `${clusterId.value} / ${namespace.value} / ${podName.value} 日志`,
);
const statusText = computed(() => {
  if (connecting.value) {
    return '正在连接';
  }
  return connected.value ? '已连接' : '已断开';
});
const statusTagType = computed(() => {
  if (connecting.value) {
    return 'warning';
  }
  return connected.value ? 'success' : 'danger';
});
/** 追加到视图（跟随关闭时冻结视图）。 */
function applyLines(added: string[]) {
  if (!follow.value || added.length === 0) {
    return;
  }
  const next = [...lines.value, ...added];
  if (next.length > maxLines.value) {
    next.splice(0, next.length - maxLines.value);
  }
  lines.value = next;
  scrollToBottom();
}

/** 滚动到底部。 */
function scrollToBottom() {
  if (!autoScroll.value) {
    return;
  }
  void nextTick(() => {
    const box = logBox.value;
    if (box) {
      box.scrollTop = box.scrollHeight;
    }
  });
}

/** 拉取 Pod 容器列表（失败不影响日志展示）。 */
async function loadContainers() {
  try {
    const response = await requestClient.get<any>(
      `/k8s-api/${encodeURIComponent(clusterId.value)}/api/v1/namespaces/${encodeURIComponent(namespace.value)}/pods/${encodeURIComponent(podName.value)}`,
      { responseReturn: 'raw' },
    );
    const pod = response?.data ?? response;
    const names = (pod?.spec?.containers ?? [])
      .map((item: any) => String(item?.name ?? ''))
      .filter((name: string) => name.length > 0);
    containerOptions.value = names;
    if (!selectedContainer.value && names.length > 0) {
      selectedContainer.value = names[0] ?? '';
    }
  } catch {
    // 拿不到容器列表时留空，不阻塞日志流
  }
}

/** 停止当前日志流。 */
function stopStream() {
  abortController?.abort();
  abortController = null;
  connected.value = false;
}

/** 启动日志流。 */
async function startStream() {
  stopStream();
  if (disposed) {
    return;
  }
  connecting.value = true;
  errorMessage.value = '';
  buffer.clear();
  lines.value = [];
  const controller = new AbortController();
  abortController = controller;
  try {
    const response = await openLogStream(
      {
        clusterId: clusterId.value,
        container: selectedContainer.value,
        namespace: namespace.value,
        podName: podName.value,
        tailLines: tailLines.value,
      },
      controller.signal,
    );
    connected.value = true;
    await readLogStream(response, (text: string) => {
      const added = buffer.append(stripAnsi(text));
      applyLines(added);
    });
    buffer.flush();
    applyLines([...buffer.content].slice(lines.value.length));
  } catch (error) {
    if (controller.signal.aborted || disposed) {
      return;
    }
    errorMessage.value = (error as Error)?.message ?? '日志流连接失败';
    connected.value = false;
  } finally {
    connecting.value = false;
  }
}

/** 重新加载（应用 tailLines / 容器等新参数）。 */
function reload() {
  void startStream();
}

/** 切换容器 ⇒ 重新拉流。 */
function onContainerChange(value: string) {
  selectedContainer.value = value;
  reload();
}

/** 行数上限变化 ⇒ 裁剪缓冲与视图。 */
function onMaxLinesChange(value: number | undefined) {
  const limit = Math.max(1, value ?? DEFAULT_MAX_LINES);
  maxLines.value = limit;
  buffer.setLimit(limit);
  lines.value = [...buffer.content];
}

/** 自动滚动开关。 */
function onAutoScrollChange(value: boolean) {
  autoScroll.value = value;
}

/** 多行折行开关。 */
function onWrapLinesChange(value: boolean) {
  wrapLines.value = value;
}

/** 字体大小。 */
function onFontSizeChange(value = 13) {
  fontSize.value = value;
}

/** 跟随开关：重新打开时补齐暂停期间的日志。 */
function onFollowChange(value: boolean) {
  follow.value = value;
  if (value) {
    lines.value = [...buffer.content];
    scrollToBottom();
  }
}

/** 清屏（只清视图，缓冲保留以便重新跟随时补回）。 */
function clearScreen() {
  buffer.clear();
  lines.value = [];
}

/** 复制全部日志。 */
async function copyLogs() {
  const text = buffer.toText();
  if (!text) {
    ElMessage.info('暂无日志可复制');
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
    ElMessage.success('已复制到剪贴板');
  } catch {
    ElMessage.warning('复制失败，请手动选择后复制');
  }
}

/** 下载日志。 */
function downloadLogs() {
  const text = buffer.toText();
  if (!text) {
    ElMessage.info('暂无日志可下载');
    return;
  }
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${podName.value}-${selectedContainer.value || 'pod'}.log`;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

onMounted(async () => {
  await loadContainers();
  await startStream();
});

onBeforeUnmount(() => {
  disposed = true;
  stopStream();
});
</script>

<template>
  <div class="kb-logs-page" :class="{ 'kb-full-page': isFullPage }">
    <div class="kb-logs-head">
      <span class="kb-logs-title">{{ titleText }}</span>
      <el-tag :type="statusTagType" size="small">{{ statusText }}</el-tag>
    </div>

    <div class="kb-logs-toolbar">
      <el-tooltip
        content="后端日志流接口暂未按容器过滤，这里返回的是 Pod 默认容器的日志"
        placement="top"
      >
        <el-select
          :model-value="selectedContainer"
          placeholder="全部容器"
          size="small"
          style="width: 160px"
          @change="onContainerChange"
        >
          <el-option
            v-for="name in containerOptions"
            :key="name"
            :label="name"
            :value="name"
          />
        </el-select>
      </el-tooltip>
      <span class="kb-toolbar-label">初始行数</span>
      <el-input-number
        :max="100000"
        :min="1"
        :model-value="tailLines"
        size="small"
        style="width: 120px"
      />
      <span class="kb-toolbar-label">行数上限</span>
      <el-input-number
        :max="100000"
        :min="100"
        :model-value="maxLines"
        size="small"
        style="width: 120px"
        @change="onMaxLinesChange"
      />
      <el-checkbox :model-value="follow" size="small" @change="onFollowChange">
        跟随
      </el-checkbox>
      <el-checkbox
        :model-value="autoScroll"
        size="small"
        @change="onAutoScrollChange"
      >
        自动滚动
      </el-checkbox>
      <el-checkbox
        :model-value="wrapLines"
        size="small"
        @change="onWrapLinesChange"
      >
        多行折行
      </el-checkbox>
      <el-button size="small" @click="reload">重新加载</el-button>
      <el-button size="small" @click="clearScreen">清屏</el-button>
      <el-button size="small" @click="copyLogs">复制</el-button>
      <el-button size="small" @click="downloadLogs">下载</el-button>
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
      class="kb-logs-alert"
      :closable="false"
      :title="errorMessage"
      type="error"
    >
      <el-button size="small" type="danger" @click="reload">重新加载</el-button>
    </el-alert>

    <div ref="logBox" class="kb-log-box">
      <pre
        class="kb-log-content"
        :style="{
          fontSize: `${fontSize}px`,
          whiteSpace: wrapLines ? 'pre-wrap' : 'pre',
        }"
        >{{ lines.join('\n') }}</pre
      >
      <div v-if="lines.length === 0 && !connecting" class="kb-log-empty">
        暂无日志
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
.kb-logs-page {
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

.kb-logs-head {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.kb-logs-title {
  font-size: 15px;
  font-weight: 600;
}

.kb-logs-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.kb-toolbar-label {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.kb-logs-alert {
  margin: 0;
}

.kb-log-box {
  position: relative;
  box-sizing: border-box;
  flex: 1 1 auto;
  height: calc(100vh - 230px);
  min-height: 320px;
  padding: 10px;
  overflow: auto;
  background: #1e1e1e;
  border-radius: 6px;
}

.kb-log-content {
  margin: 0;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  line-height: 1.5;
  color: #d4d4d4;
  overflow-wrap: anywhere;
}

.kb-log-empty {
  position: absolute;
  top: 10px;
  left: 10px;
  font-size: 13px;
  color: #8a8a8a;
}
</style>
