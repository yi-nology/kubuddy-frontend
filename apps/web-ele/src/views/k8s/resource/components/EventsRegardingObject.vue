<script setup lang="ts">
/**
 * 版本条目内嵌的事件区（原版 `EventsRegardingObject`，show-filter 开）。
 *
 * 原版实测（43，30895，Deployment 详情，第 13 轮已进台账 ISSUE-182）：
 *   · 表头：原因 / 时间 / 次数 / 信息；
 *   · 有事件时出现「全部事件 / 仅看告警」两档；
 *   · 点事件行展开 el-descriptions（类型 / 原因 / 首次出现 / 最近出现 / 重复次数 / 来源 / 信息）；
 *   · 底部「已显示 N 条，共 M 条」＋「查看更多」；
 *   · 空态「没有与 <副本集名> 关联的事件」/「没有告警事件」。
 *
 * 取数：listClusterCache({apiGroup:'',resource:'events',namespaced:true,
 *   clusterIdNamespaces:['<clusterId>/<namespace>'],ownerUid1:<副本集 uid>,
 *   pageNum,pageSize:10,orderBy:'creationTimestamp'})。
 *
 * 本文件是从旧 `WorkloadRevisions.vue` 原样抽出的（第 15 轮重写面板时复用）。
 */
import { computed, ref, watch } from 'vue';

import { listClusterCache, unwrapList } from '#/api/core/cluster';
import { formatRelativeTime } from '#/utils/diagnostics-format';

import {
  filterRevisionEvents,
  revisionEventsParams,
} from '../workloadRelations';

defineOptions({ name: 'EventsRegardingObject' });

const props = defineProps<{
  /** 集群 uid。 */
  clusterId?: string;
  /** 命名空间。 */
  namespace?: string;
  /** 被关联对象名（空态文案用）。 */
  regardingName?: string;
  /** 被关联对象 uid（取数 ownerUid1）。 */
  regardingUid?: string;
}>();

interface RevisionEvent {
  count: number;
  firstSeen: string;
  id: string;
  lastSeen: string;
  message: string;
  reason: string;
  source: string;
  type: string;
}

const events = ref<RevisionEvent[]>([]);
const eventTotal = ref(0);
const eventLoading = ref(false);
const eventWarningOnly = ref(false);
const eventPageNum = ref(0);
let eventSeq = 0;

const shownEvents = computed(() =>
  filterRevisionEvents(events.value, eventWarningOnly.value),
);
const hasMoreEvents = computed(() => eventTotal.value > events.value.length);

function mapRevisionEvents(list: any[]): RevisionEvent[] {
  return list
    .map((item: any) => {
      const o = item?.data ?? item ?? {};
      const src = o.source ?? {};
      const component = String(src.component ?? '');
      const host = String(src.host ?? '');
      return {
        count: Number(o.count ?? 1),
        firstSeen: String(o.firstTimestamp ?? ''),
        id: String(o.metadata?.uid ?? item?.id ?? `${o.reason}|${o.message}`),
        lastSeen: String(
          o.lastTimestamp ?? o.eventTime ?? o.metadata?.creationTimestamp ?? '',
        ),
        message: String(o.message ?? ''),
        reason: String(o.reason ?? ''),
        source: component ? `${component}@${host}` : '',
        type: String(o.type ?? ''),
      };
    })
    .filter((e) => e.message !== '');
}

async function loadEvents(reset: boolean) {
  const clusterId = String(props.clusterId ?? '');
  const namespace = String(props.namespace ?? '');
  const uid = String(props.regardingUid ?? '');
  if (!clusterId || !namespace || !uid) return;
  const pageNum = reset ? 1 : eventPageNum.value + 1;
  const seq = ++eventSeq;
  eventLoading.value = true;
  try {
    const res: any = await listClusterCache(
      revisionEventsParams(clusterId, namespace, uid, pageNum),
    );
    if (seq !== eventSeq) return;
    const page = res?.data ?? res ?? {};
    const list = unwrapList(res);
    events.value = reset
      ? mapRevisionEvents(list)
      : [...events.value, ...mapRevisionEvents(list)];
    eventPageNum.value = pageNum;
    eventTotal.value = Number(
      page?.total ?? page?.data?.total ?? events.value.length,
    );
  } catch {
    if (seq === eventSeq && reset) {
      events.value = [];
      eventTotal.value = 0;
    }
  } finally {
    if (seq === eventSeq) eventLoading.value = false;
  }
}

/** 点事件行展开详情（原版每行各自一个 showDetails；这里按 uid 记一行）。 */
const openEventId = ref<null | string>(null);

function toggleEventDetail(id: string) {
  openEventId.value = openEventId.value === id ? null : id;
}

