<script setup lang="ts">
/**
 * 工作负载「发布版本」列表（原版 ReplicaSets 的等价实现）。
 *
 * 原版真相源：kuboard v4.3.7.1 的 `ReplicaSets-CzMvrres.js`（列表与取数）
 * ＋ `ReplicaSetsItem-BucRr5r5.js`（单条目 + 回滚体构造）。
 *
 * 原版实测（43，Deployment 详情，2026-12-08）：
 *   「发布版本  11  #17 6 天前 当前  #16 7 天前  #15 7 天前 …」
 *   每条带「查看副本集 YAML」「删除副本集」「回滚到 #N」。
 *
 * ⚠️ 取数口径（原版逐字）：
 *   GET apps/v1 replicasets?labelSelector=<workload 的 selector>
 *   → 再按 ownerReferences 里的 workload uid 过滤（只看得到自己的版本）。
 */
import { computed, ref, watch } from 'vue';

import { listClusterCache, unwrapList } from '#/api/core/cluster';
import { formatRelativeTime } from '#/utils/diagnostics-format';

import {
  buildRollbackBody,
  filterRevisionEvents,
  pickRevisions,
  revisionEventsParams,
  revisionHealth,
  revisionHealthText,
} from '../workloadRelations';

const props = defineProps<{
  /** 集群 uid（发布版本内嵌事件区取数用，原版 EventsRegardingObject 的 clusterId）。 */
  clusterId?: string;
  /** 命名空间（同上）。 */
  namespace?: string;
  /** 该命名空间下的副本集列表（原始 apiserver 响应）。 */
  replicaSets: any[];
  /** 回滚中（禁用按钮用）。 */
  rollingBack?: boolean;
  /** 工作负载对象。 */
  workload: any;
}>();

const emit = defineEmits<{
  /** 删除某个版本的副本集。 */
  remove: [payload: { name: string }];
  /** 请求回滚到某个版本（携带请求体）。 */
  rollback: [payload: { body: any; revision: number }];
  /** 查看副本集 YAML。 */
  viewYaml: [payload: { replicaSet: any }];
}>();

/** 版本列表（倒序，当前版本最前）。 */
const revisions = computed(() =>
  pickRevisions(props.replicaSets, props.workload),
);

/** 版本数（原版标题右侧的计数）。 */
const total = computed(() => revisions.value.length);

/** 相对时间（原版用「N 天前」形态）。 */
function relativeTime(iso: string): string {
  if (!iso) return '';
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return '';
  const diff = Date.now() - then;
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} 天前`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} 个月前`;
  return `${Math.floor(months / 12)} 年前`;
}

/** 健康度（原版 ft() 口径）。 */
function healthOf(row: any): 'danger' | 'info' | 'success' | 'warning' {
  return revisionHealth(row.replicaSet);
}

/** 期望 / 就绪副本数（原版 `期望: n` `就绪: n`）。 */
function replicaCount(rs: any): { desired: number; ready: number } {
  return {
    desired: Number(rs?.status?.replicas ?? rs?.spec?.replicas ?? 0),
    ready: Number(rs?.status?.readyReplicas ?? 0),
  };
}

/** 最大历史版本数（spec.revisionHistoryLimit；缺省不显示）。 */
const historyLimit = computed(() => {
  const raw = props.workload?.spec?.revisionHistoryLimit;
  return raw === null || raw === undefined ? null : Number(raw);
});

/** 回滚：构造请求体后上抛（由父组件真正发 PUT）。 */
function onRollback(row: any) {
  emit('rollback', {
    body: buildRollbackBody(props.workload, row.replicaSet),
    revision: row.revision,
  });
}

// ---------------------------------------------------------------------------
// 发布版本条目内嵌事件区（原版 EventsRegardingObject，show-filter 开）
// ---------------------------------------------------------------------------

