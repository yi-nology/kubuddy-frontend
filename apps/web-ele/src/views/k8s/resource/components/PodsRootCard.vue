<script setup lang="ts">
/**
 * `pods-root` 容器组卡（原版 Pods.js：DaemonSet / Job / CronJob / StatefulSet 详情用）。
 *
 * 原版实测（43，30895，2026-12-18）：
 *   · DS `deepflow/deepflow-agent`：`pods-root width-full card` →
 *     「名称 就绪 deepflow-agent-qcgc7 #5bf7fc 10 天前 C 10.42.218.200 H 10.60.226.43」；
 *   · Job `kube-system/helm-install-traefik`：「名称 已完成 helm-install-traefik-4kcbc 5 个月前 H 10.60.226.44」；
 *   · 选中某个容器组后的详情区（`.pods-detail`）顺序：
 *     关联事件 → Prometheus CPU → Prometheus 内存 →「容器组 <name> <time> YAML 删除」→
 *     所在节点 / 容器组IP / 状态 / 重启策略 → 条件时序 → 容器卡片 →「调试容器」。
 */
import { computed, ref, watch } from 'vue';

import { k8sGetPath } from '#/api/core/k8s';
import DetailIcon from '#/components/DetailIcon.vue';
import { formatRelativeTime } from '#/utils/diagnostics-format';

import { eventRows } from '../detailHelpers';
import MetricsPanel from './MetricsPanel.vue';
import PodConditionTimeline from './PodConditionTimeline.vue';
import PodContainerCards from './PodContainerCards.vue';

defineOptions({ name: 'PodsRootCard' });

const props = defineProps<{
  clusterId: string;
  /** 只显示某个版本（控制器修订 hash 前缀）的容器组；空串 = 全部。 */
  filterRevision?: string;
  /** 容器组列表（原始 apiserver 响应）。 */
  pods: any[];
  /** 显示版本徽标 `#xxxxxx`（StatefulSet / DaemonSet）。 */
  showRevision?: boolean;
}>();

const emit = defineEmits<{
  /** 取消版本过滤（原版右栏「显示全部」）。 */
  clearFilter: [];
  /** 调试容器。 */
  debugPod: [payload: { pod: any }];
  /** 删除容器组。 */
  removePod: [payload: { name: string; namespace: string }];
  /** 查看 YAML。 */
  viewYaml: [payload: { pod: any }];
}>();

const keyword = ref('');

/** 容器组的版本短码（`controller-revision-hash` 前 6 位）。 */
function revisionShort(pod: any): string {
  const raw = String(pod?.metadata?.labels?.['controller-revision-hash'] ?? '');
  if (!raw) return '';
  // 151123456 原版显示的是修订名的末段（…-77dfc9 ⇒ #77dfc9）。
  return raw.split('-').pop()?.slice(0, 6) ?? '';
}

const visiblePods = computed(() => {
  const list = Array.isArray(props.pods) ? props.pods : [];
  const kw = keyword.value.trim().toLowerCase();
  return list.filter((p) => {
    const name = String(p?.metadata?.name ?? '');
    if (kw && !name.toLowerCase().includes(kw)) return false;
    if (props.filterRevision) {
      const full = String(
        p?.metadata?.labels?.['controller-revision-hash'] ?? '',
      );
      if (!full.startsWith(props.filterRevision)) return false;
    }
    return true;
  });
});

/** 过滤中的版本短码（`clickhouse-7655c788c6` ⇒ `7655c7`）。 */
const filterShort = computed(() => {
  const raw = String(props.filterRevision ?? '');
  if (!raw) return '';
  return (raw.split('-').pop() ?? '').slice(0, 6);
});

/** 容器组状态标签（原版：就绪 / 已完成 / 未就绪 / 失败）。 */
function podState(pod: any): {
  text: string;
  type: 'danger' | 'success' | 'warning';
} {
  const phase = String(pod?.status?.phase ?? '');
  if (phase === 'Succeeded') return { text: '已完成', type: 'success' };
  if (phase === 'Failed') return { text: '失败', type: 'danger' };
  const statuses: any[] = pod?.status?.containerStatuses ?? [];
  const ready =
    statuses.length > 0 && statuses.every((c: any) => c?.ready === true);
  if (phase === 'Running' && !ready) return { text: '未就绪', type: 'warning' };
  if (phase === 'Running') return { text: '就绪', type: 'success' };
  return { text: phase || '-', type: 'warning' };
}

function podIps(pod: any): { container: string; node: string } {
  const nodeIp =
    pod?.status?.hostIP ??
    pod?.status?.hostIPs?.find((h: any) => h?.type === 'InternalIP')?.address ??
    '';
  return { container: String(pod?.status?.podIP ?? ''), node: String(nodeIp) };
}

