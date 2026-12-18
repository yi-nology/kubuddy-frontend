<script setup lang="ts">
/**
 * Kubernetes CPU / 内存监控面板（复刻原版 MetricsPanel-P7Qekb0Z.js）。
 *
 * 三种视图：
 *   1. 首屏探测中（loading && firstLoad）⇒ 占位 loading 块；
 *   2. 已解析数据源（resolvedSource 非 null）⇒ 两张曲线卡 + 提示条；
 *   3. 尚未解析（resolvedSource === null）⇒ Prometheus / metrics-scraper 两个探测页签。
 *
 * 已知偏差（交付要求，原版行为不同）：
 *   原版「安装 metrics-scraper」按钮会弹出内嵌 YAML 清单安装器
 *   （MetricsScraperInstall-BgX_rM9n.js）。复刻端没有这个安装器 ⇒
 *   改为新窗口打开该集群的 addons 页：/cluster/clusters/<cid>?tab=addons。
 *   （Prometheus 安装按钮在原版里本来就是打开 addons 页，此处一致。）
 */
import type { MetricsStatus, MetricsTargetType } from '#/constants/metrics';

import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';

import {
  CircleX,
  Download,
  Info,
  LoaderCircle,
  RotateCw,
} from '@kubuddy/icons';

import { useMetricsPanel } from '#/composables/useMetricsPanel';
import {
  METRICS_HELP_URL,
  METRICS_TEXT,
  statusDotClass,
} from '#/constants/metrics';

import MetricsSeriesChart from './MetricsSeriesChart.vue';
import MetricsSourceHint from './MetricsSourceHint.vue';

defineOptions({ name: 'MetricsPanel' });

const props = defineProps<{
  clusterId: string;
  targetName: string;
  targetNamespace: string;
  targetType: MetricsTargetType;
}>();

const router = useRouter();

const panel = useMetricsPanel(() => ({
  clusterId: props.clusterId,
  namespace: props.targetNamespace,
  targetName: props.targetName,
  targetType: props.targetType,
}));

/** 未解析时默认停在 Prometheus 页签（原版 ref('prometheus')）。 */
const activeTab = ref('prometheus');

/** 数据源标签（原版 v computed）。 */
const sourceLabel = computed(() => {
  if (panel.resolvedSource.value === 'prometheus') {
    return METRICS_TEXT.metricsSourcePrometheus;
  }
  if (panel.msFlavor.value === 'metrics-scraper') {
    return METRICS_TEXT.metricsSourceMetricsScraper;
  }
  return METRICS_TEXT.metricsSourceMetricsServer;
});

/** metrics-server 实时点没有服务端历史 ⇒ 标签用 info，其余 success。 */
const tagType = computed(() =>
  panel.resolvedSource.value === 'prometheus' ||
  panel.msFlavor.value === 'metrics-scraper'
    ? 'success'
    : 'info',
);

/** 当前生效序列：Prometheus 优先，否则 metrics-server 样本环。 */
const cpuSeries = computed(() =>
  panel.resolvedSource.value === 'prometheus'
    ? panel.promCpuSeries.value
    : panel.msCpuSeries.value,
);

const memSeries = computed(() =>
  panel.resolvedSource.value === 'prometheus'
    ? panel.promMemSeries.value
    : panel.msMemSeries.value,
);

function dotClass(status: MetricsStatus): string {
  return statusDotClass(status);
}

/**
 * 打开集群 addons 页（原版 `R`：router.resolve + window.open(_blank)）。
 * 同时用于 Prometheus 与 metrics-scraper 的安装按钮（后者见文件头偏差说明）。
 */
function openAddons() {
  const { href } = router.resolve({
    path: `/cluster/clusters/${props.clusterId}`,
    query: { tab: 'addons' },
  });
  window.open(href, '_blank');
}
</script>

