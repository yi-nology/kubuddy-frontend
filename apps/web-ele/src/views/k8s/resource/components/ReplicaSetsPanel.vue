<script setup lang="ts">
/**
 * Deployment 详情页「发布版本」面板（原版 `ReplicaSets-CBtuzDap.js` + `ReplicaSetsItem-BdWMzHv1.js`）。
 *
 * 原版 v4.3.7.3 的结构（43，30895 + 构建产物逐字）：
 *   `div.rs-root` → `div.rs-root__body rs-root__body--{full|narrow|chip}`
 *   宽 ≥1280 full ： `div.main[style=width:…px]`（`div.rs-head` 标题 +「最大历史版本数 N」；
 *                   `div.replicasets-wrapper` → `ul.el-timeline.rs-timeline`，每个版本一个
 *                   `ReplicaSetsItem`，**只有选中行下面嵌事件区**）
 *                 + `div.splitter[role=separator]`（拖拽改宽，键盘 ←/→ 16px）
 *   960–1280 narrow：`div.narrow-col`（168px）`div.narrow-row`：
 *                   状态圆点 / `#rev` / 时间 / 「当前」徽标 + 3 个图标按钮（回滚 / YAML / 删除）
 *   <960 chip      ：`div.compact-bar`（96px；KbDisclosure「N 个发布版本 · 点击展开」面板里
 *                   仍是完整时间线 + 竖排 `#rev` 芯片条）
 *   右栏永远是容器组 `PodsRootCard`，在它上面叠一条 `div.pods-head`：
 *     「副本集 <名> 对应的容器组」+（非当前版本时）「回滚到 #N」+「删除容器组」+（已缩容时）
 *     「正在查看发布版本 #N · 该版本可能已缩容」。
 *
 * 回滚口径（原版 ht()）：确认「是否回滚到此版本？」→ PUT 整个 workload（body 由
 * `buildRollbackBody` 构造）→ 成功 `Notification({type:'success',title:'回滚',
 * message:'已发起回滚，正在等待 N 个副本就绪。',duration:6000,showClose:true})`。
 *
 * ⚠️ 未复刻（记台账）：原版 SSE（`kbPageRegisterSseListener`）命中的 `kb_flashing` 与
 *    「容器宽变化时整块 kb-pulse-glow 6 秒」—— 本仓没有 SSE 通道（grep EventSource 0 处）。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import { ElMessageBox, ElNotification } from '#/adapter/element-plus';
import DetailIcon from '#/components/DetailIcon.vue';
import { formatRelativeTime } from '#/utils/diagnostics-format';

import {
  clampLeftWidth,
  columnMode,
  DEPLOY_HISTORY_WIDTH_KEY,
  dragWidth,
  loadWidth,
  narrowWidth,
  NUDGE_STEP,
} from '../leftColumnLayout';
import {
  buildRollbackBody,
  pickRevisions,
  revisionOf,
} from '../workloadRelations';
import EventsRegardingObject from './EventsRegardingObject.vue';
import PodsRootCard from './PodsRootCard.vue';

defineOptions({ name: 'ReplicaSetsPanel' });

const props = defineProps<{
  /** 集群 uid。 */
  clusterId: string;
  /** 容器组列表（右栏）。 */
  pods: any[];
  /** 该 Deployment 的副本集（原始 apiserver 响应）。 */
  replicaSets: any[];
  /** 回滚中。 */
  rollingBack?: boolean;
  /** Deployment 对象。 */
  workload: any;
}>();

const emit = defineEmits<{
  /** 调试容器（透传 PodsRootCard 的 debug-pod）。 */
  debugPod: [payload: any];
  /** 删除容器组。 */
  removePod: [payload: { name: string; namespace: string }];
  /** 删除某个版本的副本集。 */
  removeReplicaSet: [payload: { name: string }];
  /** 回滚到某个版本（携带 PUT 请求体）。 */
  rollback: [payload: { body: any; revision: number }];
  /** 查看容器组 YAML。 */
  viewPodYaml: [payload: { pod: any }];
  /** 查看副本集 YAML。 */
  viewReplicaSetYaml: [payload: { replicaSet: any }];
}>();

// ---------------------------------------------------------------------------
// 布局：容器宽 → 三态；左栏宽（localStorage / 拖拽 / 键盘）
// ---------------------------------------------------------------------------

const root = ref<HTMLElement | null>(null);
const containerWidth = ref(0);
const mode = ref<'chip' | 'full' | 'narrow'>('full');
const leftWidth = ref(loadWidth(safeStorageGet(DEPLOY_HISTORY_WIDTH_KEY)));
const dragging = ref(false);