/**
 * 事件行（原版 `event.data.*`）。
 *
 * 原版组件 `Event`（index-0TLyv65N.js 的 Xw）用到的字段：
 *   reason / lastTimestamp|eventTime|metadata.creationTimestamp / count / message
 *   ＋ 展开详情里的 type / firstTimestamp / source.component@host。
 */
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

/** 选中的版本（原版：点某个版本行 ⇒ 它下面才出现事件区；默认是当前版本）。 */
const selectedRevision = ref<null | number>(null);

const selectedRow = computed(() => {
  const rows = revisions.value;
  if (rows.length === 0) return null;
  const hit = rows.find((r) => r.revision === selectedRevision.value);
  return hit ?? rows.find((r) => r.isCurrent) ?? rows[0];
});

/** 事件区数据（原版 i.events / i.total / i.pageNum / i.pageSize）。 */
const events = ref<RevisionEvent[]>([]);
const eventTotal = ref(0);
const eventLoading = ref(false);
const eventWarningOnly = ref(false);
/** 已加载到的页码（原版 i.pageNum）。 */
const eventPageNum = ref(0);
let eventSeq = 0;
/** 「已显示 N 条，共 M 条」里显示的条数（原版 c = 过滤后的事件）。 */
const shownEvents = computed(() =>
  filterRevisionEvents(events.value, eventWarningOnly.value),
);

/** 「查看更多」（原版 i.total > i.events.length 时显示）。 */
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
  const row = selectedRow.value;
  const clusterId = String(props.clusterId ?? '');
  const namespace = String(props.namespace ?? '');
  if (!row || !clusterId || !namespace) return;
  const rs = row.replicaSet;
  const uid = String(rs?.metadata?.uid ?? '');
  if (!uid) return;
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

/** 点版本行 ⇒ 选中它（原版 aria-pressed 的「单选版本」）；再点当前选中行不变。 */
function onSelectRevision(row: any) {
  if (selectedRevision.value === row.revision) return;
  selectedRevision.value = row.revision;
}

/** 事件行展开的详情（原版 o.showDetails 是**每行各自**的；本仓按 uid 记一行）。 */
const openEventId = ref<null | string>(null);

function toggleEventDetail(id: string) {
  openEventId.value = openEventId.value === id ? null : id;
}

/** 切到「仅看告警」且当前没有告警但还有未加载 ⇒ 继续翻页（原版 u()）。 */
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
  () => [selectedRow.value?.revision, props.clusterId, props.namespace],
  () => {
    eventWarningOnly.value = false;
    void loadEvents(true);
  },
  { immediate: true },
);
</script>

