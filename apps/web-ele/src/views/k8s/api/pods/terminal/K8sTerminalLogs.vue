<script setup lang="ts">
/**
 * 容器组日志（后端菜单 component: /k8s/api/pods/terminal/K8sTerminalLogs）。
 *
 * 路由：/k8s/:clusterId/api/v1/namespaces/:namespace/pods/:name/log
 *   query：container（可选）
 *
 * 链路：浏览器 → GET {httpBase}/k8s-ws/logstream?clusterId=&namespace=&podName=&tailLines=&container=
 *       → 集群 apiserver pods/log?follow=true&container=<name> → chunked 增量返回。
 *   （后端 logstream 是 **HTTP 流**，不是 WebSocket ⇒ 用 fetch + ReadableStream。）
 *
 * 容器选择：container 由后端透传给上游 pods/log（多容器 Pod 不给 container 会
 * 被 apiserver 直接 400）⇒ 下拉框 `@change="reload"` 重连即切到目标容器的日志。
 */

import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';

import { ElMessage } from '#/adapter/element-plus';
import { getCluster } from '#/api/core/cluster';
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
/** 字体大小（原版是下拉，显示当前值）。 */
const fontSize = ref(14);
/** 字符编码（原版下拉：UTF-8 / GBK）。 */
// eslint-disable-next-line unicorn/text-encoding-identifier-case -- 下拉框选项字面量（与 <el-option value> 对齐），不参与解码
const charset = ref('UTF-8');
/** 查找框（点「查 找」展开）。 */
const searchOpen = ref(false);
const searchText = ref('');
/** 日志主题（原版「修改主题」）。 */
const theme = ref<'dark' | 'light'>('dark');
/** 「暂停滚动」= 视图冻结（缓冲继续累积）。 */
const paused = ref(false);

const lines = ref<string[]>([]);
const logBox = ref<HTMLDivElement | null>(null);
const connecting = ref(false);
const connected = ref(false);
const errorMessage = ref('');

const buffer = new LogLineBuffer(DEFAULT_MAX_LINES);
let abortController: AbortController | null = null;
let disposed = false;

/** 集群展示名（原版标题用集群名称，不是 uid）。 */
const clusterName = ref('');