function safeStorageGet(key: string): null | string {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeStorageSet(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // 无痕模式之类 ⇒ 忽略（原版同样只 try/catch）
  }
}

function measure() {
  const width = root.value?.clientWidth ?? 0;
  containerWidth.value = width;
  const next = columnMode(width);
  if (next !== mode.value) mode.value = next;
  if (width > 0) leftWidth.value = clampLeftWidth(leftWidth.value, width);
}

let resizeObserver: ResizeObserver | undefined;

// 拖拽（原版 onDragStart / detachDragListeners）
let dragCleanup: (() => void) | undefined;

function onDragStart(event: Event) {
  dragging.value = true;
  const onMove = (e: Event) => {
    const left = root.value?.getBoundingClientRect().left ?? 0;
    const x =
      'touches' in e
        ? ((e as TouchEvent).touches[0]?.clientX ?? 0)
        : (e as MouseEvent).clientX;
    leftWidth.value = dragWidth(x, left, containerWidth.value);
  };
  const onEnd = () => {
    dragging.value = false;
    safeStorageSet(DEPLOY_HISTORY_WIDTH_KEY, String(leftWidth.value));
    detachDragListeners();
  };
  dragCleanup = () => {
    document.removeEventListener('mousemove', onMove);
    document.removeEventListener('mouseup', onEnd);
    document.removeEventListener('touchmove', onMove);
    document.removeEventListener('touchend', onEnd);
  };
  document.addEventListener('mousemove', onMove);
  document.addEventListener('mouseup', onEnd);
  document.addEventListener('touchmove', onMove, { passive: false });
  document.addEventListener('touchend', onEnd);
  (event as Event & { preventDefault?: () => void }).preventDefault?.();
}

function detachDragListeners() {
  dragCleanup?.();
  dragCleanup = undefined;
}

function nudge(direction: -1 | 1) {
  leftWidth.value = clampLeftWidth(
    leftWidth.value + direction * NUDGE_STEP,
    containerWidth.value,
  );
  safeStorageSet(DEPLOY_HISTORY_WIDTH_KEY, String(leftWidth.value));
}

onMounted(() => {
  measure();
  if (typeof ResizeObserver !== 'undefined' && root.value) {
    resizeObserver = new ResizeObserver(() => measure());
    resizeObserver.observe(root.value);
  }
});

onBeforeUnmount(() => {
  resizeObserver?.disconnect();
  resizeObserver = undefined;
  detachDragListeners();
});

// ---------------------------------------------------------------------------
// 数据：版本列表（倒序）+ 选中行
// ---------------------------------------------------------------------------

const revisions = computed(() =>
  pickRevisions(props.replicaSets, props.workload),
);

const historyLimit = computed(() => {
  const raw = props.workload?.spec?.revisionHistoryLimit;
  return raw === null || raw === undefined ? null : Number(raw);
});

const revisionText = (rs: any) => String(revisionOf(rs) ?? '-');

const currentRevision = computed(() => {
  const raw =
    props.workload?.metadata?.annotations?.[
      'deployment.kubernetes.io/revision'
    ];
  return raw === undefined || raw === null ? '-' : String(raw);
});

function isCurrentRevision(rs: any): boolean {
  return revisionText(rs) === currentRevision.value;
}

/** 选中的版本（原版 current）；初始 = 当前版本，用户点过之后保留选择。 */
const selectedName = ref('');
const selected = computed<any>(() => {
  const rows = revisions.value;
  const hit = rows.find((r) => r.replicaSetName === selectedName.value);
  return (
    hit?.replicaSet ??
    rows.find((r) => r.isCurrent)?.replicaSet ??
    rows[0]?.replicaSet ??
    null
  );
});

const selectedRevision = computed(() =>
  selected.value ? revisionText(selected.value) : '-',
);
const isSelectedCurrent = computed(
  () => !!selected.value && isCurrentRevision(selected.value),
);
const canRollbackSelected = computed(
  () => !!selected.value && !isSelectedCurrent.value,
);

/** 原版 historyNotice：非当前版本且该副本集期望副本数为 0 才提示「可能已缩容」。 */
const historyNotice = computed(() => {
  if (
    canRollbackSelected.value &&
    Number(selected.value?.status?.replicas ?? 0) <= 0
  ) {
    return `正在查看发布版本 #${selectedRevision.value} · 该版本可能已缩容`;
  }
  return '';
});

/** 行是否选中（未手选过时 = 当前版本，与原版 current 的默认值一致）。 */
function isRowSelected(rs: any): boolean {
  return (
    String(selected.value?.metadata?.name ?? '') ===
    String(rs?.metadata?.name ?? '')
  );
}