<template>
  <div class="metrics-panel">
    <div
      v-if="panel.loading.value && panel.firstLoad.value"
      v-loading="true"
      class="metrics-panel-loading"
    ></div>
    <template v-else>
      <template v-if="panel.resolvedSource.value">
        <div class="metrics-panel-charts">
          <div class="metrics-panel-chart">
            <div class="metrics-panel-chart-label">
              <el-tooltip
                :content="
                  panel.resolvedSource.value === 'prometheus'
                    ? ''
                    : METRICS_TEXT.metricsRealtimeTip
                "
                :disabled="panel.resolvedSource.value === 'prometheus'"
                placement="top"
              >
                <el-tag :type="tagType" effect="plain" size="small">
                  {{ sourceLabel }}
                </el-tag>
              </el-tooltip>
              <span>{{ METRICS_TEXT.metricsScraperCpu }}</span>
            </div>
            <div class="metrics-panel-chart-body">
              <MetricsSeriesChart
                v-if="cpuSeries.length > 0"
                kind="cpu"
                :series="cpuSeries"
              />
              <div v-else class="metrics-panel-chart-empty">
                {{ METRICS_TEXT.metricsNoData }}
              </div>
            </div>
          </div>

          <div class="metrics-panel-chart">
            <div class="metrics-panel-chart-label">
              <el-tooltip
                :content="
                  panel.resolvedSource.value === 'prometheus'
                    ? ''
                    : METRICS_TEXT.metricsRealtimeTip
                "
                :disabled="panel.resolvedSource.value === 'prometheus'"
                placement="top"
              >
                <el-tag :type="tagType" effect="plain" size="small">
                  {{ sourceLabel }}
                </el-tag>
              </el-tooltip>
              <span>{{ METRICS_TEXT.metricsScraperMemory }}</span>
            </div>
            <div class="metrics-panel-chart-body">
              <MetricsSeriesChart
                v-if="memSeries.length > 0"
                kind="memory"
                :series="memSeries"
              />
              <div v-else class="metrics-panel-chart-empty">
                {{ METRICS_TEXT.metricsNoData }}
              </div>
            </div>
          </div>
        </div>

        <MetricsSourceHint
          :flavor="panel.msFlavor.value"
          @install-prometheus="openAddons"
          @install-scraper="openAddons"
        />
      </template>

      <el-tabs
        v-else-if="panel.resolvedSource.value === null"
        v-model="activeTab"
        class="metrics-panel-tabs"
        type="card"
      >
        <el-tab-pane name="prometheus">
          <template #label>
            <span class="metrics-panel-tab-label">
              {{ METRICS_TEXT.metricsSourcePrometheus }}
              <span
                class="metrics-panel-status-dot"
                :class="[dotClass(panel.promStatus.value)]"
              ></span>
            </span>
          </template>

          <div
            v-if="panel.promStatus.value === 'unavailable'"
            class="metrics-panel-guide"
          >
            <div class="metrics-panel-guide-title">
              <el-icon><Info /></el-icon>
              <span>
                {{ METRICS_TEXT.metricsSourcePrometheus }} ·
                {{ METRICS_TEXT.metricsStatusNotInstalled }}
              </span>
            </div>
            <div class="metrics-panel-guide-desc">
              {{ METRICS_TEXT.metricsPromDesc }}
            </div>
            <div class="metrics-panel-guide-actions">
              <el-button plain size="small" type="primary" @click="openAddons">
                <Download class="btn-icon" :size="14" />
                {{ METRICS_TEXT.metricsInstallProm }}
              </el-button>
            </div>
          </div>

          <div
            v-else-if="panel.promStatus.value === 'error'"
            class="metrics-panel-guide metrics-panel-guide--error"
          >
            <div class="metrics-panel-guide-title">
              <el-icon><CircleX /></el-icon>
              <span>{{ METRICS_TEXT.metricsStatusError }}</span>
            </div>
            <div class="metrics-panel-guide-desc">
              {{ panel.promError.value || METRICS_TEXT.metricsErrorHint }}
            </div>
            <div class="metrics-panel-guide-actions">
              <el-button text size="small" @click="panel.refresh(true)">
                <RotateCw class="btn-icon" :size="14" />
                {{ METRICS_TEXT.metricsRefresh }}
              </el-button>
              <a
                class="metrics-panel-help"
                :href="METRICS_HELP_URL"
                rel="noopener noreferrer"
                target="_blank"
              >
                {{ METRICS_TEXT.metricsHelpLink }}
              </a>
            </div>
          </div>

          <div
            v-else-if="panel.promStatus.value === 'probing'"
            class="metrics-panel-probing"
          >
            <el-icon class="is-loading"><LoaderCircle /></el-icon>
            <span>{{ METRICS_TEXT.metricsStatusProbing }}</span>
          </div>
        </el-tab-pane>

        <el-tab-pane name="metrics-server">
          <template #label>
            <span class="metrics-panel-tab-label">
              {{ METRICS_TEXT.metricsSourceMetricsScraper }}
              <span
                class="metrics-panel-status-dot"
                :class="[dotClass(panel.msStatus.value)]"
              ></span>
            </span>
          </template>

          <div
            v-if="panel.msStatus.value === 'unavailable'"
            class="metrics-panel-guide"
          >
            <div class="metrics-panel-guide-title">
              <el-icon><Info /></el-icon>
              <span>
                {{ METRICS_TEXT.metricsSourceMetricsScraper }} ·
                {{ METRICS_TEXT.metricsStatusNotInstalled }}
              </span>
            </div>
            <div class="metrics-panel-guide-desc">
              {{ METRICS_TEXT.metricsMsDesc }}
            </div>
            <div class="metrics-panel-guide-actions">
              <el-button plain size="small" type="primary" @click="openAddons">
                <Download class="btn-icon" :size="14" />
                {{ METRICS_TEXT.metricsInstallMs }}
              </el-button>
            </div>
          </div>

          <div
            v-else-if="panel.msStatus.value === 'error'"
            class="metrics-panel-guide metrics-panel-guide--error"
          >
            <div class="metrics-panel-guide-title">
              <el-icon><CircleX /></el-icon>
              <span>
                {{ METRICS_TEXT.metricsSourceMetricsScraper }} ·
                {{ METRICS_TEXT.metricsStatusError }}
              </span>
            </div>
            <div class="metrics-panel-guide-desc">
              {{ panel.msError.value || METRICS_TEXT.metricsErrorHint }}
            </div>
            <div class="metrics-panel-guide-desc">
              {{ METRICS_TEXT.metricsErrInstallHint }}
            </div>
            <div class="metrics-panel-guide-actions">
              <el-button plain size="small" type="primary" @click="openAddons">
                <Download class="btn-icon" :size="14" />
                {{ METRICS_TEXT.metricsInstallMs }}
              </el-button>
              <el-button text size="small" @click="panel.refresh(true)">
                <RotateCw class="btn-icon" :size="14" />
                {{ METRICS_TEXT.metricsRefresh }}
              </el-button>
              <a
                class="metrics-panel-help"
                :href="METRICS_HELP_URL"
                rel="noopener noreferrer"
                target="_blank"
              >
                {{ METRICS_TEXT.metricsHelpLink }}
              </a>
            </div>
          </div>

          <div
            v-else-if="panel.msStatus.value === 'probing'"
            class="metrics-panel-probing"
          >
            <el-icon class="is-loading"><LoaderCircle /></el-icon>
            <span>{{ METRICS_TEXT.metricsStatusProbing }}</span>
          </div>
        </el-tab-pane>
      </el-tabs>
    </template>
  </div>