const titleText = computed(
  () =>
    `${clusterName.value || clusterId.value} / ${namespace.value} / ${podName.value} 日志`,
);
const statusText = computed(() => {
  if (connected.value) {
    return '已连接';
  }
  return connecting.value ? '正在连接' : '已断开';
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
/** 修改主题（原版下拉：深色 / 浅色）。 */
function onThemeCommand(cmd: string) {
  theme.value = cmd === 'light' ? 'light' : 'dark';
}

/**
 * 暂停 / 继续滚动（#82）。
 *
 * 暂停时视图冻结，但 LogLineBuffer 继续累积所有新行；恢复时把缓冲内容
 * 一次性补齐到视图（此前只滚动不补行 ⇒ 暂停期间的日志永久丢失）。
 */
function togglePause() {
  paused.value = !paused.value;
  follow.value = !paused.value;
  if (!paused.value) {
    lines.value = [...buffer.content];
    void nextTick(() => scrollToBottom());
  }
}

/** 拉集群名（标题用）。 */
async function loadClusterName() {
  try {
    const c: any = await getCluster(clusterId.value);
    clusterName.value = c?.metadata?.name ?? '';
  } catch {
    clusterName.value = '';
  }
}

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
        charset: charset.value,
        clusterId: clusterId.value,
        container: selectedContainer.value,
        namespace: namespace.value,
        podName: podName.value,
        tailLines: tailLines.value,
      },
      controller.signal,
    );
    // 响应头到达＝已连上集群日志流；connecting 只表示「握手未完成」，
    // 不能等 stream 结束（长流永远不会结束），否则状态永远停在「正在连接」。
    connected.value = true;
    connecting.value = false;
    await readLogStream(
      response,
      (text: string) => {
        const added = buffer.append(stripAnsi(text));
        applyLines(added);
      },
      charset.value,
    );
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
  await Promise.all([loadContainers(), loadClusterName()]);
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
      <span class="kb-toolbar-label">字符编码</span>
      <el-select
        v-model="charset"
        size="small"
        style="width: 100px"
        @change="reload"
      >
        <el-option label="UTF-8" value="UTF-8" />
        <el-option label="GBK" value="GBK" />
      </el-select>
      <span v-if="charset !== 'UTF-8'" class="kb-toolbar-label">
        非 UTF-8 日志由浏览器按所选编码解码
      </span>
      <el-button text size="small" @click="searchOpen = !searchOpen">
        查 找
      </el-button>
      <el-input
        v-if="searchOpen"
        v-model="searchText"
        clearable
        placeholder="查找"
        size="small"
        style="width: 200px"
      />
      <span class="kb-toolbar-label">字体大小</span>
      <el-select v-model="fontSize" size="small" style="width: 90px">
        <el-option
          v-for="s in [12, 14, 16, 18, 20]"
          :key="s"
          :label="String(s)"
          :value="s"
        />
      </el-select>
      <el-tooltip content="重新加载">
        <el-button text size="small" @click="reload">
          <svg class="tb-ico" viewBox="0 0 1024 1024" aria-hidden="true">
            <path
              fill="currentColor"
              d="M512 128a384 384 0 1 0 379 448h-72a312 312 0 1 1-307-376v128l176-160-176-160z"
            />
          </svg>
        </el-button>
      </el-tooltip>
      <el-tooltip content="复制日志">
        <el-button text size="small" @click="copyLogs">
          <svg class="tb-ico" viewBox="0 0 1024 1024" aria-hidden="true">
            <path
              fill="currentColor"
              d="M768 256H320a64 64 0 0 0-64 64v576a64 64 0 0 0 64 64h448a64 64 0 0 0 64-64V320a64 64 0 0 0-64-64m0 640H320V320h448zM704 64H192a64 64 0 0 0-64 64v576h64V128h512z"
            />
          </svg>
        </el-button>
      </el-tooltip>
      <el-tooltip content="下载日志">
        <el-button text size="small" @click="downloadLogs">
          <svg class="tb-ico" viewBox="0 0 1024 1024" aria-hidden="true">
            <path
              fill="currentColor"
              d="M512 640 288 416h160V128h128v288h160zM192 768h640v128H192z"
            />
          </svg>
        </el-button>
      </el-tooltip>
      <el-dropdown trigger="click" @command="onThemeCommand">
        <el-button text size="small">修改主题</el-button>
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item command="dark">深色</el-dropdown-item>
            <el-dropdown-item command="light">浅色</el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>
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

    <div ref="logBox" class="kb-log-box" :class="`is-${theme}`">
      <!-- 逐行渲染（原版日志区是「一行一个 span」），折行/字号跟着工具条走 -->
      <pre
        class="kb-log-content"
        :style="{
          fontSize: `${fontSize}px`,
          whiteSpace: 'pre-wrap',
        }"
      ><template v-for="(line, idx) in lines" :key="idx"><span>{{ line }}</span>
</template></pre>
      <div v-if="lines.length === 0 && !connecting" class="kb-log-empty">
        暂无日志
      </div>
    </div>

    <div class="kb-logs-foot">
      <el-button size="small" @click="clearScreen">清空日志</el-button>
      <el-button size="small" @click="togglePause">
        {{ paused ? '继续滚动' : '暂停滚动' }}
      </el-button>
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

.tb-ico {
  width: 14px;
  height: 14px;
}

.kb-toolbar-label {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.kb-logs-alert {
  margin: 0;
}

.kb-logs-foot {
  display: flex;
  gap: 8px;
  align-items: center;
}

.kb-log-box.is-light {
  background: #fafafa;
}

.kb-log-box.is-light .kb-log-content {
  color: #303133;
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
