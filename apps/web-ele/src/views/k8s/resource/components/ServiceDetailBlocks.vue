<script setup lang="ts">
/**
 * Service 详情页的三块内容（原版 ServiceOverviewCard / ServiceDetails /
 * ServiceBackendsTable）。
 *
 * 结构、文案、顺序全部取自 43 原版实测（2026-12-17，30895 DOM）：
 *   · 顺序：元信息 → 事件 → 服务概览卡（.card.svc-overview）→
 *     端口表（.service-details__section）→ 后端地址（.card.svc-backends）。
 *   · 四类 Service 的差异（ClusterIP / NodePort / LoadBalancer / ExternalName）
 *     由 serviceDetail.ts 的纯函数给出。
 */
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';

import { copyText } from '#/utils/clipboard';

import {
  accessHintRows,
  advancedEntries,
  backendCounts,
  endpointBadge,
  isHeadless,
  NO_BACKEND_TEXT,
  NO_SELECTOR_TEXT,
  selectorEntries,
  serviceBackendRows,
  serviceDnsName,
  servicePortRows,
  serviceTypeMeta,
  serviceTypeOf,
} from '../serviceDetail';
import KbEmptyState from './KbEmptyState.vue';

const props = defineProps<{
  /** 集群 id（后端地址里容器组跳转用）。 */
  clusterId: string;
  /** endpoints 对象（可能为 null）。 */
  endpoints: any;
  /** Service 对象。 */
  svc: any;
}>();

const emit = defineEmits<{
  /** 端口行的「代理」按钮（带上该行的服务端口）。 */
  proxy: [number];
}>();

const router = useRouter();

const type = computed(() => serviceTypeOf(props.svc));
const meta = computed(() => serviceTypeMeta(props.svc));
const dns = computed(() => serviceDnsName(props.svc));
const name = computed(() => String(props.svc?.metadata?.name ?? ''));
const ns = computed(() => String(props.svc?.metadata?.namespace ?? ''));
const selector = computed(() => selectorEntries(props.svc));
const headless = computed(() => isHeadless(props.svc));
const externalName = computed(() =>
  String(props.svc?.spec?.externalName ?? ''),
);
const clusterIP = computed(() => String(props.svc?.spec?.clusterIP ?? ''));
/** 原版只给非 ExternalName 的 Service 画端口/后端表（ExternalName 只有概览 + 端口表）。 */
const isExternalName = computed(() => type.value === 'ExternalName');

const rows = computed(() => serviceBackendRows(props.endpoints));
const counts = computed(() => backendCounts(rows.value));
const badge = computed(() => endpointBadge(rows.value));

/** 后端地址筛选（全部 / 就绪 / 未就绪）。 */
const filter = ref<'all' | 'notReady' | 'ready'>('all');
const shownRows = computed(() => {
  if (filter.value === 'ready') return rows.value.filter((r) => r.ready);
  if (filter.value === 'notReady') return rows.value.filter((r) => !r.ready);
  return rows.value;
});

/** 端口表行（targetPort 用 endpoints 解析命名端口）。 */
const portRows = computed(() => servicePortRows(props.svc, props.endpoints));

/** 高级配置（折叠，默认收起 —— 原版实测 aria-expanded=false）。 */
const advanced = computed(() => advancedEntries(props.svc));
const advancedOpen = ref<string[]>([]);

/** 每行的「访问提示」弹层内容。 */
function hintRows(row: (typeof portRows.value)[number]) {
  return accessHintRows(props.svc, row);
}

/** 容器组跳转（后端地址里的按钮）。 */
function openPod(pod: string, podNamespace: string) {
  if (!pod) return;
  const target = podNamespace || ns.value;
  void router
    .push(
      `/k8s/${encodeURIComponent(props.clusterId)}/api/v1/namespaces/${encodeURIComponent(
        target,
      )}/pods/${encodeURIComponent(pod)}`,
    )
    .catch(() => undefined);
}
</script>