const selectedName = ref('');
const selected = computed(
  () =>
    visiblePods.value.find(
      (p) => String(p?.metadata?.name ?? '') === selectedName.value,
    ) ??
    visiblePods.value[0] ??
    null,
);

watch(
  () => visiblePods.value.map((p) => p?.metadata?.name).join(','),
  () => {
    if (
      !visiblePods.value.some(
        (p) => String(p?.metadata?.name ?? '') === selectedName.value,
      )
    ) {
      selectedName.value = String(visiblePods.value[0]?.metadata?.name ?? '');
    }
  },
  { immediate: true },
);

const podEvents = ref<any[]>([]);
const podEventsLoading = ref(false);

async function loadPodEvents(pod: any) {
  podEvents.value = [];
  if (!pod || !props.clusterId) return;
  const uid = String(pod?.metadata?.uid ?? '');
  const ns = String(pod?.metadata?.namespace ?? '');
  if (!uid || !ns) return;
  podEventsLoading.value = true;
  try {
    const res: any = await k8sGetPath(
      props.clusterId,
      `/api/v1/namespaces/${ns}/events?fieldSelector=${encodeURIComponent(
        `involvedObject.uid=${uid}`,
      )}`,
    );
    podEvents.value = res?.items ?? [];
  } catch {
    podEvents.value = [];
  } finally {
    podEventsLoading.value = false;
  }
}

watch(
  () => selected.value?.metadata?.uid,
  () => {
    void loadPodEvents(selected.value);
  },
  { immediate: true },
);

const podEventRows = computed(() => eventRows(podEvents.value));
const podEmptyEventText = computed(
  () => `没有与 ${selected.value?.metadata?.name ?? ''} 关联的事件`,
);
const podConditions = computed<any[]>(
  () => selected.value?.status?.conditions ?? [],
);
const selectedNodeText = computed(() => {
  const pod = selected.value;
  if (!pod) return '-';
  const node = String(pod?.spec?.nodeName ?? '');
  const ip = podIps(pod).node;
  if (!node) return '-';
  return ip ? `${node} (${ip})` : node;
});
</script>