function selectReplicaSet(rs: any) {
  selectedName.value = String(rs?.metadata?.name ?? '');
}

// compact 面板（chip 模式下的「N 个发布版本 · 点击展开」）
const compactOpen = ref(false);

function selectFromCompact(rs: any) {
  selectReplicaSet(rs);
  compactOpen.value = false;
}

// ---------------------------------------------------------------------------
// 状态圆点（narrow 模式）：原版 ft() 的四个档 ↔ i18n 文案
// ---------------------------------------------------------------------------

type Tone = 'danger' | 'info' | 'success' | 'warning';

const TONE_LABEL: Record<Tone, string> = {
  danger: '异常',
  info: '已缩容',
  success: '正常',
  warning: '进行中',
};

function toneOf(rs: any): Tone {
  const replicas = Number(rs?.status?.replicas ?? 0);
  const ready = Number(rs?.status?.readyReplicas ?? 0);
  if (replicas === 0) return 'info';
  if (ready === replicas) return 'success';
  if (ready === 0) return 'danger';
  return 'warning';
}

function rowLabel(rs: any): string {
  return `版本 #${revisionText(rs)} · ${TONE_LABEL[toneOf(rs)]}`;
}

// ---------------------------------------------------------------------------
// 动作：回滚 / 查看 YAML / 删除
// ---------------------------------------------------------------------------

function rollbackTo(rs: any) {
  const revision = Number(revisionOf(rs) ?? -1);
  emit('rollback', {
    body: buildRollbackBody(props.workload, rs),
    revision,
  });
}

/** 原版两处回滚都走同一个 ht()：确认 → PUT → Notification。这里由父组件落库后回执。 */
async function confirmRollback(rs: any) {
  try {
    await ElMessageBox.confirm('是否回滚到此版本？', '确认', {
      cancelButtonText: '取消',
      confirmButtonText: '确定',
      type: 'warning',
    });
  } catch {
    return;
  }
  rollbackTo(rs);
}

/** 回滚成功后的通知（原版 rt({type:'success', title: e('undo'), message: …})）。 */
function notifyRollbackDone() {
  const desired = Number(props.workload?.spec?.replicas ?? 0);
  ElNotification({
    duration: 6000,
    message: `已发起回滚，正在等待 ${desired} 个副本就绪。`,
    showClose: true,
    title: '回滚',
    type: 'success',
  });
}

defineExpose({ notifyRollbackDone, confirmRollback });

function viewYamlOf(rs: any) {
  emit('viewReplicaSetYaml', { replicaSet: rs });
}

function removeReplicaSet(rs: any) {
  emit('removeReplicaSet', { name: String(rs?.metadata?.name ?? '') });
}

/** 当前选中副本集名下的容器组（DeletePodsInRs：删该副本集的全部容器组）。 */
const podsOfSelected = computed<any[]>(() => {
  const uid = String(selected.value?.metadata?.uid ?? '');
  const prefix = `${String(selected.value?.metadata?.name ?? '')}-`;
  return (props.pods ?? []).filter((p: any) => {
    const owners: any[] = p?.metadata?.ownerReferences ?? [];
    if (uid && owners.some((o: any) => String(o?.uid ?? '') === uid))
      return true;
    return uid === '' && String(p?.metadata?.name ?? '').startsWith(prefix);
  });
});

/** 右栏只显示「选中版本」的容器组（原版 ReplicaSets 把选定副本集的 labels/ownerUid 传给 Pods）。 */
const podsOfSelectedList = computed<any[]>(() =>
  selected.value ? podsOfSelected.value : (props.pods ?? []),
);

function removePodsInSelectedRs() {
  for (const p of podsOfSelected.value) {
    emit('removePod', {
      name: String(p?.metadata?.name ?? ''),
      namespace: String(
        p?.metadata?.namespace ?? selected.value?.metadata?.namespace ?? '',
      ),
    });
  }
}

// 选中行若被删掉 ⇒ 回退到当前版本（原版 refresh 后 current 由父组件回填）。
watch(
  () => revisions.value.map((r) => r.replicaSetName).join(','),
  () => {
    if (
      selectedName.value &&
      !revisions.value.some((r) => r.replicaSetName === selectedName.value)
    ) {
      selectedName.value = '';
    }
  },
);

/** 期望 / 就绪副本数。 */
function counts(rs: any): { desired: number; ready: number } {
  return {
    desired: Number(rs?.status?.replicas ?? rs?.spec?.replicas ?? 0),
    ready: Number(rs?.status?.readyReplicas ?? 0),
  };
}

