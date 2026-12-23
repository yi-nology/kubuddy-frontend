<script setup lang="ts">
/**
 * 「反向代理」探测面板（逐字移植上游 `ProxyProbePanel-BMepZJSL.js`）。
 *
 * 上游做法（两次探测 + 一次上报）：
 *   1. `GET /k8s-ws/reachability` ⇒ 读 `data.reachedBackend === true`；
 *   2. WebSocket `{ws|wss}://{host}/k8s-ws/probe?hold=0`（有令牌再加
 *      `access_token`），8s 超时，等一条 `type === 'kuboard-probe-ok'` 的帧，
 *      帧里的 `auth` 即「认证信息是否透传到后端」；
 *   3. 本地推导 status：`reachedBackend ? (upgradeForwarded ? (idleTimeout ?
 *      'idle-timeout' : (authForwarded ? 'ok' : 'auth-missing')) : 'upgrade-lost')
 *      : 'unreachable'`，再 `POST /diagnostics/proxy-probe` 上报。
 *
 * 与上游的一处**必要偏差**：后端流式端口在本仓是独立进程（19095，见
 * `api/core/execstream.ts` 的端口推导注释），所以 WS 基址取 `streamWsBaseUrl()`
 * 而不是页面同源；`/k8s-ws/reachability` 仍走主端口（Hertz 路由）。
 */
import type { Diagnostics } from '#/api/core/diagnostics';

import { computed, ref } from 'vue';

import { useAccessStore } from '@kubuddy/stores';

import { ElMessage } from '#/adapter/element-plus';
import { reportProxyProbe } from '#/api/core/diagnostics';
import { streamWsBaseUrl } from '#/api/core/execstream';
import { requestClient } from '#/api/request';
import {
  browserScheme,
  formatDateTime,
  forwardedHeaders,
  PROXY_STATUS_TAG,
} from '#/utils/diagnostics-format';

defineOptions({ name: 'HealthProxyProbePanel' });

const props = defineProps<{
  diagnostics: Diagnostics | null;
}>();

const emit = defineEmits<{ probed: [] }>();

/** 上游常量（ProxyProbePanel chunk）。 */
const PROBE_WS_PATH = '/k8s-ws/probe';
const REACHABILITY_PATH = '/k8s-ws/reachability';
const PROBE_MESSAGE_TYPE = 'kuboard-probe-ok';
const PROBE_TIMEOUT_MS = 8000;
const DOC_URL = 'https://kuboard.cn/zh/install/reverse-proxy';

const probing = ref(false);

/** 探测结果（来自后端回显的诊断快照，不是本地临时值）。 */
const probe = computed<any>(() => props.diagnostics?.proxyProbe ?? null);
const proxy = computed<any>(() => props.diagnostics?.proxy ?? null);
const webSocket = computed<any>(() => props.diagnostics?.webSocket ?? null);

const status = computed(() => String(probe.value?.status ?? 'unknown'));

/** 未探测时的说明（原版 proxyNotProbed）。 */
const NOT_PROBED =
  '尚未探测，点击「开始探测」用当前浏览器链路检测反向代理配置。';

/** 探测结论 → el-tag type（原版 `G`）。 */
const tagType = computed<string>(
  () => PROXY_STATUS_TAG[status.value] ?? 'info',
);

/** 最近探测时间（原版 proxyProbedAt + timestamp；无效时间不显示）。 */
const probedAt = computed(() => {
  const value = probe.value?.timestamp;
  if (!value) {
    return '';
  }
  const text = formatDateTime(value);
  return text === '' || text === '--' ? '' : text;
});

/** X-Forwarded-* 合并取值（原版 `p`）。 */
const forwarded = computed(() => forwardedHeaders(proxy.value));

/** 浏览器侧协议（原版 `k`：取 window.location.protocol，不是探测帧里的值）。 */
const browserProtocol = computed(() => browserScheme(window.location.protocol));

/** 升级头丢失的最近发生时间（原版 `N`：只看 upgradeLostLastTime）。 */
const lastLostTime = computed(() => {
  const value = webSocket.value?.upgradeLostLastTime;
  if (!value) {
    return '-';
  }
  const text = formatDateTime(value);
  return text === '' || text === '--' ? '-' : text;
});

/** 状态文案（上游 proxyStatus）。 */
const STATUS_TEXT: Record<string, string> = {
  'auth-missing': '认证信息未透传',
  'idle-timeout': '空闲超时过短',
  ok: '正常',
  unreachable: '路径未路由',
  'upgrade-lost': '升级头未透传',
  unknown: '未探测',
};

