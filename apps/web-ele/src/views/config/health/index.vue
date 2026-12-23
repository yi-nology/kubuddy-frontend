<script setup lang="ts">
/**
 * 平台健康诊断（路由 `/config/health`，菜单「平台健康诊断」）。
 *
 * 版式与原版 v4.3.7.1 页面主干（`index-vWrkBSnN.js`）逐块对齐，顺序一致：
 *   综合评分 → 问题检测 → 平台自身 → 反向代理 → 请求长度预算 → 容器文件传输自检 →
 *   集群 → 缓存资源 → 常见问题。
 *
 * 「容器文件传输自检」（`ContainerTransferPanel`）打的是 `POST /diagnostics/actions`
 * 的 `container-transfer-probe` 动作；后端在 `biz/service/container_transfer_probe.go`
 * 按原版 Java `ContainerTransferProbeService` 逐行移植（最多 5 次 exec 续传、
 * 默认 256KiB、dd / 目录 / 磁盘三类原因码）。
 *
 * 与原版唯一的形态差异：原版面板从全局 store 读 `clusterNames`，这里由本页把
 * 诊断响应里的 `clusters` 当 prop 传下去（字段 uid / name），不引入新 store。
 *
 * 评分（综合 + 四维）**在前端算**：原版 HTTP 响应里没有任何评分字段，分数是原版
 * 前端拿 findings + platform 现算的（算法见 `utils/diagnostics-score.ts`，逐字移植
 * `HealthScorePanel`）。后端 payload 一个字段都不加，契约与原版一致。
 */
import type { Diagnostics, DiagnosticsFinding } from '#/api/core/diagnostics';

import { computed, onMounted, onUnmounted, ref } from 'vue';
import { useRouter } from 'vue-router';

import {
  ElCollapse,
  ElCollapseItem,
  ElMessage,
  ElMessageBox,
} from '#/adapter/element-plus';
import { getDiagnostics, runDiagnosticsAction } from '#/api/core/diagnostics';
import AuthIcon from '#/components/AuthIcon.vue';
import { findingActionText } from '#/utils/diagnostics-finding';
import {
  formatBytes,
  formatDateTime,
  formatUptime,
  visibleFindings,
} from '#/utils/diagnostics-format';
import {
  computeDiagScores,
  DIAG_SCORE_FORMULA,
  diagScoreTone,
  diagScoreUnscored,
} from '#/utils/diagnostics-score';

import CacheResourceTable from './components/CacheResourceTable.vue';
import ClusterTable from './components/ClusterTable.vue';
import ContainerTransferPanel from './components/ContainerTransferPanel.vue';
import FindingList from './components/FindingList.vue';
import ProxyProbePanel from './components/ProxyProbePanel.vue';
import RequestSizePanel from './components/RequestSizePanel.vue';

defineOptions({ name: 'ConfigHealth' });

/**
 * 页头「自动刷新」下拉（原版 RefreshRepeat 组件的 6 档选项，逐字取自原版
 * 30895 的中文下拉列表）。`duration` 到点后自动回到「自动刷新」档。
 */
interface AutoRefreshOption {
  duration: number;
  interval: number;
  label: string;
  value: string;
}

const AUTO_REFRESH_OPTIONS: AutoRefreshOption[] = [
  { duration: 0, interval: 0, label: '自动刷新', value: '' },
  {
    duration: 60_000,
    interval: 2000,
    label: '1 分钟内，每 2 秒刷新',
    value: '60:2',
  },
  {
    duration: 180_000,
    interval: 2000,
    label: '3 分钟内，每 2 秒刷新',
    value: '180:2',
  },
  {
    duration: 300_000,
    interval: 3000,
    label: '5 分钟内，每 3 秒刷新',
    value: '300:3',
  },
  {
    duration: 600_000,
    interval: 5000,
    label: '10 分钟内，每 5 秒刷新',
    value: '600:5',
  },
  {
    duration: 600_000,
    interval: 10_000,
    label: '10 分钟内，每 10 秒刷新',
    value: '600:10',
  },
];