const narrowPx = narrowWidth();
</script>

<template>
  <div ref="root" class="rs-root height-full card">
    <div class="rs-root__body" :class="`rs-root__body--${mode}`">
      <!-- full：左栏时间线 + splitter -->
      <template v-if="mode === 'full'">
        <div class="main" :style="{ width: `${leftWidth}px` }">
          <div class="rs-head">
            <el-tooltip
              content="按 Deployment 的修订版本回滚：每个发布版本对应一个副本集，选中后可查看其容器组或回滚到该版本。"
              placement="top"
              :show-after="300"
            >
              <span class="rs-head__title">发布版本</span>
            </el-tooltip>
            <el-tooltip
              v-if="historyLimit !== null"
              content="Kubernetes 为回滚保留的旧副本集数量（spec.revisionHistoryLimit）。"
              placement="top"
              :show-after="300"
            >
              <el-tag effect="plain" size="small" type="info">
                最大历史版本数 {{ historyLimit }}
              </el-tag>
            </el-tooltip>
          </div>

          <div class="replicasets-wrapper">
            <el-empty
              v-if="revisions.length === 0"
              description="没有找到副本集"
              :image-size="48"
            />
            <el-timeline v-else class="rs-timeline">
              <el-timeline-item
                v-for="row in revisions"
                :key="`r${row.replicaSetName}`"
                class="rs-timeline__item"
                hide-timestamp
                placement="top"
                size="large"
                :type="row.isCurrent ? 'primary' : 'info'"
              >
                <div class="rs-item">
                  <div class="rs__inner">
                    <div class="rs__meta">
                      <span>
                        已创建<span class="kb-colon"></span>
                        <span class="rs-time">{{
                          formatRelativeTime(row.creationTimestamp)
                        }}</span>
                      </span>
                      <el-tooltip
                        v-if="!row.isCurrent"
                        content="非当前版本"
                        placement="top"
                        :show-after="200"
                      >
                        <el-tag
                          class="rs__tag"
                          effect="plain"
                          size="small"
                          type="info"
                        >
                          #{{ row.revision }} 非当前版本
                        </el-tag>
                      </el-tooltip>
                    </div>

                    <div
                      class="item replicaset-row"
                      :class="[
                        isCurrentRevision(row.replicaSet)
                          ? 'info-row'
                          : `${toneOf(row.replicaSet)}-row`,
                        {
                          'replicaset-row--plain': !isRowSelected(
                            row.replicaSet,
                          ),
                        },
                      ]"
                      :aria-label="`副本集版本 ${row.replicaSetName}, ${TONE_LABEL[toneOf(row.replicaSet)]}`"
                      :aria-pressed="isRowSelected(row.replicaSet)"
                      role="button"
                      tabindex="0"
                      @click="selectReplicaSet(row.replicaSet)"
                      @keydown.enter.prevent="selectReplicaSet(row.replicaSet)"
                      @keydown.space.prevent="selectReplicaSet(row.replicaSet)"
                    >
                      <div class="rs__head">
                        <div class="rs__title sle">
                          {{ row.replicaSetName }}
                        </div>
                        <div class="rs__rev text-mono">#{{ row.revision }}</div>
                      </div>
                      <div class="rs__counts text-mono">
                        <span>期望: {{ counts(row.replicaSet).desired }}</span>
                        <span>就绪: {{ counts(row.replicaSet).ready }}</span>
                        <span
                          class="rs__status"
                          :class="`rs__status--${toneOf(row.replicaSet)}`"
                        >
                          <span>{{ TONE_LABEL[toneOf(row.replicaSet)] }}</span>
                        </span>
                      </div>
                      <div class="rs__actions" @click.stop>
                        <el-button
                          v-if="!row.isCurrent"
                          class="rs__action"
                          plain
                          size="small"
                          type="warning"
                          @click.stop="confirmRollback(row.replicaSet)"
                        >
                          <DetailIcon name="refresh" :size="14" />
                          <span>回滚</span>
                        </el-button>
                        <el-button
                          class="rs__action"
                          plain
                          size="small"
                          type="info"
                          @click.stop="viewYamlOf(row.replicaSet)"
                        >
                          YAML
                        </el-button>
                        <el-button
                          class="rs__action"
                          plain
                          size="small"
                          type="danger"
                          @click.stop="removeReplicaSet(row.replicaSet)"
                        >
                          删除
                        </el-button>
                      </div>
                    </div>

                    <el-tooltip
                      v-if="row.images.length > 0"
                      :content="row.images[0]!.image"
                      placement="top"
                      :show-after="200"
                    >
                      <el-button class="rs__image-trigger" size="small" text>
                        <span class="sle">{{ row.images[0]!.image }}</span>
                      </el-button>
                    </el-tooltip>
                  </div>

                  <div
                    v-if="isRowSelected(row.replicaSet)"
                    class="rs-timeline__events"
                  >
                    <EventsRegardingObject
                      :cluster-id="clusterId"
                      :namespace="row.replicaSet?.metadata?.namespace ?? ''"
                      :regarding-name="row.replicaSetName"
                      :regarding-uid="row.replicaSet?.metadata?.uid ?? ''"
                    />
                  </div>
                </div>
              </el-timeline-item>
            </el-timeline>
          </div>
        </div>

        <div
          class="splitter"
          :class="{ 'splitter--dragging': dragging }"
          aria-label="拖拽调整宽度"
          aria-orientation="vertical"
          role="separator"
          tabindex="0"
          title="拖拽调整宽度"
          @keydown.left.prevent="nudge(-1)"
          @keydown.right.prevent="nudge(1)"
          @mousedown="onDragStart"
          @touchstart.prevent="onDragStart"
        >
          <span class="splitter__grip"></span>
        </div>
      </template>

      <!-- narrow：168px 紧凑列 -->
      <template v-else-if="mode === 'narrow'">
        <div class="narrow-col" :style="{ width: `${narrowPx}px` }">
          <div class="narrow-col__head">
            <el-tooltip
              content="按 Deployment 的修订版本回滚：每个发布版本对应一个副本集，选中后可查看其容器组或回滚到该版本。"
              placement="top"
              :show-after="300"
            >
              <span class="narrow-col__title">发布版本</span>
            </el-tooltip>
            <span class="narrow-col__count">{{ revisions.length }}</span>
          </div>
          <div class="narrow-col__items">
            <div v-if="revisions.length === 0" class="narrow-col__empty">
              没有找到副本集
            </div>
            <div
              v-for="row in revisions"
              :key="`nw${row.replicaSetName}`"
              class="narrow-row"
              :class="{
                'is-current': row.isCurrent,
                'is-selected': isRowSelected(row.replicaSet),
              }"
              @click="selectReplicaSet(row.replicaSet)"
            >
              <button
                class="narrow-row__select"
                type="button"
                :aria-label="rowLabel(row.replicaSet)"
                :aria-pressed="isRowSelected(row.replicaSet)"
                :title="row.replicaSetName"
              >
                <span
                  class="narrow-row__dot"
                  :class="`narrow-row__dot--${toneOf(row.replicaSet)}`"
                ></span>
                <span class="narrow-row__rev">#{{ row.revision }}</span>
                <span class="narrow-row__time">{{
                  formatRelativeTime(row.creationTimestamp)
                }}</span>
                <span v-if="row.isCurrent" class="narrow-row__current"
                  >当前</span
                >
              </button>
              <div class="narrow-row__actions">
                <el-button
                  v-if="!row.isCurrent"
                  class="narrow-row__action"
                  plain
                  size="small"
                  :aria-label="`回滚到 #${row.revision}`"
                  :title="`回滚到 #${row.revision}`"
                  type="warning"
                  @click.stop="confirmRollback(row.replicaSet)"
                >
                  <DetailIcon name="refresh" :size="14" />
                </el-button>
                <el-button
                  class="narrow-row__action"
                  plain
                  size="small"
                  aria-label="查看副本集 YAML"
                  title="查看副本集 YAML"
                  type="info"
                  @click.stop="viewYamlOf(row.replicaSet)"
                >
                  <DetailIcon name="document" :size="14" />
                </el-button>
                <el-button
                  class="narrow-row__action"
                  plain
                  size="small"
                  aria-label="删除副本集"
                  title="删除副本集"
                  type="danger"
                  @click.stop="removeReplicaSet(row.replicaSet)"
                >
                  <DetailIcon name="delete" :size="14" />
                </el-button>
              </div>
            </div>
          </div>
        </div>
      </template>

      <!-- chip：96px 竖排芯片条 + 展开面板（完整时间线） -->
      <template v-else>
        <div class="compact-bar">
          <div class="compact-bar__disclosure">
            <span class="compact-bar__disclosure-hint">
              {{ revisions.length }} 个发布版本 · 点击展开
            </span>
            <el-button
              link
              size="small"
              type="primary"
              @click="compactOpen = !compactOpen"
            >
              {{ compactOpen ? '收起' : '展开' }}
            </el-button>
          </div>
          <div v-if="compactOpen" class="compact-bar__panel">
            <el-timeline class="rs-timeline">
              <el-timeline-item
                v-for="row in revisions"
                :key="`cp${row.replicaSetName}`"
                hide-timestamp
                placement="top"
                size="large"
                :type="row.isCurrent ? 'primary' : 'info'"
              >
                <div
                  class="item replicaset-row"
                  :class="[
                    isCurrentRevision(row.replicaSet)
                      ? 'info-row'
                      : `${toneOf(row.replicaSet)}-row`,
                  ]"
                  role="button"
                  tabindex="0"
                  @click="selectFromCompact(row.replicaSet)"
                  @keydown.enter.prevent="selectFromCompact(row.replicaSet)"
                  @keydown.space.prevent="selectFromCompact(row.replicaSet)"
                >
                  <div class="rs__head">
                    <div class="rs__title sle">{{ row.replicaSetName }}</div>
                    <div class="rs__rev text-mono">#{{ row.revision }}</div>
                  </div>
                </div>
              </el-timeline-item>
            </el-timeline>
          </div>
          <div class="compact-bar__items">
            <div
              v-for="row in revisions"
              :key="`cb${row.replicaSetName}`"
              class="compact-bar__item"
              :class="{
                'is-current': row.isCurrent,
                'is-selected': isRowSelected(row.replicaSet),
              }"
              :aria-label="`#${row.revision}`"
              :aria-pressed="isRowSelected(row.replicaSet)"
              role="button"
              tabindex="0"
              @click.stop="selectReplicaSet(row.replicaSet)"
              @keydown.enter.prevent="selectReplicaSet(row.replicaSet)"
              @keydown.space.prevent="selectReplicaSet(row.replicaSet)"
            >
              <span class="compact-bar__rev">#{{ row.revision }}</span>
              <span v-if="row.isCurrent" class="compact-bar__current"
                >当前</span
              >
            </div>
          </div>
        </div>
      </template>

      <!-- 右栏：容器组（pods-head 叠在 PodsRootCard 上面） -->
      <div class="rs-root__pods">
        <div class="pods-head">
          <div class="pods-head__label">
            副本集
            <el-tooltip
              :content="String(selected?.metadata?.name ?? '')"
              placement="top"
              :show-after="200"
            >
              <span class="pods-head__name">{{
                selected?.metadata?.name ?? ''
              }}</span>
            </el-tooltip>
            对应的容器组
          </div>
          <div class="pods-head__actions">
            <el-button
              v-if="canRollbackSelected"
              class="pods-head__rollback"
              size="small"
              text
              type="warning"
              @click="confirmRollback(selected)"
            >
              <DetailIcon name="refresh" :size="14" />
              <span>回滚到 #{{ selectedRevision }}</span>
            </el-button>
            <el-popconfirm
              title="删除该副本集对应的所有容器组"
              width="300px"
              @confirm="removePodsInSelectedRs"
            >
              <template #reference>
                <el-button
                  aria-label="删除容器组"
                  size="small"
                  text
                  title="删除容器组"
                  type="info"
                >
                  <DetailIcon name="delete" :size="14" />
                  <span>删除容器组</span>
                </el-button>
              </template>
            </el-popconfirm>
          </div>
        </div>

        <div v-if="historyNotice" class="pods-head__notice">
          <span>{{ historyNotice }}</span>
        </div>

        <PodsRootCard
          :cluster-id="clusterId"
          :pods="podsOfSelectedList"
          show-revision
          @debug-pod="emit('debugPod', $event)"
          @remove-pod="emit('removePod', $event)"
          @view-yaml="emit('viewPodYaml', $event)"
        />
      </div>
    </div>
  </div>