<template>
  <!-- 服务概览卡（原版 .card.svc-overview / data-testid=service-overview） -->
  <div v-if="svc" class="card svc-overview" data-testid="service-overview">
    <div class="svc-overview__head">
      <div class="svc-overview__identity">
        <el-tag :type="meta.tone as any" size="small">{{ type }}</el-tag>
        <span class="svc-overview__desc">{{ meta.desc }}</span>
      </div>
      <div v-if="!isExternalName" class="svc-overview__status">
        <span
          class="kb-status-pill kb-status-pill--sm"
          :class="`kb-status-pill--${badge.tone}`"
        >
          <span class="kb-status-pill__dot" aria-hidden="true"></span>
          <span class="svc-overview__endpoint-text">{{ badge.text }}</span>
        </span>
      </div>
    </div>

    <div class="svc-overview__grid">
      <!-- 集群 IP（ExternalName 没有） -->
      <div v-if="!isExternalName" class="svc-overview__field">
        <span class="svc-overview__label">集群 IP</span>
        <span class="svc-overview__value">
          <span class="text-mono">{{ clusterIP || '-' }}</span>
          <span v-if="headless" class="svc-overview__hint">
            Headless Service（clusterIP: None），DNS 直接解析到后端地址。
          </span>
        </span>
      </div>

      <!-- 外部名称（仅 ExternalName） -->
      <div v-if="isExternalName" class="svc-overview__field">
        <span class="svc-overview__label">外部名称</span>
        <span class="svc-overview__value">
          <span class="text-mono">{{ externalName }}</span>
        </span>
      </div>

      <!-- 集群内 DNS（ExternalName 没有） -->
      <div v-if="!isExternalName" class="svc-overview__field">
        <span class="svc-overview__label">集群内 DNS</span>
        <span class="svc-overview__value">
          <span class="text-mono">{{ dns }}</span>
          <el-button type="primary" text size="small" @click="copyText(dns)">
            复制
          </el-button>
          <span class="svc-overview__hint">
            同一名称空间使用 {{ name }}；其他名称空间使用 {{ dns }}。
          </span>
        </span>
      </div>

      <!-- 选择器 -->
      <div class="svc-overview__field">
        <span class="svc-overview__label">选择器</span>
        <span class="svc-overview__value">
          <template v-if="selector.length > 0">
            <el-tag
              v-for="one in selector"
              :key="one.key"
              type="info"
              size="small"
              class="svc-overview__chip text-mono"
            >
              {{ one.text }}
            </el-tag>
          </template>
          <span v-else class="svc-overview__muted">{{ NO_SELECTOR_TEXT }}</span>
        </span>
      </div>

      <p v-if="!isExternalName" class="svc-overview__note">
        集群 IP 由 apiserver 分配，创建后不可修改。
      </p>

      <!-- 高级配置（默认收起） -->
      <el-collapse v-model="advancedOpen" class="svc-overview__advanced">
        <el-collapse-item title="高级配置" name="advanced">
          <el-descriptions size="small" :column="2" border>
            <el-descriptions-item
              v-for="one in advanced"
              :key="one.label"
              :label="one.label"
            >
              <span :class="{ 'text-mono': one.mono }">{{
                one.value || '-'
              }}</span>
            </el-descriptions-item>
          </el-descriptions>
        </el-collapse-item>
      </el-collapse>
    </div>
  </div>

  <!-- 端口表（原版 .service-details__section） -->
  <div
    v-if="portRows.length > 0"
    class="card service-details__section"
    data-testid="service-ports"
  >
    <span class="service-details__section-title">端口</span>
    <el-table :data="portRows" border size="small">
      <el-table-column label="名称" width="180">
        <template #default="{ row }">
          <span class="text-mono">{{ row.name }}</span>
        </template>
      </el-table-column>
      <el-table-column label="协议" width="90">
        <template #default="{ row }">
          <span class="text-mono">{{ row.protocol }}</span>
        </template>
      </el-table-column>
      <el-table-column label="服务端口" width="120">
        <template #default="{ row }">
          <span class="text-mono">{{ row.port }}</span>
        </template>
      </el-table-column>
      <el-table-column label="目标端口">
        <template #default="{ row }">
          <span class="text-mono">{{ row.targetPort }}</span>
          <span
            v-if="row.targetPortResolved !== null"
            class="service-details__muted"
          >
            → {{ row.targetPortResolved }}
          </span>
          <el-tooltip
            v-if="row.targetTooltip"
            :content="row.targetTooltip"
            placement="top"
          >
            <el-icon class="kb-hint-icon" aria-hidden="true">
              <svg fill="currentColor" viewBox="0 0 1024 1024">
                <path
                  d="M512 64a448 448 0 1 1 0 896 448 448 0 0 1 0-896m23.744 191.488c-52.096 0-92.928 14.784-123.2 44.352-30.976 29.568-45.76 70.4-45.76 122.496h80.256c0-29.568 5.632-52.8 17.6-68.992 13.376-19.712 35.2-28.864 66.176-28.864 23.936 0 42.944 6.336 56.32 19.712 12.672 13.376 19.712 31.68 19.712 54.912 0 16.896-6.336 29.568-19.712 37.312-12.672 8.448-39.424 17.6-79.552 28.864-28.864 8.448-49.28 22.528-60.544 40.832-11.264 19.008-16.896 44.352-16.896 77.44v17.6h80.256v-12.672c0-16.896 2.816-29.568 8.448-37.312 5.632-8.448 19.712-15.488 41.536-22.528 44.352-13.376 76.032-28.864 94.336-46.464 18.304-19.008 27.456-45.76 27.456-80.256 0-37.312-12.672-67.584-38.72-89.408-25.344-22.528-61.6-33.792-106.656-33.792m-29.568 349.184v95.04h95.04v-95.04z"
                />
              </svg>
            </el-icon>
          </el-tooltip>
        </template>
      </el-table-column>
      <el-table-column
        v-if="portRows.some((one) => one.withNodePort)"
        label="节点端口"
        width="110"
      >
        <template #default="{ row }">
          <span v-if="row.nodePort !== null" class="text-mono">
            {{ row.nodePort }}
          </span>
        </template>
      </el-table-column>
      <el-table-column v-if="!isExternalName" label="访问" width="160">
        <template #default="{ row }">
          <div class="service-details__actions">
            <el-button
              type="primary"
              size="small"
              class="kb-btn"
              @click="emit('proxy', row.port)"
            >
              代理
            </el-button>
            <el-popover trigger="click" placement="top-end" :width="460">
              <template #reference>
                <el-button size="small">访问提示</el-button>
              </template>
              <div class="service-details__access">
                <div
                  v-for="one in hintRows(row)"
                  :key="one.label"
                  class="service-details__access-row"
                >
                  <span class="service-details__access-label">{{
                    one.label
                  }}</span>
                  <span class="text-mono">{{ one.value }}</span>
                  <el-button
                    type="primary"
                    link
                    size="small"
                    @click="copyText(one.value)"
                  >
                    复制
                  </el-button>
                </div>
              </div>
            </el-popover>
          </div>
        </template>
      </el-table-column>
    </el-table>
  </div>

  <!-- 后端地址（原版 .card.svc-backends，ExternalName 没有） -->
  <div
    v-if="!isExternalName && svc"
    class="card svc-backends"
    data-testid="service-backends"
  >
    <div class="svc-backends__head">
      <span class="svc-backends__title">后端地址</span>
      <el-radio-group
        v-if="rows.length > 0"
        v-model="filter"
        size="small"
        class="svc-backends__filters"
      >
        <el-radio-button value="all">全部（{{ counts.all }}）</el-radio-button>
        <el-radio-button value="ready">
          就绪（{{ counts.ready }}）
        </el-radio-button>
        <el-radio-button value="notReady">
          未就绪（{{ counts.notReady }}）
        </el-radio-button>
      </el-radio-group>
    </div>

    <KbEmptyState
      v-if="rows.length === 0"
      compact
      :title="NO_BACKEND_TEXT"
      description=""
    />

    <el-table v-else :data="shownRows" border size="small">
      <el-table-column label="状态" width="100">
        <template #default="{ row }">
          <span
            class="kb-status-pill kb-status-pill--sm"
            :class="`kb-status-pill--${row.tone}`"
            data-testid="service-backend-status"
          >
            <span class="kb-status-pill__dot" aria-hidden="true"></span>
            {{ row.statusText }}
          </span>
        </template>
      </el-table-column>
      <el-table-column label="容器组">
        <template #default="{ row }">
          <el-button
            v-if="row.pod"
            type="primary"
            text
            size="small"
            class="text-mono"
            data-testid="service-backend-pod"
            @click="openPod(row.pod, row.podNamespace)"
          >
            {{ row.pod }}
          </el-button>
          <span v-else class="svc-backends__muted">-</span>
        </template>
      </el-table-column>
      <el-table-column label="IP">
        <template #default="{ row }">
          <div class="svc-backends__cell">
            <span class="text-mono" data-testid="service-backend-ip">{{
              row.ip
            }}</span>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="节点">
        <template #default="{ row }">
          <span class="text-mono" data-testid="service-backend-node">{{
            row.node
          }}</span>
        </template>
      </el-table-column>
      <el-table-column label="端口">
        <template #default="{ row }">
          <span class="text-mono" data-testid="service-backend-ports">{{
            row.ports
          }}</span>
        </template>
      </el-table-column>
    </el-table>
  </div>