</template>

<style scoped>
/*
 * 原版实测（30895，2026-12-18，STS 详情 `.metrics-panel`）：
 *   面板 566×144；`.metrics-panel-charts` 横排、gap 8px；
 *   每张图 279×144（无边框、无底色、无内边距）：标签行 20px + 4px + 画布 120px；
 *   标签行字号 11px、颜色 rgb(107,114,128)、gap 4px。
 */
.metrics-panel {
  margin-bottom: 0;
}

.metrics-panel-loading {
  min-height: 120px;
}

.metrics-panel-charts {
  display: flex;
  flex-direction: row;
  gap: 8px;
}

.metrics-panel-chart {
  flex: 1 1 0;
  min-width: 0;
  padding: 0;
}

.metrics-panel-chart-label {
  display: flex;
  gap: 4px;
  align-items: center;
  height: 20px;
  margin-bottom: 4px;
  font-size: 11px;
  line-height: 20px;
  color: var(--el-text-color-secondary);
}

.metrics-panel-chart-body {
  height: 120px;
}

.metrics-panel-chart-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 120px;
  font-size: 11px;
  color: var(--el-text-color-secondary);
}

.metrics-panel-tab-label {
  display: inline-flex;
  gap: 6px;
  align-items: center;
}

.metrics-panel-status-dot {
  display: inline-block;
  width: 6px;
  height: 6px;
  background: var(--el-text-color-disabled);
  border-radius: 50%;
}

.metrics-panel-status-dot--ok {
  background: var(--el-color-success);
}

.metrics-panel-status-dot--empty {
  background: var(--el-color-warning);
}

.metrics-panel-status-dot--none {
  background: var(--el-color-info);
}

.metrics-panel-status-dot--err {
  background: var(--el-color-danger);
}

.metrics-panel-status-dot--probing {
  background: var(--el-color-primary);
}

.metrics-panel-guide {
  padding: 12px;
}

.metrics-panel-guide--error .metrics-panel-guide-title {
  color: var(--el-color-danger);
}

.metrics-panel-guide-title {
  display: flex;
  gap: 6px;
  align-items: center;
  margin-bottom: 8px;
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.metrics-panel-guide-desc {
  margin-bottom: 8px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
}

.metrics-panel-guide-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.metrics-panel-help {
  font-size: 12px;
  color: var(--el-color-primary);
  text-decoration: none;
}

.metrics-panel-help:hover {
  text-decoration: underline;
}

.metrics-panel-probing {
  display: flex;
  gap: 8px;
  align-items: center;
  padding: 12px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.btn-icon {
  margin-right: 4px;
}
</style>