</template>

<style scoped>
.rs-root {
  height: 100%;
}

.rs-root__body {
  display: flex;
  height: 100%;
  overflow: hidden;
}

.rs-root__pods {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}

.main {
  flex-shrink: 0;
  min-width: 0;
  overflow: hidden;
}

.rs-head {
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
  padding: var(--kb-space-1, 4px) var(--kb-space-2, 8px);
  margin: 0 8px 8px 0;
  background-color: var(--el-fill-color);
  border-radius: var(--kb-radius-sm, 4px);
}

.rs-head__title {
  font-size: 14px;
  font-weight: 600;
}

.replicasets-wrapper {
  height: calc(100% - 40px);
  padding-right: var(--kb-space-2, 8px);
  overflow: hidden auto;
}

.rs-timeline {
  padding-right: 10px;
  padding-left: 10px;
}

.rs-timeline__item {
  padding-bottom: 15px;
}

.rs-timeline__events {
  margin-top: var(--kb-space-1, 4px);
}

.splitter {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 8px;
  cursor: col-resize;
  border-radius: var(--kb-radius-sm, 4px);
  transition: background-color 150ms ease;
}

.splitter:hover,
.splitter:focus-visible,
.splitter--dragging {
  outline: none;
  background-color: var(--el-color-primary-light-8);
}