/** 状态说明（上游 proxyStatusDesc）。 */
const STATUS_DESC: Record<string, string> = {
  'auth-missing': 'WebSocket 升级头透传正常，但认证信息没有到达后端。',
  'idle-timeout': '连接建立后被提前掐断 —— 代理的空闲超时过短。',
  ok: 'WebSocket 升级头与认证信息均已正确透传，终端 / 日志功能可用。',
  unreachable: '请求没有到达后端 —— 代理没有把 /k8s-ws 路径路由到 KuBuddy。',
  'upgrade-lost':
    '请求到达了后端，但 WebSocket 握手失败 —— 代理没有转发 Upgrade / Connection 头。',
  unknown: '尚未探测。',
};

/** 探测失败时的兜底说明（上游 M() 的内联中文）。 */
function fallbackMessage(): string {
  switch (status.value) {
    case 'auth-missing': {
      return 'WebSocket 升级头透传正常，但认证信息没有到达后端（凭据失效或代理未透传认证头）。';
    }
    case 'idle-timeout': {
      return '连接建立后被提前掐断：反向代理的空闲超时（proxy_read_timeout）过短。';
    }
    case 'unreachable': {
      return '请求未到达 KuBuddy 后端：反向代理没有把 /k8s-ws 路径路由到后端。';
    }
    case 'upgrade-lost': {
      return '请求到达了后端，但 WebSocket 握手失败：反向代理没有转发 Upgrade / Connection 头（或使用了 HTTP/1.0）。';
    }
    default: {
      return '请对照官方文档检查反向代理配置。';
    }
  }
}

const fixMessage = computed(() => probe.value?.message || fallbackMessage());

/** 一次性探测：返回 WS 是否升级成功、是否带上了认证。 */
function probeWebSocket(url: string): Promise<{
  auth: boolean;
  opened: boolean;
  upgraded: boolean;
}> {
  return new Promise((resolve) => {
    let settled = false;
    let opened = false;
    let socket: null | WebSocket = null;
    const finish = (result: { auth: boolean; upgraded: boolean }) => {
      if (settled) {
        return;
      }
      settled = true;
      try {
        socket?.close();
      } catch {
        // ignore
      }
      resolve({ ...result, opened });
    };
    try {
      socket = new WebSocket(url);
    } catch {
      resolve({ auth: false, opened: false, upgraded: false });
      return;
    }
    const target = socket;
    const timer = setTimeout(() => {
      // 连上了但迟迟没有 ok 帧 ⇒ 上游把它当「连接被提前掐断」
      finish({ auth: false, upgraded: opened });
    }, PROBE_TIMEOUT_MS);
    target.addEventListener('open', () => {
      opened = true;
    });
    target.addEventListener('message', (event: MessageEvent) => {
      try {
        const payload = JSON.parse(String(event.data));
        if (payload?.type === PROBE_MESSAGE_TYPE) {
          clearTimeout(timer);
          finish({ auth: payload?.auth === true, upgraded: true });
        }
      } catch {
        // 非 JSON 帧忽略
      }
    });
    target.addEventListener('error', () => {
      clearTimeout(timer);
      finish({ auth: false, upgraded: false });
    });
    target.addEventListener('close', () => {
      clearTimeout(timer);
      finish({ auth: false, upgraded: opened });
    });
  });
}

/** 未升级时的说明文案（按「是否到达后端」两分）。 */
function fallbackFor(reachedBackend: boolean, upgraded: boolean): string {
  if (!reachedBackend) {
    return '请求未到达 KuBuddy 后端：反向代理没有把 /k8s-ws 路径路由到后端。';
  }
  if (!upgraded) {
    return '请求到达了后端，但 WebSocket 握手失败：反向代理没有转发 Upgrade / Connection 头（或使用了 HTTP/1.0）。';
  }
  return '';
}

/** 由两段探测的结果推导状态（对齐上游 L(e) 的判定顺序）。 */
function deriveStatus(
  reachedBackend: boolean,
  upgraded: boolean,
  authForwarded: boolean,
  idleTimeout: boolean,
): string {
  if (!reachedBackend) {
    return 'unreachable';
  }
  if (!upgraded) {
    return 'upgrade-lost';
  }
  if (idleTimeout) {
    return 'idle-timeout';
  }
  if (!authForwarded) {
    return 'auth-missing';
  }
  return 'ok';
}

