<script setup lang="ts">
/**
 * 「批量执行」弹窗（原版 BatchExecDialog 的等价实现）。
 *
 * 原版真相源：kuboard v4.3.7.1 的 `BatchExecDialog-PeIlJybU.js`
 * ＋ `resolvePods-4UQrjM5T.js`（目标解析，本仓 `batchExec.ts` 逐字移植）。
 *
 * 原版口径：
 *   · 目标 = 同一 controller 下的容器组（Running + Ready 的应用容器）；
 *   · 命令默认走 `/bin/sh -c`（可取消勾选 ⇒ 直接执行，命令不能含空格）；
 *   · 并发数、超时、单容器输出上限可调；
 *   · 结果按容器组分页签展示，另有「成功/失败/超时」汇总。
 *
 * 本仓与原版的差异（已知、如实记录）：
 *   · 原版每个容器组一条 WebSocket + 审计记录，本仓同构（后端 execws_server.go
 *     落审计），但**没有**原版的输出上限与结果导出；
 *   · 后端把 apiserver 的 channel 1/2 都转成 '1' 帧（execws_server.go 的
 *     `case k8sChanStdout, k8sChanStderr`），所以本仓拿不到独立的 stderr 通道；
 *     channel 3（Status / 错误）仍是独立的 '3' 帧，用于判定成败。
 *
 * 成败判定（原版 xt() 的 onclose 逐字移植）：
 *   · channel 3 的 Status 里写 `"status":"Success"` ⇒ 成功（正常收尾都发它）；
 *   · channel 3 有内容但不是 Success ⇒ 失败，原因是其中的 message / 原文；
 *   · `[ExecError]` 帧：code=1006 ⇒ 忽略（会话正常结束）；401/403 ⇒ 无权限；
 *     其它 code ⇒ 记为失败原因，且**不写入输出**；
 *   · 以上都没有时按成功收尾（命令自身的非零退出不体现在 exec 协议里，
 *     原版同样不判它失败）。
 */
import { computed, ref, watch } from 'vue';

import { ElMessage } from '#/adapter/element-plus';
import {
  buildExecWsUrl,
  isWelcomeMarker,
  parseExecFrame,
} from '#/api/core/execstream';

import { splitBatchTargets } from '../batchExec';

const props = defineProps<{
  /** 集群 id。 */
  clusterId: string;
  /** 目标容器名。 */
  containerName: string;
  /** 弹窗可见性。 */
  modelValue: boolean;
  /** 命名空间。 */
  namespace: string;
  /** 同工作负载的容器组（原始 apiserver 响应）。 */
  pods: any[];
  /** 工作负载名（展示用）。 */
  workloadName: string;
}>();

const emit = defineEmits<{
  'update:modelValue': [boolean];
}>();

/**
 * 后端会话尾帧标记（原版 pt = '[ExecBackendSocketListener]'）。
 *
 * 后端每次会话结束都会下发该横幅（execws_server.go 的 execFailAligned /
 * 正常收尾），它不是命令输出 ⇒ 截断掉（原版 ht() 逐字）。
 */
const SESSION_TAIL_MARKER = '[ExecBackendSocketListener]';

/** 截掉会话尾帧（原版 ht()）。 */
function trimSessionTail(text: string): string {
  const index = text.indexOf(SESSION_TAIL_MARKER);
  if (index === -1) return text;
  return text.slice(0, index).replaceAll(/[\r\n]+$/g, '');
}

/**
 * 从 channel 3 的内容里取可读的失败原因。
 *
 * apiserver 的 Status JSON 取 message / reason；后端 `execFailAligned` 下发的是
 * 纯文本（如「连接[...]失败...」）⇒ 原样返回。
 */
function statusMessageOf(text: string): string {
  const trimmed = (text ?? '').trim();
  try {
    const parsed = JSON.parse(trimmed);
    const message = String(parsed?.message ?? parsed?.reason ?? '');
    if (message) return message;
  } catch {
    // 不是 JSON ⇒ 走纯文本。
  }
  return trimmed || '执行失败';
}

type RunStatus = 'failed' | 'pending' | 'running' | 'success' | 'timeout';

interface RunResult {
  /** 累积的标准输出。 */
  output: string;
  /** 容器组名。 */
  podName: string;
  /** 失败/超时原因。 */
  reason: string;
  /** channel 3 的内容（apiserver 的 Status / 后端失败原文），不混进输出。 */
  statusText: string;
  /** 执行状态。 */
  status: RunStatus;
}

/** 命令原文。 */
const command = ref('');
/** 是否走 /bin/sh -c（原版默认开）。 */
const useShell = ref(true);
/** 并发数（原版默认 3）。 */
const concurrency = ref(3);
/** 超时秒数（原版默认 30s）。 */
const timeoutSeconds = ref(30);
/** 每个容器组的执行结果。 */
const results = ref<RunResult[]>([]);
/** 是否正在执行。 */
const running = ref(false);