.splitter__grip {
  width: 2px;
  height: 28px;
  background-color: var(--el-border-color);
  border-radius: 2px;
}

.splitter:hover .splitter__grip,
.splitter--dragging .splitter__grip {
  background-color: var(--el-color-primary);
}

.narrow-col {
  display: flex;
  flex-shrink: 0;
  flex-direction: column;
  min-width: 0;
  overflow: hidden;
}

.narrow-col__head {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: space-between;
  padding: 4px 8px;
  margin: 0 8px 4px 0;
  background-color: var(--el-fill-color);
  border-radius: 4px;
}

.narrow-col__title {
  font-size: 14px;
  font-weight: 600;
}

.narrow-col__count {
  font-size: 11px;
  color: var(--el-text-color-secondary);
}

.narrow-col__items {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-height: 0;
  padding-right: 8px;
  overflow-y: auto;
}

.narrow-col__empty {
  padding: 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.narrow-row {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 4px;
  cursor: pointer;
  background-color: var(--el-fill-color-light);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 4px;
  transition:
    border-color 150ms ease,
    background-color 150ms ease;
}

.narrow-row:hover {
  border-color: var(--el-color-primary);
}

.narrow-row.is-current {
  background-color: var(--el-color-primary-light-9);
  border-color: var(--el-color-primary-light-7);
}

.narrow-row.is-selected {
  background-color: var(--el-color-primary-light-9);
  border-color: var(--el-color-primary);
  box-shadow: inset 3px 0 0 0 var(--el-color-primary);
}

.narrow-row__select {
  display: flex;
  gap: 2px;
  align-items: center;
  width: 100%;
  min-width: 0;
  padding: 2px;
  margin: 0;
  font: inherit;
  font-size: 12px;
  color: var(--el-text-color-regular);
  text-align: left;
  cursor: pointer;
  background: transparent;
  border: 0;
}

.narrow-row__dot {
  flex-shrink: 0;
  width: 6px;
  height: 6px;
  background-color: var(--el-border-color-darker);
  border-radius: 50%;
}

.narrow-row__dot--success {
  background-color: var(--el-color-success);
}

.narrow-row__dot--warning {
  background-color: var(--el-color-warning);
}

.narrow-row__dot--danger {
  background-color: var(--el-color-danger);
}

.narrow-row__dot--info {
  background-color: var(--el-text-color-secondary);
}

.narrow-row__rev {
  flex-shrink: 0;
  font-family: var(--el-font-family-monospace, monospace);
  font-size: 13px;
  font-weight: 600;
}

.narrow-row__time {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 11px;
  color: var(--el-text-color-secondary);
  white-space: nowrap;
}

.narrow-row__current {
  flex-shrink: 0;
  padding: 0 3px;
  font-size: 11px;
  font-weight: 600;
  color: var(--el-color-primary);
  background-color: var(--el-color-primary-light-9);
  border-radius: 999px;
}

.narrow-row__actions {
  display: flex;
  gap: 4px;
  align-items: center;
  justify-content: flex-end;
}

.narrow-row__actions .narrow-row__action {
  padding-right: 7px;
  padding-left: 7px;
  margin: 0;
}

.compact-bar {
  display: flex;
  flex-shrink: 0;
  flex-direction: column;
  width: 96px;
  padding-right: 4px;
  overflow: hidden auto;
}

.compact-bar__disclosure {
  display: flex;
  flex-direction: column;
  margin-bottom: 4px;
  font-size: 11px;
  color: var(--el-text-color-secondary);
}

.compact-bar__disclosure-hint {
  line-height: 1.2;
}

.compact-bar__panel {
  max-height: 60vh;
  padding: 4px;
  margin-bottom: 4px;
  overflow-y: auto;
  background: var(--el-bg-color-overlay);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 4px;
}

.compact-bar__items {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.compact-bar__item {
  display: flex;
  flex-direction: column;
  gap: 2px;
  align-items: center;
  padding: 3px 0;
  font-family: var(--el-font-family-monospace, monospace);
  font-size: 12px;
  color: var(--el-text-color-secondary);
  text-align: center;
  cursor: pointer;
  outline: none;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 4px;
  transition: all 150ms ease;
}

.compact-bar__item:hover {
  border-color: var(--el-color-primary);
}

.compact-bar__item.is-current {
  font-weight: 600;
  color: var(--el-color-primary);
  background-color: var(--el-color-primary-light-9);
}

.compact-bar__item.is-selected {
  color: #fff;
  background-color: var(--el-color-primary);
  border-color: var(--el-color-primary);
}

.compact-bar__current {
  padding: 1px 4px;
  font-size: 10px;
  line-height: 1.2;
  color: var(--el-color-primary);
  background-color: var(--el-color-primary-light-9);
  border-radius: 999px;
}

.compact-bar__item.is-selected .compact-bar__current {
  color: #fff;
  background-color: transparent;
}

.pods-head {
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
  min-width: 0;
  margin: 5px 0;
  font-size: 12px;
  line-height: 24px;
}

.pods-head__label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pods-head__name {
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.pods-head__actions {
  display: flex;
  flex-shrink: 0;
  gap: 4px;
  align-items: center;
}

.pods-head__rollback {
  margin: 0;
}

.pods-head__notice {
  display: flex;
  gap: 4px;
  align-items: center;
  margin-bottom: 4px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

/* ---- 版本条目（原版 ReplicaSetsItem 的样式）---- */

.rs__inner {
  padding-bottom: 4px;
}

.rs__meta {
  display: flex;
  gap: 6px;
  align-items: center;
  margin-bottom: 6px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.rs__tag {
  max-width: 160px;
  overflow: hidden;
  text-overflow: ellipsis;
}

.item {
  padding: 6px 10px;
  font-family: var(--el-font-family-monospace, monospace);
  cursor: pointer;
  outline: none;
  border: 1px solid transparent;
  border-radius: 6px;
  transition:
    background-color 200ms ease,
    border-color 200ms ease;
}

.rs__head {
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
  line-height: 20px;
}

.rs__title {
  min-width: 0;
  font-size: 13px;
}

.rs__rev {
  flex-shrink: 0;
  font-size: 12px;
  opacity: 0.8;
}

.rs__counts {
  display: flex;
  gap: 10px;
  align-items: center;
  font-size: 12px;
  line-height: 22px;
}

.rs__status {
  display: inline-flex;
  gap: 3px;
  align-items: center;
  padding: 0 6px;
  margin-left: auto;
  font-size: 11px;
  font-weight: 600;
  border-radius: 999px;
}

.rs__status--success {
  color: var(--el-color-success);
  background: var(--el-color-success-light-9);
}

.rs__status--warning {
  color: var(--el-color-warning);
  background: var(--el-color-warning-light-9);
}

.rs__status--danger {
  color: var(--el-color-danger);
  background: var(--el-color-danger-light-9);
}

.rs__status--info {
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color);
}

.rs__actions {
  display: flex;
  gap: 4px;
  align-items: center;
  margin-top: 4px;
}

.rs__action {
  margin: 0;
}

.rs__image-trigger {
  justify-content: flex-start;
  width: 100%;
  min-width: 0;
  padding: 0 2px;
  margin-top: 2px;
  overflow: hidden;
  font-size: 11px;
  color: var(--el-text-color-secondary);
}

.rs__image-trigger > span {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.item.success-row {
  color: var(--el-color-success);
  background: var(--el-color-success-light-9);
  border-color: var(--el-color-success-light-7);
}

.item.warning-row {
  color: var(--el-color-warning);
  background: var(--el-color-warning-light-9);
  border-color: var(--el-color-warning-light-7);
}

.item.danger-row {
  color: var(--el-color-danger);
  background: var(--el-color-danger-light-9);
  border-color: var(--el-color-danger-light-7);
}

.item.info-row {
  color: var(--el-text-color-regular);
  background: var(--el-fill-color-light);
  border-color: var(--el-border-color-lighter);
}

.item.replicaset-row--plain {
  background: transparent;
}

.item.success-row-plain:hover {
  background: var(--el-color-success-light-9);
}

.item.warning-row-plain:hover {
  background: var(--el-color-warning-light-9);
}

.item.danger-row-plain:hover {
  background: var(--el-color-danger-light-9);
}

.item.info-row-plain:hover {
  background: var(--el-fill-color-light);
}

.item[aria-pressed='true'] {
  font-weight: 600;
  border-color: currentcolor;
  box-shadow: inset 3px 0 0 0 currentcolor;
}

.sle {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.kb-colon::after {
  content: ':';
}

.rs-time {
  color: var(--el-text-color-secondary);
}
</style>
