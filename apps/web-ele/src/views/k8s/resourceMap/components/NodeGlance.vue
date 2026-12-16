<script setup lang="ts">
/**
 * 资源全景图 —— 节点悬停 450ms 后展开的速览（对齐原版 NodeGlance）。
 *
 * 原版口径（KubeObjectNode 的 onPointerenter 计时 450ms → is-expanded）：
 *   · 名称行始终显示；
 *   · 按 Kind 给一组关键读数（Pod / 工作负载 / Service / HPA /
 *     ConfigMap / Secret / PVC / Node / 其它给创建相对时间）；
 *   · 创建时间（相对时间）；
 *   · 最近事件（按 ownerUid1 过滤，最多 5 条，点击跳事件页）。
 * 纯展示 + 一次 events 请求，与抽屉状态页口径一致。
 */
import type { GraphNode } from '../graph';

import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useRouter } from 'vue-router';

import { listClusterCache, unwrapList } from '#/api/core/cluster';

defineOptions({ name: 'NodeGlance' });

const props = defineProps<{
  clusterId?: string;
  node: GraphNode;
}>();

const router = useRouter();

function obj(): any {
  return props.node?.kubeObject ?? {};
}

function relTime(value: unknown): string {
  if (!value) return '';
  const ts = new Date(String(value)).getTime();
  if (Number.isNaN(ts)) return '';
  const sec = Math.floor(Math.max(0, Date.now() - ts) / 1000);
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m`;
  const hour = Math.floor(min / 60);
  return hour < 24 ? `${hour}h` : `${Math.floor(hour / 24)}d`;
}

const kind = computed(() => obj().kind || props.node?.kind || '');
const phase = computed<string | undefined>(() => obj()?.status?.phase);
const phaseType = computed(() => {
  const key = String(phase.value || '').toLowerCase();
  if (!key || key === 'unknown') return 'info';
  if (['active', 'available', 'bound', 'ready', 'running'].includes(key))
    return 'success';
  if (['pending', 'terminating'].includes(key)) return 'warning';
  if (['error', 'failed', 'lost'].includes(key)) return 'danger';
  return 'info';
});
const podIp = computed(() => obj()?.status?.podIP);
const nodeName = computed(() => obj()?.spec?.nodeName);
const containerStatuses = computed<any[]>(() => [
  ...(obj()?.status?.containerStatuses ?? []),
  ...(obj()?.status?.initContainerStatuses ?? []),
]);
const containerTotal = computed(
  () =>
    containerStatuses.value.length ||
    (obj()?.spec?.containers ?? []).length ||
    0,
);
const containerReady = computed<null | number>(() =>
  containerStatuses.value.length === 0
    ? null
    : containerStatuses.value.filter((c: any) => c?.ready).length,
);
const desired = computed(
  () =>
    obj()?.spec?.replicas ??
    obj()?.spec?.desiredNumberScheduled ??
    obj()?.status?.desiredNumberScheduled,
);
const ready = computed(
  () =>
    obj()?.status?.readyReplicas ??
    obj()?.status?.numberReady ??
    obj()?.status?.availableReplicas,
);
const readyPct = computed(() => {
  const d = desired.value ?? 0;
  if (d === 0) return 100;
  return Math.min(100, Math.max(0, ((ready.value ?? 0) / d) * 100));
});
const barCls = computed(() =>
  readyPct.value >= 100
    ? 'bar-success'
    : readyPct.value >= 60
      ? 'bar-warning'
      : 'bar-danger',
);
const svcType = computed(() => obj()?.spec?.type);
const clusterIp = computed(() => obj()?.spec?.clusterIP);
const ports = computed<string[]>(() =>
  (obj()?.spec?.ports ?? [])
    .slice(0, 4)
    .map(
      (p: any) =>
        `${p?.port}${p?.targetPort ? `:${p.targetPort}` : ''}/${p?.protocol || 'TCP'}`,
    ),
);
const hpaMin = computed(() => obj()?.spec?.minReplicas);
const hpaMax = computed(() => obj()?.spec?.maxReplicas);
const hpaCurrent = computed(() => obj()?.status?.currentReplicas);
const dataKeys = computed<string[]>(() => {
  const data = obj()?.data || obj()?.stringData;
  return data ? Object.keys(data) : [];
});
const pvcCapacity = computed(() => {
  const cap = obj()?.status?.capacity;
  return cap ? cap.storage || Object.values(cap)[0] : null;
});
const createdAtRel = computed(() =>
  relTime(obj()?.metadata?.creationTimestamp),
);

/* --- 最近事件（hover 时拉一次，pageSize=5） --- */
const events = ref<Array<any>>([]);
const eventsLoading = ref(false);
const eventsError = ref(false);
let eventSeq = 0;

function mapEvents(list: any[]): any[] {
  return list
    .map((item: any) => {
      const o = item?.data ?? item ?? {};
      const ts = o.lastTimestamp || o.metadata?.creationTimestamp || '';
      return {
        message: o.message || '',
        reason: o.reason || '',
        relativeTime: relTime(ts),
        type: o.type || 'Normal',
        uid: o.metadata?.uid || item?.id || o.reason + o.message,
      };
    })
    .filter((e: any) => e.message);
}

async function fetchEvents() {
  const cid = props.clusterId || props.node?.clusterId;
  const uid = props.node?.id;
  const seq = ++eventSeq;
  events.value = [];
  eventsError.value = false;
  if (!cid || !uid) return;
  eventsLoading.value = true;
  try {
    const res: any = await listClusterCache({
      aliveType: 'alive',
      apiGroup: '',
      clusterId: cid,
      namespaced: 'true',
      orderBy: 'lastTimestamp,desc',
      ownerUid1: uid,
      pageNum: 1,
      pageSize: 5,
      resource: 'events',
    });
    if (seq !== eventSeq) return;
    events.value = mapEvents(unwrapList(res) as any[]);
  } catch {
    if (seq === eventSeq) eventsError.value = true;
  } finally {
    if (seq === eventSeq) eventsLoading.value = false;
  }
}

watch(
  () => [props.node?.id, props.clusterId, props.node?.namespace],
  () => {
    events.value = [];
    eventsError.value = false;
    if (props.node?.id) void fetchEvents();
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  eventSeq += 1;
});

function openEvents() {
  const cid = props.clusterId || props.node?.clusterId;
  if (!cid) return;
  void router.push({
    path: '/k8s/api/events',
    query: {
      clusterId: cid,
      fieldSelector: `involvedObject.uid=${props.node.id}`,
      namespaces: props.node.namespace || undefined,
    },
  });
}
</script>

<template>
  <div class="node-glance">
    <div v-if="node.label" class="glance-section glance-section-name">
      <div class="glance-line">
        <span class="label">名称</span>
        <span class="value mono mono-wrap" :title="node.label">
          {{ node.label }}
        </span>
      </div>
    </div>

    <div v-if="kind === 'Pod'" class="glance-section">
      <div class="glance-line">
        <span class="label">Phase</span>
        <el-tag size="small" :type="phaseType">{{ phase || 'Unknown' }}</el-tag>
      </div>
      <div v-if="podIp" class="glance-line">
        <span class="label">IP</span>
        <span class="value">{{ podIp }}</span>
      </div>
      <div v-if="containerReady !== null" class="glance-line">
        <span class="label">容器</span>
        <span class="value">{{ containerReady }} / {{ containerTotal }}</span>
      </div>
      <div v-if="nodeName" class="glance-line">
        <span class="label">所在节点</span>
        <span class="value mono">{{ nodeName }}</span>
      </div>
    </div>

    <div
      v-else-if="['DaemonSet', 'Deployment', 'StatefulSet'].includes(kind)"
      class="glance-section"
    >
      <div class="glance-line">
        <span class="label">副本</span>
        <span class="value">{{ ready ?? 0 }} / {{ desired ?? 0 }}</span>
      </div>
      <div v-if="desired && desired > 0" class="glance-bar">
        <div
          class="bar-fill"
          :class="barCls"
          :style="{ width: `${readyPct}%` }"
        ></div>
      </div>
    </div>

    <div v-else-if="kind === 'Service'" class="glance-section">
      <div class="glance-line">
        <span class="label">类型</span>
        <span class="value">{{ svcType || 'ClusterIP' }}</span>
      </div>
      <div v-if="clusterIp" class="glance-line">
        <span class="label">ClusterIP</span>
        <span class="value mono">{{ clusterIp }}</span>
      </div>
      <div v-if="ports.length > 0" class="glance-ports">
        <span class="label">端口</span>
        <div class="port-tags">
          <el-tag v-for="(p, i) in ports" :key="i" size="small">
            {{ p }}
          </el-tag>
        </div>
      </div>
    </div>

    <div
      v-else-if="kind === 'HorizontalPodAutoscaler' || kind === 'HPA'"
      class="glance-section"
    >
      <div class="glance-line">
        <span class="label">副本范围</span>
        <span class="value">{{ hpaMin ?? '-' }} ~ {{ hpaMax ?? '-' }}</span>
      </div>
      <div
        v-if="hpaCurrent !== null && hpaCurrent !== undefined"
        class="glance-line"
      >
        <span class="label">当前</span>
        <span class="value">{{ hpaCurrent }}</span>
      </div>
      <div v-if="desired !== null && desired !== undefined" class="glance-line">
        <span class="label">目标</span>
        <span class="value">{{ desired }}</span>
      </div>
    </div>

    <div
      v-else-if="kind === 'ConfigMap' || kind === 'Secret'"
      class="glance-section"
    >
      <div v-if="dataKeys.length > 0" class="glance-line">
        <span class="label">Keys</span>
        <span class="value">{{ dataKeys.length }} 项</span>
      </div>
    </div>

    <div v-else-if="kind === 'PersistentVolumeClaim'" class="glance-section">
      <div class="glance-line">
        <span class="label">Phase</span>
        <el-tag size="small" :type="phaseType">
          {{ phase || 'Unknown' }}
        </el-tag>
      </div>
      <div v-if="pvcCapacity" class="glance-line">
        <span class="label">容量</span>
        <span class="value">{{ pvcCapacity }}</span>
      </div>
    </div>

    <div v-else-if="kind === 'Node'" class="glance-section">
      <div class="glance-line">
        <span class="label">状态</span>
        <el-tag size="small" :type="phaseType">
          {{ phase || 'Unknown' }}
        </el-tag>
      </div>
    </div>

    <div v-else class="glance-section">
      <div v-if="createdAtRel" class="glance-line">
        <span class="label">创建</span>
        <span class="value">{{ createdAtRel }}</span>
      </div>
    </div>

    <div v-if="createdAtRel" class="glance-section">
      <div class="glance-line">
        <span class="label">创建时间</span>
        <span class="value">{{ createdAtRel }}</span>
      </div>
    </div>

    <div class="glance-section glance-section-events">
      <div class="glance-line">
        <span class="label">最近事件</span>
        <span v-if="eventsLoading" class="value events-loading">加载中...</span>
        <span v-else-if="eventsError" class="value events-error">
          无权限或加载失败
        </span>
        <span v-else-if="events.length === 0" class="value events-empty">
          无
        </span>
      </div>
      <ul v-if="events.length > 0" class="events-list">
        <li
          v-for="e in events"
          :key="e.uid"
          class="event-row"
          :class="e.type === 'Warning' ? 'event-warning' : 'event-normal'"
          :title="e.message"
          @click.stop="openEvents"
        >
          <el-tag
            class="event-type-tag"
            size="small"
            :type="e.type === 'Warning' ? 'warning' : 'info'"
          >
            {{ e.type }}
          </el-tag>
          <span class="event-reason mono">{{ e.reason }}</span>
          <span class="event-message">{{ e.message }}</span>
          <span class="event-time">{{ e.relativeTime }}</span>
        </li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.node-glance {
  font-size: 12px;
  line-height: 1.5;
  color: var(--el-text-color-secondary);
}

.glance-section {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.glance-section + .glance-section {
  margin-top: 6px;
}

.glance-line {
  display: flex;
  gap: 6px;
  align-items: center;
  min-width: 0;
}

.label {
  flex-shrink: 0;
  width: 60px;
  font-size: 11px;
  color: var(--el-text-color-secondary);
  opacity: 0.7;
}

.value {
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 12px;
  color: var(--el-text-color-primary);
  white-space: nowrap;
}

.value.mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
}

.value.mono-wrap {
  word-break: break-all;
  overflow-wrap: anywhere;
  white-space: normal;
}

.glance-section-name .value {
  font-size: 11px;
}

.glance-bar {
  width: 100%;
  height: 4px;
  margin-top: 2px;
  overflow: hidden;
  background: var(--el-fill-color-light);
  border-radius: 2px;
}

.bar-fill {
  height: 100%;
  transition: width 0.2s;
}

.bar-fill.bar-success {
  background: var(--el-color-success);
}

.bar-fill.bar-warning {
  background: var(--el-color-warning);
}

.bar-fill.bar-danger {
  background: var(--el-color-danger);
}

.glance-ports {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.port-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.glance-section-events {
  padding-top: 6px;
  margin-top: 4px;
  border-top: 1px dashed var(--el-border-color-lighter);
}

.events-loading,
.events-empty {
  font-size: 11px;
  opacity: 0.7;
}

.events-error {
  font-size: 11px;
  color: var(--el-color-warning);
}

.events-list {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 0;
  margin: 4px 0 0;
  list-style: none;
}

.event-row {
  display: flex;
  gap: 4px;
  align-items: center;
  padding: 3px 4px;
  font-size: 11px;
  cursor: pointer;
  background: var(--el-fill-color-light);
  border-radius: 4px;
  transition: background 0.15s;
}

.event-row:hover {
  background: var(--el-fill-color);
}

.event-type-tag {
  flex-shrink: 0;
  height: 16px;
  padding: 0 4px;
  font-size: 11px;
  line-height: 14px;
}

.event-reason {
  flex-shrink: 0;
  font-weight: 600;
}

.event-message {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.event-time {
  flex-shrink: 0;
  font-size: 11px;
  opacity: 0.6;
}
</style>