const router = useRouter();

const loading = ref(false);
const diagnostics = ref<Diagnostics | null>(null);
const autoRefresh = ref('');
const runningClusterId = ref('');
const runningAction = ref('');
const runningFindingId = ref('');
let timer: null | ReturnType<typeof setInterval> = null;
let autoRefreshStop: null | ReturnType<typeof setTimeout> = null;

const platform = computed<Record<string, any>>(
  () => diagnostics.value?.platform ?? {},
);
const database = computed<Record<string, any>>(
  () => platform.value.database ?? {},
);

/** 参与展示与计数的问题（原版先过滤 ok 再排序）。 */
const findings = computed(() =>
  visibleFindings(diagnostics.value?.findings ?? []),
);

const scores = computed(() =>
  computeDiagScores(
    diagnostics.value?.findings ?? [],
    diagnostics.value?.platform,
  ),
);

const overallTone = computed(() => diagScoreTone(scores.value.overall));

/** 环形进度（原版 SVG：r=52 ⇒ 周长 2πr）。 */
const RING_LENGTH = 2 * Math.PI * 52;
const ringOffset = computed(
  () =>
    RING_LENGTH * (1 - Math.max(0, Math.min(100, scores.value.overall)) / 100),
);

const UPTIME = computed(() => formatUptime(platform.value.uptimeSeconds));

const SCHEDULER_LEADER = computed(() =>
  platform.value.schedulerLeader
    ? '是（本实例执行调度任务）'
    : '否（本实例不执行调度任务）',
);

const DB_POOL = computed(() => {
  const pool = database.value;
  if (!pool || pool.max === undefined || pool.max === null) {
    return '-';
  }
  return `${pool.active ?? 0} / ${pool.idle ?? 0} / ${pool.max} / ${pool.pending ?? 0}`;
});

const JVM_HEAP = computed(() => {
  const used = platform.value.jvmHeapUsedBytes;
  const max = platform.value.jvmHeapMaxBytes;
  if (used === null || used === undefined) {
    return '-';
  }
  return `${formatBytes(used)} / ${max === null || max === undefined || max <= 0 ? '?' : formatBytes(max)}`;
});

const JVM_THREADS = computed(() => {
  const threads = platform.value.jvmThreadCount;
  if (threads === null || threads === undefined) {
    return '-';
  }
  return `${threads} / ${platform.value.jvmProcessorCount ?? '-'}`;
});

const SSE_CONNECTIONS = computed(() => {
  const connections = platform.value.sseConnections;
  if (connections === null || connections === undefined) {
    return '-';
  }
  return `${connections} / ${platform.value.sseSubscriptions ?? 0}`;
});

const WEBSOCKET_CONNECTIONS = computed(() => {
  const connections = platform.value.websocketConnections;
  return connections === null || connections === undefined
    ? '-'
    : String(connections);
});

const AUDIT_WRITES = computed(() => {
  const total = platform.value.auditEventsWritten;
  if (total === null || total === undefined) {
    return '-';
  }
  return `${total} / ${platform.value.auditWritesInLastMinute ?? 0}`;
});

const SNAPSHOT_TIME = computed(() =>
  diagnostics.value?.timestamp
    ? formatDateTime(diagnostics.value.timestamp)
    : '-',
);

