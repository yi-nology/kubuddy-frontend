<script setup lang="ts">
/**
 * 「请求长度预算」面板（逐字移植原版 v4.3.7.1 `RequestSizePanel-D0Dl24gv.js`）。
 *
 * 覆盖两条端点：
 *   GET  /k8s-ws/request-size?pad=xxx          —— 免鉴权探针，2xx 即「这条链路放行」
 *   POST /api/health.kuboard.cn/v4/diagnostics/request-size-probe —— 上报本次结论
 *
 * **探测策略是原版口径**（不是二分 1KiB–8MiB）：
 *   候选档 4/8/16/32/64/128 KiB 从下往上打，第一档被拒就停；随后只在
 *   「最后一个接受档 / 第一个拒绝档」之间二分，最多 4 轮、区间收窄到 1KiB 内。
 *   400/413/414/431 ⇒ 拒绝；其它非 2xx 或异常 ⇒ 结论不明（unknown）。
 *
 * 结论口径（原版 `z`）：accepted 缺失或 ≤0 ⇒ 不足（failed）；<8KiB ⇒ 偏紧（too-small）；
 * 否则充足（ok）。可承载名称空间数按 `formula` 换算（默认 134 / 1024 / 31 字节）。
 */
import { computed, ref, watch } from 'vue';

import { useAccessStore } from '@kubuddy/stores';

import { ElMessage } from '#/adapter/element-plus';
import {
  approxNamespaces,
  buildPadQuery,
  formatBytes,
  formatTimeOrDash,
  REQUEST_SIZE_CANDIDATES,
  REQUEST_SIZE_PATH,
  REQUEST_SIZE_STATUS_TAG,
  requestSizeStatus,
} from '#/utils/diagnostics-format';

defineOptions({ name: 'HealthRequestSizePanel' });

const props = defineProps<{
  formula?: null | Record<string, any>;
  maxRequestHeaderBytes?: null | number;
  probe?: null | Record<string, any>;
}>();

const emit = defineEmits<{ probed: [] }>();

/** 单档探测超时（原版 8s）。 */
const PROBE_TIMEOUT_MS = 8000;
/** 二分轮数上限（原版 4）。 */
const MAX_BISECT = 4;
/** 二分收敛宽度（原版 1KiB）。 */
const BISECT_STEP = 1024;
/** 上报端点（原版常量）。 */
const REPORT_PATH = '/api/health.kuboard.cn/v4/diagnostics/request-size-probe';

const accessStore = useAccessStore();
const running = ref(false);
const localProbe = ref<null | Record<string, any>>(null);

watch(
  () => props.probe,
  (value) => {
    if (value) {
      localProbe.value = value;
    }
  },
  { immediate: true },
);

const currentProbe = computed(() => localProbe.value ?? props.probe ?? {});

/** 归一化后的结论（只有 ok / too-small / failed 算已检测）。 */
const status = computed<'failed' | 'ok' | 'too-small' | 'unknown'>(() => {
  const value = currentProbe.value.status;
  return value === 'ok' || value === 'too-small' || value === 'failed'
    ? value
    : 'unknown';
});

const tagType = computed<string>(
  () => REQUEST_SIZE_STATUS_TAG[status.value] ?? 'info',
);

const STATUS_TEXT: Record<string, string> = {
  failed: '不足',
  ok: '充足',
  'too-small': '偏紧',
  unknown: '未检测',
};

const STATUS_DESC: Record<string, string> = {
  failed:
    '连最小尺寸的探测请求都被拒绝 —— 链路上存在更严格的长度限制，或探测请求被拦截。',
  ok: '当前访问链路能接受的请求行长度足够多选名称空间。',
  'too-small':
    '链路能接受的请求行长度偏小 —— 多选名称空间时，列表请求可能在鉴权之前就被拒绝（HTTP 400 / 414），表现为列表打不开。',
  unknown: '尚未检测。点「检测请求长度」用当前浏览器链路实测一次。',
};

const backendLimit = computed(() => formatBytes(props.maxRequestHeaderBytes));

const measuredLimit = computed(() => {
  const accepted = currentProbe.value.acceptedBytes;
  return accepted === undefined ? '-' : `≈ ${formatBytes(accepted)}`;
});

const approx = computed(() => {
  const value = approxNamespaces(
    currentProbe.value.acceptedBytes,
    props.formula,
  );
  return value === undefined ? '-' : String(value);
});

const probedAt = computed(() => formatTimeOrDash(currentProbe.value.timestamp));

const authIncluded = computed(() =>
  currentProbe.value.authIncluded ? '是' : '否',
);

const browserHost = computed(() => currentProbe.value.browserHost || '');

/** 打一发指定长度的探针，返回 accepted / rejected / unknown（原版 `re` + `h`）。 */
async function sendProbe(
  bytes: number,
  token: string,
): Promise<'accepted' | 'rejected' | 'unknown'> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    const response = await fetch(buildPadQuery(bytes), {
      cache: 'no-store',
      credentials: 'omit',
      headers,
      method: 'GET',
      referrerPolicy: 'no-referrer',
      signal: controller.signal,
    });
    if (response.status >= 200 && response.status < 300) {
      return 'accepted';
    }
    if ([400, 413, 414, 431].includes(response.status)) {
      return 'rejected';
    }
    return 'unknown';
  } catch {
    return 'unknown';
  } finally {
    clearTimeout(timer);
  }
}