const skipped = computed(
  () => splitBatchTargets(props.pods, props.containerName).skipped,
);

const targets = computed(
  () => splitBatchTargets(props.pods, props.containerName).targets,
);

/** 已完成数。 */
const doneCount = computed(
  () =>
    results.value.filter(
      (one) => one.status !== 'pending' && one.status !== 'running',
    ).length,
);

/** 汇总计数。 */
const summary = computed(() => {
  const count = (status: RunStatus) =>
    results.value.filter((one: RunResult) => one.status === status).length;
  return {
    failed: count('failed'),
    success: count('success'),
    timeout: count('timeout'),
  };
});

/** 打开弹窗时复位。 */
watch(
  () => props.modelValue,
  (next) => {
    if (!next) return;
    command.value = '';
    results.value = [];
    running.value = false;
  },
);

function close() {
  emit('update:modelValue', false);
}

/** 执行单个容器组。 */
function runOne(target: {
  containerName: string;
  name: string;
}): Promise<void> {
  const result = results.value.find((one) => one.podName === target.name);
  if (!result) return Promise.resolve();
  result.status = 'running';
  const raw = command.value.trim();
  const commands = useShell.value ? ['/bin/sh', '-c', raw] : [raw];
  let url = '';
  try {
    url = buildExecWsUrl({
      // eslint-disable-next-line unicorn/text-encoding-identifier-case -- 后端 charset 参数用 UTF-8
      charset: 'UTF-8',
      clusterId: props.clusterId,
      commands,
      container: target.containerName,
      namespace: props.namespace,
      podName: target.name,
      stdin: false,
      tty: false,
    });
  } catch (error_: any) {
    result.status = 'failed';
    result.reason = error_?.message ?? '构建连接地址失败';
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let socket: undefined | WebSocket;
    const finish = (status: RunStatus, reason = '') => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      try {
        socket?.close();
      } catch {
        // 关闭失败不影响结果。
      }
      result.status = status;
      result.reason = reason;
      resolve();
    };
    timer = setTimeout(
      () => {
        finish('timeout', `超时 ${timeoutSeconds.value}s`);
      },
      Math.max(1, timeoutSeconds.value) * 1000,
    );
    try {
      socket = new WebSocket(url);
    } catch (error_: any) {
      finish('failed', error_?.message ?? '无法建立连接');
      return;
    }
    /** [ExecError] 帧里的失败原因（原版 w）。 */
    let errorReason = '';
    socket.addEventListener('message', (event: MessageEvent) => {
      const frame = parseExecFrame(
        typeof event.data === 'string' ? event.data : '',
      );
      // channel 1（'1' 帧）⇒ 标准输出。
      // 注：`'1'+b64('[ExecError]…')` 已被 parseExecFrame 归成 execError，
      // 不会落到这里，无需再判断前缀。
      if (frame.type === 'stdout') {
        const text = trimSessionTail(frame.payload ?? '');
        // 后端的欢迎语与空帧不计入输出。
        if (!text || isWelcomeMarker(text)) return;
        result.output += text;
        return;
      }
      // channel 3（'3' 帧 = apiserver 的 Status / 后端失败原文）：
      // 原版把它单独累积（$），**不进 stdout**，否则 Status JSON 会漏进结果面板。
      if (frame.type === 'stderr') {
        const text = trimSessionTail(frame.payload ?? '');
        if (!text) return;
        result.statusText += text;
        return;
      }
      if (frame.type === 'execError') {
        const code = frame.code ?? 0;
        if (code === 1006) return;
        errorReason = frame.reason || `exec error ${code}`;
      }
    });
    socket.addEventListener('error', () => {
      finish('failed', '连接失败');
    });
    socket.addEventListener('close', (event: CloseEvent) => {
      // 原版 xt() 的 onclose 判定顺序（逐字移植）：
      //   ① channel 3 的 Status 含 "status":"Success" ⇒ 成功；
      //   ② channel 3 有内容但不是 Success ⇒ 失败；
      //   ③ 有 [ExecError] 原因且无任何输出 ⇒ 失败（有输出视为已跑完）；
      //   ④ 其余按成功收尾。
      const status = trimSessionTail(result.statusText).trim();
      if (status) {
        // 正常收尾的 Status 一定是 `"status":"Success"`；其余（Failure、
        // 后端失败原文）一律判失败 —— 比原版「靠关键词猜」更严，且不会误判成功。
        if (/"status"\s*:\s*"[Ss]uccess"/.test(status)) {
          finish('success');
          return;
        }
        finish('failed', statusMessageOf(status));
        return;
      }
      if (errorReason && !result.output) {
        finish('failed', errorReason);
        return;
      }
      if (event?.code === 1000 || result.output) {
        finish('success');
        return;
      }
      finish('failed', `连接断开（${event?.code ?? '未知'}）`);
    });
  });
}