<template>
  <section class="block">
    <div class="revisions__head">
      <h3 class="block__title">发布版本</h3>
      <el-tag
        v-if="historyLimit !== null"
        class="revisions__limit"
        effect="plain"
        size="small"
        type="info"
      >
        最大历史版本数 {{ historyLimit }}
      </el-tag>
    </div>

    <el-empty v-if="total === 0" description="没有发布版本" :image-size="60" />

    <ul v-else class="revisions">
      <li v-for="row in revisions" :key="row.revision" class="revision">
        <div class="revision__meta">
          <span class="revision__created"
            >已创建<span class="revision__time">{{
              relativeTime(row.creationTimestamp)
            }}</span></span
          >
          <el-tag
            v-if="!row.isCurrent"
            class="revision__tag"
            effect="plain"
            size="small"
            type="info"
          >
            #{{ row.revision }} 非当前版本
          </el-tag>
        </div>

        <!--
          版本行（原版 .rs 里的 .item.replicaset-row，role=button + aria-pressed）：
          点一行 ⇒ 该行变「选中」（aria-pressed=true），它下面才渲染
          .rs-timeline__events；初始选中「当前版本」（原版 selected 初值）。
        -->
        <div
          class="revision__body"
          :class="[
            `revision__body--${healthOf(row)}`,
            {
              'revision__body--pressed': selectedRow?.revision === row.revision,
            },
          ]"
          role="button"
          tabindex="0"
          :aria-label="`副本集版本 ${row.replicaSetName}, ${revisionHealthText(healthOf(row))}`"
          :aria-pressed="selectedRow?.revision === row.revision"
          @click="onSelectRevision(row)"
          @keydown.enter.prevent="onSelectRevision(row)"
          @keydown.space.prevent="onSelectRevision(row)"
        >
          <div class="revision__head">
            <span class="revision__rs text-mono">{{ row.replicaSetName }}</span>
            <span class="revision__no text-mono">#{{ row.revision }}</span>
          </div>

          <div class="revision__counts text-mono">
            <span>期望: {{ replicaCount(row.replicaSet).desired }}</span>
            <span>就绪: {{ replicaCount(row.replicaSet).ready }}</span>
            <span
              class="revision__status"
              :class="[`revision__status--${healthOf(row)}`]"
            >
              {{ revisionHealthText(healthOf(row)) }}
            </span>
          </div>

          <div class="revision__actions">
            <el-button
              v-if="!row.isCurrent"
              type="warning"
              size="small"
              :loading="rollingBack"
              @click.stop="onRollback(row)"
            >
              回滚
            </el-button>
            <el-button
              plain
              size="small"
              type="info"
              @click.stop="emit('viewYaml', { replicaSet: row.replicaSet })"
            >
              YAML
            </el-button>
            <el-button
              plain
              size="small"
              type="danger"
              @click.stop="emit('remove', { name: row.replicaSetName })"
            >
              删除
            </el-button>
          </div>

          <div v-if="row.images.length > 0" class="revision__images">
            <span
              v-for="img in row.images"
              :key="img.name"
              class="revision__image text-mono"
              :title="img.image"
            >
              {{ img.image }}
              <span v-if="img.digest" class="revision__digest">{{
                img.digest
              }}</span>
            </span>
          </div>
        </div>

        <!--
          发布版本条目内嵌事件区（原版 .rs-timeline__events →
          EventsRegardingObject，show-filter 开）：
            原因 / 时间 / 次数 / 信息 表头；
            `events.length > 0` 时的「全部事件 / 仅看告警」档位；
            事件行（点行展开 el-descriptions 详情）；
            「已显示 N 条，共 M 条」＋「查看更多」；
            空态「没有与 <副本集名> 关联的事件」/「没有告警事件」。
        -->
        <div
          v-if="selectedRow?.revision === row.revision"
          class="rs-timeline__events"
        >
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
                : `没有与 ${row.replicaSetName} 关联的事件`
            "
            :image-size="40"
          />
        </div>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.block {
  margin-top: 16px;
}

.block__title {
  display: flex;
  gap: 8px;
  align-items: center;
  margin: 0 0 8px;
  font-size: 14px;
  font-weight: 600;
}

.revisions__head {
  display: flex;
  gap: 8px;
  align-items: center;
  margin-bottom: 8px;
}

.revisions__head .block__title {
  margin: 0;
}

.revisions__limit {
  font-weight: 400;
}

.revisions {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 0;
  margin: 0;
  list-style: none;
}

.revision {
  padding: 10px 12px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
}