/** 常见问题（原版 faq* 文案逐字）。 */
const FAQ_ITEMS = [
  {
    cause:
      'CRD 子菜单依赖集群缓存里已同步的 CRD 数据；集群缓存不健康时菜单不会生成。',
    fix: '先看「问题检测」里是否有集群缓存不健康 / 同步失败，点「重启全量同步」后再刷新菜单。',
    symptom: '左侧「定制资源」下没有新装的 CRD',
  },
  {
    cause:
      '授权结果被缓存在 KuboardUserAuthority，默认有效期到下一次重新登录。',
    fix: '在本页点「清理授权缓存」，当前用户的菜单与权限会立即重建。',
    symptom: '改了角色权限，用户侧没变化',
  },
  {
    cause: '增量同步（watch）已断开，或集群 apiserver 不可达导致同步任务堆积。',
    fix: '在「集群」区块对该集群点「重启全量同步」；apiserver 不可达时先点「检测连通性」。',
    symptom: '列表页数据很久没变',
  },
  {
    cause: '数据库连接池接近饱和，或同步任务占满了数据库连接。',
    fix: '看「平台自身」里的连接池数字；连接池饱和时重启全量同步通常能立刻缓解。',
    symptom: '整个平台响应变慢',
  },
  {
    cause:
      '终端与日志依赖 WebSocket。多数情况下是反向代理没有放行 WebSocket 升级头，或没有把 /k8s-ws 路径路由到后端。',
    fix: '在「反向代理」区块点「开始探测」确认是哪一环断了，再按官方文档修正代理配置。',
    symptom: 'Pod 终端打不开、日志看不到',
  },
];

async function load() {
  loading.value = true;
  try {
    diagnostics.value = await getDiagnostics();
  } catch {
    diagnostics.value = null;
  } finally {
    loading.value = false;
  }
}

function stopTimer() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
  if (autoRefreshStop) {
    clearTimeout(autoRefreshStop);
    autoRefreshStop = null;
  }
}

/** 自动刷新档位切换（真实定时器；到点自动回到「自动刷新」）。 */
function onAutoRefreshChange(value: string) {
  autoRefresh.value = value;
  stopTimer();
  const option = AUTO_REFRESH_OPTIONS.find((item) => item.value === value);
  if (!option || option.interval <= 0) {
    return;
  }
  timer = setInterval(load, option.interval);
  autoRefreshStop = setTimeout(() => {
    stopTimer();
    autoRefresh.value = '';
  }, option.duration);
}

/** 需要二次确认的动作（原版 `p`：cache-evict / cluster-sync-restart）。 */
async function confirmClusterSyncRestart(
  clusterName?: string,
  clusterUid?: string,
): Promise<boolean> {
  try {
    await ElMessageBox.confirm(
      `将对集群 ${clusterName && clusterName !== '-' ? `${clusterName}（${clusterUid || '-'}）` : '（未知）'}重试异常的同步任务：只有失败 / 受限 / 卡死的资源会被重新同步，健康的资源及其缓存不受影响，列表数据不会整体抖动。若当前没有需要重试的任务，会直接提示「无需重试」。确认继续？`,
      '重启全量同步',
      {
        cancelButtonText: '取消',
        confirmButtonText: '确认重启',
        type: 'warning',
      },
    );
    return true;
  } catch {
    return false;
  }
}

/** 清理缓存的确认（原版 `confirmCacheEvict*`）。 */
async function confirmCacheEvict(actionText: string): Promise<boolean> {
  try {
    await ElMessageBox.confirm(
      `将执行「${actionText}」：清理后立即生效且没有撤销入口；菜单 / 权限类缓存的变更需要页面重新加载后才能看到最新结果。确认继续？`,
      '清理缓存',
      {
        cancelButtonText: '取消',
        confirmButtonText: '确认清理',
        type: 'warning',
      },
    );
    return true;
  } catch {
    return false;
  }
}

/** 集群行动作（原版 `G`）。 */
async function onClusterAction(kind: string, clusterId: string) {
  if (kind === 'cluster-sync-restart' && !(await confirmClusterSyncRestart())) {
    return;
  }
  runningClusterId.value = clusterId;
  runningAction.value = kind;
  try {
    const result: any = await runDiagnosticsAction({ action: kind, clusterId });
    if (result?.success) {
      if (kind === 'cluster-ping') {
        await ElMessageBox.alert(result?.message || '已生效', '检测连通性', {
          confirmButtonText: '确定',
        });
      } else if (result?.data?.nothingToDo) {
        ElMessage.info(
          '该集群当前没有需要重试的同步任务：所有资源都在正常同步，缓存保持原样。',
        );
      } else {
        ElMessage.success(result?.message || '已生效');
      }
      await load();
    } else {
      ElMessage.error(result?.message || '执行修复');
    }
  } catch (error: any) {
    ElMessage.error(String(error?.message ?? error));
  } finally {
    runningClusterId.value = '';
    runningAction.value = '';
  }
}