/** 上报本次结论（原版 `ie`）。 */
async function reportProbe(result: Record<string, any>, token: string) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json;charset=UTF-8',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  try {
    await fetch(REPORT_PATH, {
      body: JSON.stringify(result),
      credentials: 'omit',
      headers,
      method: 'POST',
    });
  } catch {
    // 上报失败不影响本地结论（原版同样忽略）
  }
}

async function runProbe() {
  running.value = true;
  try {
    const token = accessStore.accessToken ?? '';
    let accepted: number | undefined;
    let rejected: number | undefined;
    let unknown = false;

    for (const candidate of REQUEST_SIZE_CANDIDATES) {
      const outcome = await sendProbe(candidate, token);
      if (outcome === 'accepted') {
        accepted = candidate;
        continue;
      }
      if (outcome === 'rejected') {
        rejected = candidate;
      } else {
        unknown = true;
      }
      break;
    }

    if (accepted !== undefined && rejected !== undefined) {
      let low = accepted;
      let high = rejected;
      for (let i = 0; i < MAX_BISECT && high - low > BISECT_STEP; i += 1) {
        const mid = Math.floor((low + high) / 2);
        const outcome = await sendProbe(mid, token);
        if (outcome === 'accepted') {
          low = mid;
        } else if (outcome === 'rejected') {
          high = mid;
        } else {
          break;
        }
      }
      accepted = low;
      rejected = high;
    }

    // ⚠️ 上报体字段与原版一致：**不带 timestamp**（后端缺省补当前时间），
    // authIncluded 取「本次探测有没有带令牌」，不是恒 true。
    const report = {
      acceptedBytes: accepted,
      authIncluded: Boolean(token),
      browserHost: window.location.host,
      message: unknown ? 'probe-inconclusive' : undefined,
      path: REQUEST_SIZE_PATH,
      rejectedBytes: rejected,
      status: requestSizeStatus(accepted),
    };

    localProbe.value = { ...report, timestamp: new Date().toISOString() };
    await reportProbe(report, token);
    emit('probed');
    if (report.status === 'ok') {
      ElMessage.success('请求长度预算充足');
    } else {
      ElMessage.warning('请求长度预算偏紧，多选名称空间可能失败');
    }
  } catch (error: any) {
    // 原版是 String(e)，Error 会渲染成 "Error: ..."，这里保持同语义
    ElMessage.error(String(error));
  } finally {
    running.value = false;
  }
}
</script>

<template>
  <div class="health-reqsize" data-testid="health-request-size-panel">
    <div class="health-reqsize__result">
      <el-tag :type="tagType as any" data-testid="health-request-size-status">
        {{ STATUS_TEXT[status] }}
      </el-tag>
      <span class="health-reqsize__desc">{{ STATUS_DESC[status] }}</span>
      <el-button
        :loading="running"
        data-testid="health-request-size-probe-btn"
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
        检测请求长度
      </el-button>
    </div>

    <el-alert
      v-if="status === 'too-small' || status === 'failed'"
      :closable="false"
      :type="status === 'failed' ? 'error' : 'warning'"
      class="health-reqsize__alert"
      data-testid="health-request-size-alert"
      show-icon
    >
      <template #title>
        <span>如何放宽</span>
      </template>
      <div class="health-reqsize__alert-body">
        <p class="health-reqsize__alert-text">
          调高服务端上限：环境变量 KUBOARD_MAX_HTTP_REQUEST_HEADER_SIZE（如
          32KB）。也可以先在列表页减少同时勾选的名称空间，或改用搜索模式逐个查看。
        </p>
        <p class="health-reqsize__alert-text">
          前置 Nginx / 网关 / 云负载均衡也有各自的限制：Nginx 的
          large_client_header_buffers 决定单条 request line 与单个 header
          的上限，云 LB 常见为 8~16
          KB，需要同步放宽，否则仍会被前置代理提前拒绝。
        </p>
      </div>
    </el-alert>

    <el-descriptions :column="2" border class="health-reqsize__env">
      <el-descriptions-item label="服务端上限（KuBuddy）">
        {{ backendLimit }}
      </el-descriptions-item>
      <el-descriptions-item label="链路实测上限">
        {{ measuredLimit }}
      </el-descriptions-item>
      <el-descriptions-item label="可承载名称空间数">
        {{ approx }}
      </el-descriptions-item>
      <el-descriptions-item label="最近检测时间">
        {{ probedAt }}
      </el-descriptions-item>
      <el-descriptions-item label="探测是否带凭据">
        {{ authIncluded }}
      </el-descriptions-item>
      <el-descriptions-item label="探测入口">
        {{ browserHost || '-' }}
      </el-descriptions-item>
    </el-descriptions>

    <p class="health-reqsize__note">
      说明：探测反映的是「当前浏览器 → 当前反向代理 →
      KuBuddy」这一条链路能接受的最长请求行，结果只保留最近一次；多入口 /
      多代理部署时需分别验证。探测会短暂产生几条超长请求，属正常现象。
    </p>
  </div>
</template>

<style scoped>
.health-reqsize {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.health-reqsize__result {
  display: flex;
  gap: 8px;
  align-items: center;
}

.health-reqsize__desc {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.health-reqsize__alert-body {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
}

.health-reqsize__alert-text {
  margin: 0;
}

.health-reqsize__note {
  margin: 0;
  font-size: 12px;
  line-height: 18px;
  color: var(--el-text-color-secondary);
}
</style>