/** 并发跑完全部目标。 */
async function runAll() {
  const raw = command.value.trim();
  if (!raw) {
    ElMessage.warning('请输入命令');
    return;
  }
  if (targets.value.length === 0) {
    ElMessage.warning('没有可执行的容器组');
    return;
  }
  running.value = true;
  results.value = targets.value.map((one) => ({
    output: '',
    podName: one.name,
    reason: '',
    status: 'pending',
    statusText: '',
  }));
  const list = [...targets.value];
  let cursor = 0;
  const limit = Math.max(
    1,
    Math.min(Number(concurrency.value) || 1, list.length),
  );
  const runners = Array.from({ length: limit }, async () => {
    while (cursor < list.length) {
      const target = list[cursor];
      cursor += 1;
      if (!target) return;
      await runOne(target);
    }
  });
  await Promise.all(runners);
  running.value = false;
}

/** 状态 → 中文。 */
function statusLabel(status: RunStatus): string {
  switch (status) {
    case 'failed': {
      return '失败';
    }
    case 'running': {
      return '执行中';
    }
    case 'success': {
      return '成功';
    }
    case 'timeout': {
      return '超时';
    }
    default: {
      return '等待中';
    }
  }
}

/** 状态 → 色调。 */
function statusType(status: RunStatus): string {
  switch (status) {
    case 'failed': {
      return 'danger';
    }
    case 'success': {
      return 'success';
    }
    case 'timeout': {
      return 'warning';
    }
    default: {
      return 'info';
    }
  }
}
</script>

<template>
  <el-dialog
    :model-value="modelValue"
    title="批量执行"
    top="6vh"
    width="760px"
    :close-on-click-modal="false"
    @update:model-value="(value: boolean) => emit('update:modelValue', value)"
  >
    <div class="batch-exec">
      <div class="batch-exec__scope">
        工作负载 <b>{{ workloadName || '-' }}</b> · 容器
        <b>{{ containerName || '-' }}</b>
      </div>

      <el-form label-position="top" size="small">
        <el-form-item label="命令">
          <el-input
            v-model="command"
            type="textarea"
            :rows="2"
            placeholder="例如：ls -l /var/log"
          />
        </el-form-item>
        <el-form-item label="执行方式">
          <el-checkbox v-model="useShell">
            通过 /bin/sh -c 执行（取消勾选则直接执行，命令不能含空格）
          </el-checkbox>
        </el-form-item>
        <el-form-item label="并发数">
          <el-input-number v-model="concurrency" :min="1" :max="20" />
          <span class="batch-exec__sep">超时（秒）</span>
          <el-input-number v-model="timeoutSeconds" :min="1" :max="600" />
        </el-form-item>
      </el-form>

      <div class="batch-exec__targets">
        <el-tag size="small" type="success">
          {{ targets.length }} 个可执行
        </el-tag>
        <el-tag v-if="skipped.length > 0" size="small" type="info">
          {{ skipped.length }} 个跳过
        </el-tag>
        <span v-if="skipped.length > 0" class="batch-exec__hint">
          跳过的容器组不在运行或未就绪。
        </span>
      </div>

      <div v-if="results.length > 0" class="batch-exec__progress">
        <el-tag
          v-for="one in results"
          :key="one.podName"
          size="small"
          :type="statusType(one.status)"
        >
          {{ one.podName }} · {{ statusLabel(one.status) }}
        </el-tag>
        <span class="batch-exec__hint">
          成功 {{ summary.success }} · 失败 {{ summary.failed }} · 超时
          {{ summary.timeout }} · 已完成 {{ doneCount }} / {{ results.length }}
        </span>
      </div>

      <el-tabs v-if="results.length > 0" class="batch-exec__results">
        <el-tab-pane
          v-for="one in results"
          :key="one.podName"
          :label="one.podName"
          :name="one.podName"
        >
          <div v-if="one.reason" class="batch-exec__reason">
            {{ one.reason }}
          </div>
          <pre class="batch-exec__output text-mono">{{
            one.output || '（无输出）'
          }}</pre>
        </el-tab-pane>
      </el-tabs>
    </div>

    <template #footer>
      <el-button @click="close">关闭</el-button>
      <el-button
        type="primary"
        :loading="running"
        :disabled="targets.length === 0"
        @click="runAll"
      >
        {{ results.length > 0 ? '重新运行' : '运行' }}
      </el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.batch-exec__scope {
  margin-bottom: 12px;
  color: var(--el-text-color-secondary);
}

.batch-exec__sep {
  margin: 0 8px 0 16px;
  color: var(--el-text-color-secondary);
}

.batch-exec__targets,
.batch-exec__progress {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  margin-bottom: 12px;
}

.batch-exec__hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.batch-exec__reason {
  margin-bottom: 8px;
  font-size: 12px;
  color: var(--el-color-danger);
}

.batch-exec__output {
  max-height: 320px;
  padding: 8px;
  margin: 0;
  overflow: auto;
  font-size: 12px;
  word-break: break-all;
  white-space: pre-wrap;
  background: var(--el-fill-color-blank);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 4px;
}
</style>
