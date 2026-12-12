<script setup lang="ts">
/**
 * 集群证书抽屉（对齐上游 Kuboard v4.3.7.1 的 Certificates 组件）。
 *
 * 上游要点（逐条照做）：
 *  1. 证书快照是**异步采集**的：GET 返回的可能是**空列表**且 refreshing=true
 *     ⇒ 这里按上游口径（2s 一次、最多 30 次）轮询重读，而不是把空列表当错误；
 *  2. 刷新按钮打的是 POST .../certificates/refresh，同样不阻塞 ⇒ 提示
 *     「已在后台重新采集」后继续轮询；
 *  3. 状态判定**不直接信**后端 status：按 notAfter / notBefore 现算
 *     （后端没给 notAfter 时才回落到 status 字段）；
 *  4. 30 天内到期即「即将过期」；
 *  5. 采集告警（warnings）逐条展示，不吞。
 */
import type { ClusterCertificate } from '#/api/core/cluster';

import { computed, onBeforeUnmount, ref, watch } from 'vue';

import {
  getClusterCertificates,
  refreshClusterCertificates,
} from '#/api/core/cluster';

defineOptions({ name: 'CertificatesDrawer' });

const props = defineProps<{
  /** 集群 uid（= 后端 cluster id）。 */
  clusterId: string;
  /** 集群名（抽屉标题用）。 */
  clusterName?: string;
  modelValue: boolean;
}>();

const emit = defineEmits<{ 'update:modelValue': [boolean] }>();

/** 30 天内到期即「即将过期」（对齐上游 EXPIRING_WINDOW_DAYS）。 */
const EXPIRING_DAYS = 30;
/** 轮询间隔（上游 2s）。 */
const POLL_INTERVAL = 2000;
/** 轮询上限（上游 30 次 ⇒ 最多等 1 分钟）。 */
const MAX_POLLS = 30;
/** 作用域排序（上游 apiserver → kuboard-client → access-token → ca）。 */
const SCOPE_ORDER = ['apiserver', 'kuboard-client', 'access-token', 'ca'];
/** 一天毫秒数。 */
const DAY_MS = 1440 * 60 * 1000;

const visible = computed({
  get: () => props.modelValue,
  set: (v: boolean) => emit('update:modelValue', v),
});

const loading = ref(false);
const refreshing = ref(false);
const errorText = ref('');
const collectedAt = ref('');
const stale = ref(false);
const items = ref<ClusterCertificate[]>([]);
const warnings = ref<Array<{ code?: string; detail?: string }>>([]);

let pollTimer: number | undefined;
let pollCount = 0;

/** 清掉挂起的轮询定时器。 */
function stopPolling() {
  if (pollTimer !== undefined) {
    window.clearTimeout(pollTimer);
    pollTimer = undefined;
  }
}