/** 问题内动作（原版 `Z`）。 */
async function onFindingFix(finding: DiagnosticsFinding) {
  const kind = String(finding.action?.kind ?? '');
  if (!kind) {
    return;
  }
  // navigate ⇒ 走前端路由（原版用 router.push，不是整页跳转）
  if (kind === 'navigate') {
    const path = String(finding.action?.params?.path ?? '');
    if (path) {
      await router.push(path);
    }
    return;
  }
  if (
    kind === 'cluster-sync-restart' &&
    !(await confirmClusterSyncRestart(
      String(finding.evidence?.clusterName ?? ''),
      String(finding.evidence?.clusterUid ?? ''),
    ))
  ) {
    return;
  }
  if (
    kind === 'cache-evict' &&
    !(await confirmCacheEvict(findingActionText(finding)))
  ) {
    return;
  }
  runningFindingId.value = `${finding.id}:${String(finding.evidence?.clusterUid ?? '')}`;
  try {
    const body: any = { action: kind, ...finding.action?.params };
    const result: any = await runDiagnosticsAction(body);
    if (result?.success) {
      if (kind === 'cluster-sync-restart' && result?.data?.nothingToDo) {
        ElMessage.info(
          '该集群当前没有需要重试的同步任务：所有资源都在正常同步，缓存保持原样。',
        );
      } else {
        ElMessage.success(result?.message || '已生效');
      }
      if (kind === 'cache-evict') {
        ElMessage.info(
          result?.scope === 'shared'
            ? '本次清理已对所有实例生效（共享缓存）。'
            : '本次清理只影响当前实例（本地缓存）。多副本部署请设置 KUBOARD_CACHE_PROVIDER=redis 以全实例生效。',
        );
      }
      await load();
    } else {
      ElMessage.error(result?.message || '执行修复');
    }
  } catch (error: any) {
    ElMessage.error(String(error?.message ?? error));
  } finally {
    runningFindingId.value = '';
  }
}

onMounted(load);
onUnmounted(stopTimer);
</script>