.revision__meta {
  display: flex;
  gap: 8px;
  align-items: center;
  margin-bottom: 4px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.revision__head {
  display: flex;
  gap: 8px;
  align-items: center;
}

.revision__counts {
  display: flex;
  gap: 10px;
  align-items: center;
  margin-top: 4px;
  font-size: 12px;
}

.revision__status--success {
  color: var(--el-color-success);
}

.revision__status--info,
.revision__status--warning,
.revision__status--danger {
  color: var(--el-text-color-secondary);
}

.revision__no {
  font-weight: 600;
}

.revision__time {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.revision__images {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin-top: 6px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.revision__digest {
  opacity: 0.7;
}

.revision__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 8px;
}

/*
  事件区样式逐项照原版 index-BE1sUuAM.css：
    .event{margin-bottom:5px;font-size:var(--kb-font-size-xs);
           vertical-align:top;border:solid 1px transparent}
    .event .content{padding:3px 3px 3px 10px;border-radius:var(--kb-radius-sm)}
    .event .error{background:var(--el-color-danger-light-3);…}
    .event .info{background:var(--el-fill-color);…}
    .summary{display:flex;width:calc(100% - 20px);margin-right:5px;cursor:pointer}
    .reason{display:inline-block;width:90px;overflow:hidden;text-overflow:ellipsis;
            white-space:nowrap;vertical-align:top}
    .time{display:inline-block;width:120px;vertical-align:top}
    .message{display:inline-block;width:calc(100% - 225px);overflow:hidden;
             text-overflow:ellipsis;white-space:nowrap;vertical-align:top}
    .kb-events-toolbar{display:flex;justify-content:flex-end;padding:0 0 6px}
    .count{display:inline-block;margin-right:20px;font-size:var(--kb-font-size-xs);
           font-weight:700}
    .kb-events-list{overflow:hidden;overflow-y:auto}
    .kb_events_empty.el-empty{padding:0}
    .kb_events_empty.el-empty .el-empty__description{margin-top:10px}
*/
.rs-timeline__events {
  margin-top: 10px;
}

.kb-events-toolbar {
  display: flex;
  justify-content: flex-end;
  padding: 0 0 6px;
}

.event {
  margin-bottom: 5px;
  font-size: var(--kb-font-size-xs);
  vertical-align: top;
  border: solid 1px transparent;
}

.event__content {
  display: flex;
  padding: 3px 3px 3px 10px;
  border-radius: var(--kb-radius-sm);
}

.event__content--header {
  color: var(--el-color-white);
  background-color: var(--el-color-primary);
}

.event__content--error {
  background-color: var(--el-color-danger-light-3);
  border: solid 1px var(--el-color-danger-light-3);
}

.event__content--error:hover {
  color: var(--el-color-white);
  background-color: var(--el-color-danger);
}

.event__content--info {
  background-color: var(--el-fill-color);
  border: solid 1px var(--el-color-info-light-9);
}

.event__content--info:hover {
  color: var(--el-color-white);
  background-color: var(--el-color-info);
}

.event__summary {
  display: flex;
  width: calc(100% - 20px);
  margin-right: 5px;
  cursor: pointer;
}

.event__reason {
  display: inline-block;
  width: 90px;
  overflow: hidden;
  text-overflow: ellipsis;
  vertical-align: top;
  white-space: nowrap;
}

.event__time {
  display: inline-block;
  width: 120px;
  vertical-align: top;
}

.event__count {
  display: inline-block;
  width: 50px;
  margin-right: 10px;
  vertical-align: top;
  text-align: center;
}

.event__message {
  display: inline-block;
  width: calc(100% - 225px);
  overflow: hidden;
  text-overflow: ellipsis;
  vertical-align: top;
  white-space: nowrap;
}

.event__details {
  padding: 5px 10px;
  line-height: 28px;
  background-color: var(--el-fill-color-extra-light);
  border-right: solid 1px var(--el-color-info-light-9);
  border-bottom: solid 1px var(--el-color-info-light-9);
  border-left: solid 1px var(--el-color-info-light-9);
  border-bottom-right-radius: var(--kb-radius-sm);
  border-bottom-left-radius: var(--kb-radius-sm);
}

.kb-events-list {
  overflow: hidden;
  overflow-y: auto;
}

.kb-events-footer {
  text-align: center;
}

.kb-events-count {
  display: inline-block;
  margin-right: 20px;
  font-size: var(--kb-font-size-xs);
  font-weight: 700;
}

.kb-events-empty.el-empty {
  padding: 0;
}

.kb-events-empty.el-empty :deep(.el-empty__image) {
  width: 40px !important;
}

.kb-events-empty.el-empty :deep(.el-empty__description) {
  margin-top: 10px;
}

.kb-events-empty.el-empty :deep(.el-empty__description p) {
  font-size: var(--kb-font-size-sm) !important;
}
</style>