<template>
  <div class="pods-root">
    <div class="pods-toolbar">
      <el-select class="pods-toolbar__field" model-value="name" size="default">
        <el-option label="名称" value="name" />
      </el-select>
      <el-input
        v-model="keyword"
        class="pods-toolbar__input"
        placeholder="按名称搜索"
      />
    </div>

    <div v-if="filterRevision" class="pods-notice pods-notice--revision">
      <DetailIcon class="pods-notice__icon" name="info" :size="14" />
      <span class="pods-notice__text">
        仅显示版本 #{{ filterShort }} 的容器组
      </span>
      <el-button link type="primary" @click="emit('clearFilter')">
        显示全部
      </el-button>
    </div>
    <div
      v-if="filterRevision && visiblePods.length === 0"
      class="pods-notice pods-notice--info"
    >
      <DetailIcon class="pods-notice__icon" name="info" :size="14" />
      <span class="pods-notice__text">
        没有读取到容器组：该版本可能已缩容，或集群中确实没有容器组。
      </span>
    </div>

    <div class="pods-list">
      <div class="pods-list__head">
        <span class="pods-list__label">名称</span>
      </div>
      <div
        v-for="pod in visiblePods"
        :key="pod?.metadata?.uid || pod?.metadata?.name"
        class="pod-item"
        :class="{
          'pod-item--active':
            String(pod?.metadata?.name ?? '') ===
            String(selected?.metadata?.name ?? ''),
        }"
        @click="selectedName = String(pod?.metadata?.name ?? '')"
      >
        <el-tag
          class="pod-item__status"
          effect="light"
          size="small"
          :type="podState(pod).type"
        >
          {{ podState(pod).text }}
        </el-tag>
        <span class="pod-item__name text-mono">
          {{ pod?.metadata?.name }}
        </span>
        <span v-if="showRevision" class="pod-item__badge text-mono">
          #{{ revisionShort(pod) }}
        </span>
        <span class="pod-item__time">
          {{ formatRelativeTime(pod?.metadata?.creationTimestamp) }}
        </span>
        <span v-if="podIps(pod).container" class="pod-item__ip">
          <span class="pod-item__flag">C</span>
          <span class="text-mono">{{ podIps(pod).container }}</span>
        </span>
        <span v-if="podIps(pod).node" class="pod-item__ip">
          <span class="pod-item__flag">H</span>
          <span class="text-mono">{{ podIps(pod).node }}</span>
        </span>
        <span class="pod-item__buttons">
          <el-button
            size="small"
            type="info"
            @click.stop="emit('viewYaml', { pod })"
          >
            YAML
          </el-button>
          <el-button
            size="small"
            type="danger"
            @click.stop="
              emit('removePod', {
                name: pod?.metadata?.name,
                namespace: pod?.metadata?.namespace,
              })
            "
          >
            删除
          </el-button>
        </span>
      </div>
    </div>

    <div v-if="selected" class="pods-detail">
      <section class="pod-events">
        <el-table
          v-loading="podEventsLoading"
          :data="podEventRows"
          border
          size="small"
        >
          <el-table-column label="原因" prop="reason" width="200">
            <template #default="{ row }">
              <el-tag
                size="small"
                :type="row.type === 'Warning' ? 'warning' : 'success'"
              >
                {{ row.reason }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="时间" width="200">
            <template #default="{ row }">
              {{ formatRelativeTime(row.lastSeen) || '-' }}
            </template>
          </el-table-column>
          <el-table-column label="次数" prop="count" width="80" />
          <el-table-column label="信息" prop="message" show-overflow-tooltip />
          <template #empty>
            <el-empty :description="podEmptyEventText" :image-size="40" />
          </template>
        </el-table>
      </section>

      <MetricsPanel
        :cluster-id="clusterId"
        :target-name="String(selected?.metadata?.name ?? '')"
        :target-namespace="String(selected?.metadata?.namespace ?? '')"
        target-type="pod"
      />

      <div class="pod-detail-head">
        <span class="pod-detail-head__title">
          容器组<span class="text-mono">{{ selected?.metadata?.name }}</span>
          <span class="pod-detail-head__time">{{
            formatRelativeTime(selected?.metadata?.creationTimestamp)
          }}</span>
        </span>
        <span class="pod-detail-head__buttons">
          <el-button
            size="small"
            type="info"
            @click="emit('viewYaml', { pod: selected })"
          >
            YAML
          </el-button>
          <el-button
            size="small"
            type="danger"
            @click="
              emit('removePod', {
                name: selected?.metadata?.name,
                namespace: selected?.metadata?.namespace,
              })
            "
          >
            删除
          </el-button>
        </span>
      </div>

      <el-descriptions :column="2" border size="small">
        <el-descriptions-item label="所在节点">
          {{ selectedNodeText }}
        </el-descriptions-item>
        <el-descriptions-item label="容器组IP">
          <span class="text-mono">{{ podIps(selected).container || '-' }}</span>
        </el-descriptions-item>
        <el-descriptions-item label="状态">
          {{ selected?.status?.phase ?? '-' }}
        </el-descriptions-item>
        <el-descriptions-item label="重启策略">
          {{ selected?.spec?.restartPolicy ?? '-' }}
        </el-descriptions-item>
      </el-descriptions>

      <PodConditionTimeline
        v-if="podConditions.length > 0"
        class="mt-3"
        :conditions="podConditions"
      />

      <PodContainerCards :pod="selected" />

      <div class="pod-debug">
        <el-button
          size="small"
          type="primary"
          @click="emit('debugPod', { pod: selected })"
        >
          调试容器
        </el-button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.pods-root {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 12px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 4px;
}

.pods-notice {
  display: flex;
  gap: 6px;
  align-items: center;
  padding: 4px 8px;
  margin-bottom: 4px;
  font-size: 12px;
  color: var(--el-text-color-regular);
  background-color: var(--el-color-primary-light-9);
  border-radius: 4px;
}

.pods-notice--info {
  color: var(--el-text-color-secondary);
  background-color: var(--el-fill-color-light);
}

.pods-notice__icon {
  flex-shrink: 0;
  color: var(--el-color-primary);
}

.pods-notice--info .pods-notice__icon {
  color: var(--el-text-color-secondary);
}

.pods-notice__text {
  flex: 1 1 auto;
  min-width: 0;
}

.pods-toolbar {
  display: flex;
  gap: 8px;
}

.pods-toolbar__field {
  width: 110px;
}

.pods-toolbar__input {
  flex: 1;
}

.pods-list__head {
  display: flex;
  gap: 12px;
  padding: 4px 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.pod-item {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
  padding: 6px 8px;
  font-size: 13px;
  cursor: pointer;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.pod-item--active {
  background: var(--el-fill-color-light);
}

.pod-item__name {
  font-weight: 600;
}

.pod-item__badge {
  color: var(--el-text-color-secondary);
}

.pod-item__time,
.pod-item__ip {
  color: var(--el-text-color-regular);
}

.pod-item__flag {
  display: inline-block;
  padding: 0 3px;
  margin-right: 3px;
  font-size: 11px;
  border: 1px solid var(--el-border-color);
  border-radius: 2px;
}

.pod-item__buttons {
  margin-left: auto;
}

.pods-detail {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.pod-detail-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 13px;
}

.pod-detail-head__title {
  display: inline-flex;
  gap: 6px;
  align-items: baseline;
}

.pod-detail-head__time {
  color: var(--el-text-color-secondary);
}

.pod-debug {
  display: flex;
  justify-content: flex-end;
}
</style>