<template>
  <div v-loading="loading" class="kb-page health-page">
    <div class="kb-page__title-row width-full flx-justify-between">
      <div class="kb-page__title-left">
        <i class="el-icon kb-page-title-icon">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
            <path
              fill="currentColor"
              d="M192 256a64 64 0 0 0-64 64v448a64 64 0 0 0 64 64h640a64 64 0 0 0 64-64V320a64 64 0 0 0-64-64zm0-64h640a128 128 0 0 1 128 128v448a128 128 0 0 1-128 128H192A128 128 0 0 1 64 768V320a128 128 0 0 1 128-128"
            />
            <path
              fill="currentColor"
              d="M544 512h96a32 32 0 0 1 0 64h-96v96a32 32 0 0 1-64 0v-96h-96a32 32 0 0 1 0-64h96v-96a32 32 0 0 1 64 0zM352 128v64h320v-64zm-32-64h384a32 32 0 0 1 32 32v128a32 32 0 0 1-32 32H320a32 32 0 0 1-32-32V96a32 32 0 0 1 32-32"
            />
          </svg>
        </i>
        <span class="kb-page__title sle">平台健康诊断</span>
      </div>
      <div class="kb-page__buttons">
        <el-button circle data-testid="kb-page-refresh" @click="load">
          <AuthIcon name="refresh" :size="14" />
        </el-button>
        <el-select
          class="health-auto-refresh"
          :model-value="autoRefresh"
          placeholder="自动刷新"
          title="自动刷新"
          @change="onAutoRefreshChange"
        >
          <el-option
            v-for="option in AUTO_REFRESH_OPTIONS"
            :key="option.value"
            :label="option.label"
            :value="option.value"
          />
        </el-select>
      </div>
    </div>

    <!-- ① 综合评分 -->
    <el-card class="health-section" shadow="never">
      <template #header>综合评分</template>
      <div class="health-score">
        <div class="health-score__ring">
          <svg
            aria-hidden="true"
            class="health-score__svg"
            viewBox="0 0 120 120"
          >
            <circle class="health-score__track" cx="60" cy="60" r="52" />
            <circle
              class="health-score__value"
              :class="[`health-score__value--${overallTone}`]"
              :stroke-dasharray="RING_LENGTH"
              :stroke-dashoffset="ringOffset"
              cx="60"
              cy="60"
              r="52"
            />
          </svg>
          <div class="health-score__center">
            <span class="health-score__number">{{ scores.overall }}</span>
            <span class="health-score__caption">综合评分</span>
          </div>
        </div>
        <div class="health-score__dimensions">
          <div
            v-for="dimension in scores.dimensions"
            :key="dimension.id"
            class="dimension"
          >
            <div class="dimension__head">
              <span class="dimension__label">{{
                dimension.id === 'availability'
                  ? '可用性'
                  : dimension.id === 'sync'
                    ? '同步'
                    : dimension.id === 'proxy'
                      ? '代理'
                      : '安全'
              }}</span>
              <span class="dimension__score">{{ dimension.score }}</span>
            </div>
            <span class="dimension__track">
              <span
                class="dimension__fill"
                :class="[`dimension__fill--${diagScoreTone(dimension.score)}`]"
                :style="{ width: `${dimension.score}%` }"
              ></span>
            </span>
          </div>
          <p class="health-score__hint">{{ DIAG_SCORE_FORMULA }}</p>
          <p v-if="scores.unscoredFindingCount > 0" class="health-score__hint">
            {{ diagScoreUnscored(scores.unscoredFindingCount) }}
          </p>
        </div>
      </div>
    </el-card>

    <!-- ② 问题检测 -->
    <el-card class="health-section" shadow="never">
      <template #header>
        <div class="kb-header">
          <div class="kb-header__title">问题检测</div>
          <div class="kb-header__extra">
            <span class="health-section__extra"
              >共 {{ findings.length }} 项问题</span
            >
          </div>
        </div>
      </template>
      <FindingList
        :findings="findings"
        :running-id="runningFindingId"
        @fix="onFindingFix"
      />
    </el-card>

    <!-- ③ 平台自身 -->
    <el-card class="health-section" shadow="never">
      <template #header>平台自身</template>
      <el-descriptions :column="2" border>
        <el-descriptions-item label="后端版本">
          {{ platform.version || '-' }}
        </el-descriptions-item>
        <el-descriptions-item label="已运行">{{ UPTIME }}</el-descriptions-item>
        <el-descriptions-item label="缓存提供者">
          {{ platform.cacheProvider || '-' }}
        </el-descriptions-item>
        <el-descriptions-item label="调度 leader">
          {{ SCHEDULER_LEADER }}
        </el-descriptions-item>
        <el-descriptions-item label="JVM 堆内存（已用 / 上限）">
          {{ JVM_HEAP }}
        </el-descriptions-item>
        <el-descriptions-item label="线程数 / 处理器数">
          {{ JVM_THREADS }}
        </el-descriptions-item>
        <el-descriptions-item label="数据库">
          {{ database.driver || '-' }}
        </el-descriptions-item>
        <el-descriptions-item label="连接池（活跃 / 空闲 / 上限 / 等待）">
          {{ DB_POOL }}
        </el-descriptions-item>
        <el-descriptions-item label="SSE 连接（订阅）">
          {{ SSE_CONNECTIONS }}
        </el-descriptions-item>
        <el-descriptions-item label="WebSocket 连接">
          {{ WEBSOCKET_CONNECTIONS }}
        </el-descriptions-item>
        <el-descriptions-item label="审计写入（累计 / 近 1 分钟）">
          {{ AUDIT_WRITES }}
        </el-descriptions-item>
        <el-descriptions-item label="快照时间">
          {{ SNAPSHOT_TIME }}
        </el-descriptions-item>
      </el-descriptions>
    </el-card>

    <!-- ④ 反向代理 -->
    <el-card class="health-section" shadow="never">
      <template #header>
        <div class="kb-header">
          <div class="kb-header__title">反向代理</div>
          <div class="kb-header__extra">
            <span class="health-section__extra"
              >终端与日志依赖 WebSocket，反向代理配置错误是最常见的故障源</span
            >
          </div>
        </div>
      </template>
      <ProxyProbePanel :diagnostics="diagnostics" @probed="load" />
    </el-card>

    <!-- ⑤ 请求长度预算 -->
    <el-card class="health-section" shadow="never">
      <template #header>
        <div class="kb-header">
          <div class="kb-header__title">请求长度预算</div>
          <div class="kb-header__extra">
            <span class="health-section__extra"
              >多选名称空间时，请求行过长会让列表请求发不出去</span
            >
          </div>
        </div>
      </template>
      <RequestSizePanel
        :formula="(diagnostics as any)?.requestSizeFormula"
        :max-request-header-bytes="(diagnostics as any)?.maxRequestHeaderBytes"
        :probe="(diagnostics as any)?.requestSizeProbe"
        @probed="load"
      />
    </el-card>

    <!-- ⑥ 容器文件传输自检 -->
    <el-card class="health-section" shadow="never">
      <template #header>
        <div class="kb-header">
          <div class="kb-header__title">容器文件传输自检</div>
          <div class="kb-header__extra">
            <span class="health-section__extra"
              >用户反馈「上传文件不能用」时先跑一次：判断是镜像缺
              dd、目录不可写，还是集群 exec 通道不稳定</span
            >
          </div>
        </div>
      </template>
      <ContainerTransferPanel :clusters="diagnostics?.clusters ?? []" />
    </el-card>

    <!-- ⑦ 集群 -->
    <el-card class="health-section" shadow="never">
      <template #header>集群</template>
      <ClusterTable
        :clusters="diagnostics?.clusters ?? []"
        :loading="loading"
        :running-action="runningAction"
        :running-cluster-id="runningClusterId"
        @action="onClusterAction"
      />
    </el-card>

    <!-- ⑧ 缓存资源 -->
    <el-card class="health-section" shadow="never">
      <template #header>缓存资源</template>
      <CacheResourceTable
        :cache-resources="(diagnostics as any)?.cacheResources ?? []"
        :clusters="diagnostics?.clusters ?? []"
        :loading="loading"
      />
    </el-card>

    <!-- ⑨ 常见问题 -->
    <el-card class="health-section" shadow="never">
      <template #header>常见问题</template>
      <p class="health-section__intro">
        以下问题在团队自用场景下最常出现，处理方式均已内置到本页的「一键修复」中。
      </p>
      <ElCollapse>
        <ElCollapseItem v-for="item in FAQ_ITEMS" :key="item.symptom">
          <template #title>
            <span>{{ item.symptom }}</span>
          </template>
          <div class="health-faq">
            <div class="health-faq__row">
              <span class="health-faq__label">成因</span>
              <span>{{ item.cause }}</span>
            </div>
            <div class="health-faq__row">
              <span class="health-faq__label">处理</span>
              <span>{{ item.fix }}</span>
            </div>
          </div>
        </ElCollapseItem>
      </ElCollapse>
    </el-card>
  </div>