/** 切到「仅看告警」且当前没有告警但还有未加载 ⇒ 继续翻页。 */
function onEventFilterChange() {
  if (
    eventWarningOnly.value &&
    shownEvents.value.length === 0 &&
    hasMoreEvents.value
  ) {
    void loadEvents(false);
  }
}

watch(
  () => [props.regardingUid, props.clusterId, props.namespace],
  () => {
    eventWarningOnly.value = false;
    openEventId.value = null;
    void loadEvents(true);
  },
  { immediate: true },
);
</script>

<template>
  <div class="kb-events">
    <div v-if="events.length > 0" class="kb-events-toolbar">
      <el-radio-group
        v-model="eventWarningOnly"
        size="small"
        @change="onEventFilterChange"
      >
        <el-radio-button :value="false">全部事件</el-radio-button>
        <el-radio-button :value="true">仅看告警</el-radio-button>
      </el-radio-group>
    </div>

    <div class="event event--header" style="font-weight: 800">
      <div class="event__content event__content--header">
        <div class="event__summary">
          <div class="event__reason">原因</div>
          <div class="event__time">时间</div>
          <div class="event__reason event__count text-mono">次数</div>
          <div class="event__message text-mono">信息</div>
        </div>
      </div>
    </div>

    <div v-if="shownEvents.length > 0" class="kb-events-list">
      <div
        v-for="ev in shownEvents"
        :key="ev.id"
        class="event"
        :class="ev.type === 'Warning' ? 'event--error' : 'event--info'"
      >
        <div
          class="event__content"
          :class="
            ev.type === 'Warning'
              ? 'event__content--error'
              : 'event__content--info'
          "
        >
          <div class="event__summary" @click="toggleEventDetail(ev.id)">
            <div class="event__reason">{{ ev.reason }}</div>
            <div class="event__time">
              <span class="kb-time__">{{
                formatRelativeTime(ev.lastSeen)
              }}</span>
            </div>
            <div class="event__reason event__count text-mono">
              {{ ev.count }}
            </div>
            <div class="event__message text-mono">{{ ev.message }}</div>
          </div>
        </div>

        <div v-if="openEventId === ev.id" class="event__details">
          <el-descriptions :column="3" label-position="left" size="small">
            <el-descriptions-item label="类型">
              <el-tag
                :effect="ev.type === 'Normal' ? 'light' : 'dark'"
                :type="ev.type === 'Normal' ? 'primary' : 'danger'"
                size="small"
              >
                {{ ev.type }}
              </el-tag>
            </el-descriptions-item>
            <el-descriptions-item label="原因">
              {{ ev.reason }}
            </el-descriptions-item>
            <el-descriptions-item label="首次出现">
              {{ formatRelativeTime(ev.firstSeen) }}
            </el-descriptions-item>
            <el-descriptions-item label="最近出现">
              {{ formatRelativeTime(ev.lastSeen) }}
            </el-descriptions-item>
            <el-descriptions-item label="重复次数">
              {{ ev.count }}
            </el-descriptions-item>
            <el-descriptions-item label="来源">
              {{ ev.source }}
            </el-descriptions-item>
            <el-descriptions-item :span="3" label="信息">
              {{ ev.message }}
            </el-descriptions-item>
          </el-descriptions>
        </div>
      </div>

      <div class="kb-events-footer">
        <div class="kb-events-count">
          已显示 {{ shownEvents.length }} 条，共 {{ eventTotal }} 条
        </div>
        <el-button
          v-if="hasMoreEvents"
          :loading="eventLoading"
          text
          @click="loadEvents(false)"
        >
          查看更多
        </el-button>
      </div>
    </div>

    <el-empty
      v-else-if="!eventLoading"
      class="kb-events-empty"
      :description="
        eventWarningOnly
          ? '没有告警事件'
          : `没有与 ${regardingName ?? ''} 关联的事件`
      "
      :image-size="40"
    />
  </div>
</template>

<style scoped>
.kb-events-toolbar {
  margin-bottom: 6px;
}

.event {
  padding: 4px 6px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 4px;
}

.event--header {
  margin-bottom: 4px;
}

.event__summary {
  display: grid;
  grid-template-columns: 120px 110px 60px 1fr;
  gap: 8px;
  align-items: center;
  cursor: pointer;
}

.event--header .event__summary {
  cursor: default;
}

.event--error {
  border-color: var(--el-color-danger-light-7);
}

.event__content--error .event__reason {
  color: var(--el-color-danger);
}

.event__details {
  padding: 6px 4px;
}

.event__message {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.kb-events-list .event + .event {
  margin-top: 4px;
}

.kb-events-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 6px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.kb-events-empty {
  padding: 8px 0;
}
</style>