</template>

<style scoped>
.card {
  padding: 16px;
  margin-top: 16px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 4px;
}

.text-mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}

/* ===== 服务概览卡 ===== */
.svc-overview__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}

.svc-overview__identity {
  display: flex;
  gap: 8px;
  align-items: center;
}

.svc-overview__desc {
  color: var(--el-text-color-secondary);
}

.svc-overview__grid {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.svc-overview__field {
  display: flex;
  gap: 12px;
  align-items: baseline;
}

.svc-overview__label {
  flex: 0 0 110px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.svc-overview__value {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.svc-overview__hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.svc-overview__muted {
  color: var(--el-text-color-secondary);
}

.svc-overview__chip {
  font-size: 12px;
}

.svc-overview__note {
  margin: 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.svc-overview__advanced {
  border-top: 0;
}

/* ===== 状态小胶囊（原版 kb-status-pill） ===== */
.kb-status-pill {
  display: inline-flex;
  gap: 6px;
  align-items: center;
  padding: 2px 10px;
  font-size: 12px;
  line-height: 18px;
  background: var(--el-fill-color-light);
  border-radius: 12px;
}

.kb-status-pill__dot {
  width: 6px;
  height: 6px;
  background: currentcolor;
  border-radius: 50%;
}

.kb-status-pill--success {
  color: var(--el-color-success);
  background: var(--el-color-success-light-9);
}

.kb-status-pill--warning {
  color: var(--el-color-warning);
  background: var(--el-color-warning-light-9);
}

.kb-status-pill--danger {
  color: var(--el-color-danger);
  background: var(--el-color-danger-light-9);
}

.kb-status-pill--neutral {
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color-light);
}

/* ===== 端口表 ===== */
.service-details__section-title {
  display: block;
  margin-bottom: 8px;
  font-size: 14px;
  font-weight: 600;
}

.service-details__muted {
  margin-left: 4px;
  color: var(--el-text-color-secondary);
}

.kb-hint-icon {
  margin-left: 4px;
  color: var(--el-text-color-secondary);
  cursor: help;
}

.service-details__actions {
  display: flex;
  gap: 6px;
  align-items: center;
}

.service-details__access {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.service-details__access-row {
  display: flex;
  gap: 8px;
  align-items: center;
}

.service-details__access-label {
  flex: 0 0 210px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

/* ===== 后端地址 ===== */
.svc-backends__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}

.svc-backends__title {
  font-size: 14px;
  font-weight: 600;
}

.svc-backends__muted {
  color: var(--el-text-color-secondary);
}
</style>