</template>

<style scoped>
.kb-page {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 24px 20px;
}

.health-page {
  --health-card-border: var(--kb-color-border-light);
  --health-card-shadow:
    0 1px 2px rgb(16 24 40 / 5%), inset 0 1px 0 rgb(255 255 255 / 60%);
}

:global(html.dark .health-page) {
  --health-card-border: var(--kb-color-border);
  --health-card-shadow:
    0 1px 2px rgb(0 0 0 / 50%), inset 0 1px 0 rgb(255 255 255 / 6%);
}

.kb-page__title-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  height: 32px;
}

.kb-page__title-left {
  display: flex;
  align-items: center;
}

.kb-page-title-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  margin-right: 8px;
  font-size: 16px;
  color: var(--kb-current-primary-text);
}

.kb-page__title {
  margin-right: 12px;
  font-size: 20px;
  font-weight: 600;
  line-height: 25px;
  color: var(--kb-current-primary-text);
}

.kb-page__buttons {
  display: flex;
  gap: 4px;
  align-items: center;
}

.health-auto-refresh {
  width: 140px;
  margin-left: 8px;
}

.health-auto-refresh :deep(.el-select__placeholder) {
  color: var(--el-text-color-regular);
}

.health-section.el-card {
  padding: 16px;
  border: 1px solid var(--health-card-border);
  border-radius: 12px;
  box-shadow: var(--health-card-shadow);
}