/** 时间格式化（后端给的是 RFC3339 带毫秒，这里压成 YYYY-MM-DD HH:mm:ss）。 */
function formatTime(value?: string): string {
  if (!value) return '';
  const t = Date.parse(value);
  if (!Number.isFinite(t)) return value;
  const d = new Date(t);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** 解析时间戳（不可解析时返回 null）。 */
function parseTime(value?: string): null | number {
  if (!value) return null;
  const t = Date.parse(value);
  return Number.isFinite(t) ? t : null;
}

/** 剩余天数（优先按 notAfter 现算；算不出时回落后端给的 daysRemaining）。 */
function daysLeftOf(item: ClusterCertificate, now = Date.now()): null | number {
  const end = parseTime(item.notAfter);
  if (end === null) {
    return typeof item.daysRemaining === 'number' ? item.daysRemaining : null;
  }
  return Math.floor((end - now) / DAY_MS);
}

/** 状态现算（对齐上游 statusOf）。 */
function statusOf(item: ClusterCertificate, now = Date.now()): string {
  const end = parseTime(item.notAfter);
  if (end === null) return item.status || 'unknown';
  const begin = parseTime(item.notBefore);
  if (end <= now) return 'expired';
  if (begin !== null && begin > now) return 'not-yet-valid';
  const left = daysLeftOf(item, now);
  return left !== null && left <= EXPIRING_DAYS ? 'expiring' : 'valid';
}

/** 状态文案。 */
const STATUS_TEXT: Record<string, string> = {
  expired: '已过期',
  expiring: '即将过期',
  'not-yet-valid': '未生效',
  unknown: '未知',
  valid: '有效',
};

/** 状态徽章颜色（对齐上游 tagType）。 */
const STATUS_TYPE: Record<string, string> = {
  expired: 'danger',
  expiring: 'warning',
  'not-yet-valid': 'info',
  unknown: 'info',
  valid: 'success',
};

/** 证书 key ⇒ 中文名（对齐上游 certLabel；-chain-N 结尾的按证书链文案）。 */
const KEY_TEXT: Record<string, string> = {
  'access-token': '访问令牌',
  apiserver: 'APIServer 服务端证书',
  'apiserver-chain': 'APIServer 证书链',
  'cluster-ca': '集群 CA 证书',
  'cluster-ca-chain': '集群 CA 证书链',
  'kuboard-client': 'Kuboard 访问集群的客户端证书',
  'kuboard-client-chain': '客户端证书链',
};

/** 证书类型文案。 */
function keyTextOf(item: ClusterCertificate): string {
  const raw = item.key || '';
  const isChain = /-chain-\d+$/.test(raw);
  const base = raw.replace(/-chain-\d+$/, '');
  return KEY_TEXT[isChain ? `${base}-chain` : base] || '证书';
}

/** 剩余天数文案。 */
function remainingTextOf(item: ClusterCertificate): string {
  const left = daysLeftOf(item);
  if (left === null) return '-';
  if (left < 0) return `已过期 ${-left} 天`;
  return `${left} 天`;
}

/** 采集告警文案（对齐上游 warning.<code>）。 */
const WARNING_TEXT: Record<string, string> = {
  'apiserver-cert-host-mismatch':
    'APIServer 证书未覆盖 KuBuddy 实际连接的地址。',
  'apiserver-cert-probe-failed': '无法连接 API Server 读取其证书。',
  'apiserver-collect-failed': '读取 API Server 证书失败。',
  'apiserver-not-tls': 'API Server 地址为明文 HTTP，没有证书可检测。',
  'kubeconfig-cert-parse-failed': '导入凭据中的证书无法解析。',
  'kubeconfig-collect-failed': '无法从导入凭据中读取证书信息。',
};

/** 告警文案（未知 code 回落 detail，再回落通用文案）。 */
function warningTextOf(code?: string, detail?: string): string {
  if (code && WARNING_TEXT[code]) return WARNING_TEXT[code];
  if (detail) return detail;
  return '部分项目未能检测。';
}

/** 排序后的证书列表（作用域顺序 → 剩余天数升序 → key）。 */
const rows = computed(() => {
  const scopeRank = (scope?: string) => {
    const idx = SCOPE_ORDER.indexOf(scope || '');
    return idx === -1 ? SCOPE_ORDER.length : idx;
  };
  return items.value.toSorted((a, b) => {
    const byScope = scopeRank(a.scope) - scopeRank(b.scope);
    if (byScope !== 0) return byScope;
    const leftA = daysLeftOf(a);
    const leftB = daysLeftOf(b);
    if (leftA !== null && leftB !== null && leftA !== leftB) {
      return leftA - leftB;
    }
    if (leftA === null && leftB !== null) return 1;
    if (leftA !== null && leftB === null) return -1;
    return (a.key || '').localeCompare(b.key || '');
  });
});

/** 概览计数（对齐上游 summary）。 */
const summary = computed(() => {
  const stat = {
    expired: 0,
    expiring: 0,
    total: items.value.length,
    unknown: 0,
  };
  for (const item of items.value) {
    switch (statusOf(item)) {
      case 'expired': {
        stat.expired += 1;
        break;
      }
      case 'expiring': {
        stat.expiring += 1;
        break;
      }
      case 'valid': {
        break;
      }
      default: {
        stat.unknown += 1;
      }
    }
  }
  return stat;
});

/** 拉一次快照。 */
async function load(showSpinner = true) {
  if (showSpinner) loading.value = true;
  try {
    const report = await getClusterCertificates(props.clusterId);
    items.value = report?.items ?? [];
    warnings.value = report?.warnings ?? [];
    collectedAt.value = report?.collectedAt ?? '';
    stale.value = report?.stale ?? false;
    errorText.value = '';
    refreshing.value = report?.refreshing ?? false;
    if (refreshing.value) schedulePoll();
    else stopPolling();
  } catch (error: any) {
    errorText.value = error?.message ?? String(error);
    stopPolling();
  } finally {
    loading.value = false;
  }
}

/** 安排下一次轮询（上游：refreshing 期间每 2s 读一次，最多 30 次）。 */
function schedulePoll() {
  stopPolling();
  if (pollCount >= MAX_POLLS) return;
  pollTimer = window.setTimeout(async () => {
    pollCount += 1;
    await load(false);
  }, POLL_INTERVAL);
}

/** 手动触发重新采集（不阻塞：后端立即返回当前快照并置 refreshing）。 */
async function onRefresh() {
  refreshing.value = true;
  pollCount = 0;
  try {
    const report = await refreshClusterCertificates(props.clusterId);
    items.value = report?.items ?? [];
    warnings.value = report?.warnings ?? [];
    collectedAt.value = report?.collectedAt ?? '';
    stale.value = report?.stale ?? false;
    errorText.value = '';
    schedulePoll();
  } catch (error: any) {
    errorText.value = error?.message ?? String(error);
    refreshing.value = false;
    stopPolling();
  }
}

/** 抽屉打开时拉数据；关闭时停轮询。 */
watch(
  () => props.modelValue,
  (open) => {
    if (open) {
      pollCount = 0;
      load();
    } else {
      stopPolling();
    }
  },
);

onBeforeUnmount(stopPolling);
</script>

<template>
  <el-drawer v-model="visible" title="证书" size="70%" destroy-on-close>
    <div v-loading="loading" class="cert-drawer">
      <div class="cert-head">
        <span class="cert-collected">
          采集时间：{{ formatTime(collectedAt) || '正在采集…' }}
        </span>
        <el-button :loading="refreshing" type="primary" @click="onRefresh">
          刷新
        </el-button>
      </div>

      <el-alert
        v-if="errorText"
        class="mb10"
        type="error"
        :closable="false"
        title="读取证书信息失败。"
      >
        {{ errorText }}
      </el-alert>
      <el-alert
        v-else-if="stale"
        class="mb10"
        type="warning"
        :closable="false"
        title="数据已超过 6 小时，正在后台刷新。"
      />

      <div v-if="summary.total > 0" class="cert-summary">
        <span class="cert-summary-item">{{ summary.total }} 张证书</span>
        <span
          v-if="summary.expired > 0"
          class="cert-summary-item cert-summary-item--danger"
        >
          {{ summary.expired }} 张已过期
        </span>
        <span
          v-if="summary.expiring > 0"
          class="cert-summary-item cert-summary-item--warning"
        >
          {{ summary.expiring }} 张即将过期
        </span>
      </div>

      <el-table v-if="rows.length > 0" :data="rows" border stripe>
        <el-table-column label="证书" min-width="230">
          <template #default="{ row }">
            <span>{{ keyTextOf(row) }}</span>
            <el-tag v-if="row.ca" class="ml5" size="small" type="info">
              CA
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column
          label="主体"
          prop="subject"
          min-width="260"
          show-overflow-tooltip
        >
          <template #default="{ row }">
            <span class="text-mono">{{ row.subject || '-' }}</span>
          </template>
        </el-table-column>
        <el-table-column
          label="签发者"
          prop="issuer"
          min-width="220"
          show-overflow-tooltip
        >
          <template #default="{ row }">
            <span class="text-mono">{{ row.issuer || '-' }}</span>
          </template>
        </el-table-column>
        <el-table-column
          label="生效时间"
          width="180"
          align="center"
          header-align="center"
        >
          <template #default="{ row }">
            {{ formatTime(row.notBefore) || '-' }}
          </template>
        </el-table-column>
        <el-table-column
          label="到期时间"
          width="180"
          align="center"
          header-align="center"
        >
          <template #default="{ row }">
            {{ formatTime(row.notAfter) || '-' }}
          </template>
        </el-table-column>
        <el-table-column label="剩余" width="140" align="center">
          <template #default="{ row }">{{ remainingTextOf(row) }}</template>
        </el-table-column>
        <el-table-column label="状态" width="120" align="center">
          <template #default="{ row }">
            <el-tag :type="STATUS_TYPE[statusOf(row)]" effect="light">
              {{ STATUS_TEXT[statusOf(row)] }}
            </el-tag>
          </template>
        </el-table-column>
      </el-table>

      <el-empty
        v-else-if="!loading"
        :description="refreshing ? '正在采集…' : '暂无证书信息。'"
      />

      <div v-if="warnings.length > 0" class="cert-warnings">
        <el-alert type="info" :closable="false" title="部分项目未能检测">
          <ul class="cert-warning-list">
            <li v-for="w in warnings" :key="(w.code || '') + (w.detail || '')">
              {{ warningTextOf(w.code, w.detail) }}
            </li>
          </ul>
        </el-alert>
      </div>
    </div>
  </el-drawer>
</template>

<style scoped>
.cert-head {
  display: flex;
  gap: 12px;
  align-items: center;
  margin-bottom: 12px;
}

.cert-collected {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.cert-summary {
  display: flex;
  gap: 16px;
  margin-bottom: 12px;
  font-size: 13px;
}

.cert-summary-item--danger {
  color: var(--el-color-danger);
}

.cert-summary-item--warning {
  color: var(--el-color-warning);
}

.mb10 {
  margin-bottom: 10px;
}

.ml5 {
  margin-left: 5px;
}

.text-mono {
  font-family: SFMono-Regular, Consolas, 'Liberation Mono', Menlo, monospace;
}

.cert-warnings {
  margin-top: 12px;
}

.cert-warning-list {
  padding-left: 18px;
  margin: 0;
}
</style>