async function runProbe() {
  probing.value = true;
  const browserScheme = location.protocol.replace(':', '');

  let reachedBackend = false;
  try {
    const body: any = await requestClient.get(REACHABILITY_PATH);
    reachedBackend = body?.reachedBackend === true;
  } catch {
    // 探测失败即视为「请求未到达后端」（上游同款判定）
  }

  let upgraded = false;
  let authForwarded = false;
  let idleTimeout = false;
  if (reachedBackend) {
    const token = useAccessStore().accessToken ?? '';
    const query = token
      ? `hold=0&access_token=${encodeURIComponent(token)}`
      : 'hold=0';
    const result = await probeWebSocket(
      `${streamWsBaseUrl()}${PROBE_WS_PATH}?${query}`,
    );
    upgraded = result.upgraded;
    authForwarded = result.auth;
    idleTimeout = result.opened && !result.upgraded;
  }

  const nextStatus = deriveStatus(
    reachedBackend,
    upgraded,
    authForwarded,
    idleTimeout,
  );

  try {
    await reportProxyProbe({
      authForwarded,
      browserScheme,
      message: fallbackFor(reachedBackend, upgraded) || undefined,
      path: PROBE_WS_PATH,
      reachedBackend,
      status: nextStatus,
      upgradeForwarded: upgraded,
    });
  } catch {
    // 上报失败不阻断界面（上游同样把上报包在 try/catch 里）
  }

  if (nextStatus === 'ok') {
    ElMessage.success('反向代理探测通过');
  } else {
    ElMessage.warning('反向代理探测未通过，请按提示调整代理配置');
  }
  probing.value = false;
  emit('probed');
}
</script>

<template>
  <div class="health-proxy">
    <div class="status-line">
      <el-tag :type="tagType as any">
        {{ STATUS_TEXT[status] ?? status }}
      </el-tag>
      <span class="status-desc">
        {{ probe ? (STATUS_DESC[status] ?? '') : NOT_PROBED }}
      </span>
      <span v-if="probedAt" class="status-meta"
        >最近探测时间 {{ probedAt }}</span
      >
      <el-button
        :loading="probing"
        data-testid="health-proxy-probe-btn"
        @click="runProbe"
      >
        <template #icon>
          <svg viewBox="0 0 1024 1024" xmlns="http://www.w3.org/2000/svg">
            <path
              fill="currentColor"
              d="M771.776 794.88A384 384 0 0 1 128 512h64a320 320 0 0 0 555.712 216.448H654.72a32 32 0 1 1 0-64h149.056a32 32 0 0 1 32 32v148.928a32 32 0 1 1-64 0v-50.56zM276.288 295.616h92.992a32 32 0 0 1 0 64H220.16a32 32 0 0 1-32-32V178.56a32 32 0 0 1 64 0v50.56A384 384 0 0 1 896.128 512h-64a320 320 0 0 0-555.776-216.384z"
            />
          </svg>
        </template>
        开始探测
      </el-button>
    </div>

    <el-alert
      v-if="probe && status !== 'ok'"
      :closable="false"
      class="mt-2"
      show-icon
      type="warning"
    >
      <template #title>
        <span>如何修复</span>
      </template>
      <div class="fix-body">
        <p class="fix-line">{{ fixMessage }}</p>
        <p class="fix-line">
          官方配置样例（Nginx / Ingress）：
          <a :href="DOC_URL" rel="noreferrer" target="_blank">{{ DOC_URL }}</a>
        </p>
      </div>
    </el-alert>

    <el-descriptions :column="2" border class="health-proxy__env">
      <el-descriptions-item label="Host（后端所见）">
        {{ proxy?.host ?? '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="客户端 IP">
        {{ proxy?.clientIp ?? '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="X-Forwarded-Proto">
        {{ forwarded.proto || '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="X-Forwarded-Host">
        {{ forwarded.host || '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="X-Forwarded-For">
        {{ forwarded.forwardedFor || '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="后端所见协议">
        {{ proxy?.scheme || '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="浏览器协议">
        {{ browserProtocol || '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="处于反向代理之后">
        {{ proxy?.behindProxy ? '是' : '否' }}
      </el-descriptions-item>
    </el-descriptions>

    <el-descriptions :column="2" border class="health-proxy__env">
      <el-descriptions-item label="升级头丢失（观测次数）">
        {{ webSocket?.upgradeLostCount ?? 0 }}
      </el-descriptions-item>
      <el-descriptions-item label="握手被拒（观测次数）">
        {{ webSocket?.handshakeRejectedCount ?? 0 }}
      </el-descriptions-item>
      <el-descriptions-item label="最近发生时间">
        {{ lastLostTime }}
      </el-descriptions-item>
      <el-descriptions-item label="样本请求路径">
        {{ webSocket?.upgradeLostSamplePath || '-' }}
      </el-descriptions-item>
    </el-descriptions>

    <p class="note">
      说明：探测反映的是「当前浏览器 → 当前反向代理 →
      KuBuddy」这一条链路；多入口 /
      多代理部署时需分别验证。观测次数为后端本实例的计数，多副本部署下每个实例各算各的。
    </p>
  </div>
</template>

<style scoped>
.health-proxy {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.section-desc {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.status-line {
  display: flex;
  gap: 8px;
  align-items: center;
}

.status-desc {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.fix-body {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
}

.fix-line {
  margin: 0;
}

.status-meta {
  margin-left: auto;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.note {
  margin: 0;
  font-size: 12px;
  line-height: 18px;
  color: var(--el-text-color-secondary);
}

.mt-2 {
  margin-top: 8px;
}

.mt-3 {
  margin-top: 12px;
}
</style>