.health-section :deep(.el-card__header) {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 22px;
  padding: 0;
  margin-bottom: 16px;
  font-size: 16px;
  font-weight: 700;
  line-height: 22px;
  color: var(--kb-color-text-primary);
  border-bottom: none;
}

.health-section :deep(.el-card__body) {
  padding: 0;
}

.kb-header {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: space-between;
}

.kb-header__title {
  font-size: 16px;
  font-weight: 700;
  color: var(--kb-color-text-primary);
}

.kb-header__extra {
  font-size: 14px;
  font-weight: 400;
  line-height: normal;
  color: var(--kb-color-text-primary);
}

.health-section__extra {
  font-size: 13px;
  font-weight: 400;
  line-height: normal;
  color: var(--kb-color-text-secondary);
}

.health-score {
  display: grid;
  grid-template-columns: 160px 1fr;
  gap: 20px;
  align-items: center;
}

.health-score__ring {
  position: relative;
  width: 140px;
  height: 140px;
}

.health-score__svg {
  width: 140px;
  height: 140px;
  transform: rotate(-90deg);
}

.health-score__track {
  fill: none;
  stroke: var(--kb-color-bg-inset);
  stroke-width: 10;
}

.health-score__value {
  fill: none;
  stroke-width: 10;
  stroke-linecap: round;
  transition: stroke-dashoffset 0.3s ease;
}

.health-score__value--success {
  stroke: var(--el-color-success);
}

.health-score__value--warning {
  stroke: var(--el-color-warning);
}

.health-score__value--danger {
  stroke: var(--el-color-danger);
}

.health-score__center {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
  align-items: center;
  justify-content: center;
}

.health-score__number {
  font-size: 32px;
  font-weight: 600;
  line-height: 40px;
}

.health-score__caption {
  font-size: 12px;
  color: var(--kb-color-text-secondary);
}

.health-score__dimensions {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.dimension {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.dimension__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  font-size: 13px;
  line-height: normal;
  color: var(--kb-color-text-regular);
}

.dimension__label {
  font-size: 13px;
  line-height: normal;
  color: var(--kb-color-text-regular);
}

.dimension__score {
  font-size: 13px;
  font-weight: 500;
  line-height: normal;
  color: var(--kb-color-text-regular);
}

.dimension__track {
  display: block;
  height: 6px;
  overflow: hidden;
  background: var(--kb-color-bg-inset);
  border-radius: 9999px;
}

.dimension__fill {
  display: block;
  height: 100%;
  border-radius: 9999px;
}

.dimension__fill--success {
  background: var(--el-color-success);
}

.dimension__fill--warning {
  background: var(--el-color-warning);
}

.dimension__fill--danger {
  background: var(--el-color-danger);
}

.health-score__hint {
  margin: 0;
  font-size: 12px;
  line-height: 18px;
  color: var(--kb-color-text-secondary);
}

.health-section__intro {
  margin: 0 0 8px;
  font-size: 13px;
  color: var(--kb-color-text-secondary);
}

.health-faq {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.health-faq__row {
  display: flex;
  gap: 8px;
  margin: 0;
  font-size: 13px;
  line-height: 19.5px;
  color: var(--kb-color-text-primary);
}

.health-faq__label {
  flex: none;
  color: var(--kb-color-text-regular);
}
</style>
