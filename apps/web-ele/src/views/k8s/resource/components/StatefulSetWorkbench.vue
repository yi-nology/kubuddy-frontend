<script setup lang="ts">
/**
 * StatefulSet 详情页「发布版本」工作台（原版 `StatefulSetWorkbench-BRVFnt3U.js` +
 * `RevisionList-C7_ma8eW.js` + `RevisionDetailDrawer-BYcKfp4o.js`，v4.3.7.3）。
 *
 * 原版结构（43，30895 实测 + 构建产物逐字）：
 *   `div.sts-workbench` → `div.sts-workbench__body`：
 *     · 宽 ≥960（full / narrow）：`rev-list rev-list--{full|narrow} sts-workbench__left`
 *       （full 宽 = localStorage `kuboard-statefulset-history-width`，narrow 固定 168px）
 *       ＋（仅 full）`div.sts-workbench__splitter[role=separator]`（键盘 ←/→ 16px）
 *     · 宽 <960（chip）：`rev-list rev-list--chip`（无左栏，芯片条在容器内）
 *   ＋ `div.pods-root sts-workbench__pods`（容器组列表，`podsHeader` 槽里放 8px 间隙）。
 *
 * 断点与原版 Deployment 面板同一个：`<960 chip / <1280 narrow / 否则 full`
 * （由 `leftColumnLayout.columnMode` 提供）。
 *
 * 版本条目（原版 RevisionList）：
 *   · full：`rev-card rev-card--all`（全部容器组 N 个）+ 每个版本
 *       `rev-card`（`#rev` `shortId` 标签 / 时间 · N 个容器组 / 镜像 / 「查看版本参数 ›」）；
 *   · narrow：`rev-narrow__all` + 每行 `rev-narrow__row`（状态圆点 / `#rev` / 时间 /
 *       「当前」徽标 / 「查看版本参数 ›」按钮）；
 *   · chip：`rev-chips__disclosure`（KbDisclosure 展开完整 full 列表）+ `rev-chip` 芯片。
 *
 * ⚠️ 未复刻（记台账）：版本详情抽屉（原版 `RevisionDetailDrawer`，420px rtl 抽屉）——
 *    本仓没有该抽屉的对拍数据，本轮只保留「查看版本参数 ›」按钮（点击进详情抽屉的入口
 *    暂以 `open-detail` 事件抛出，父组件未接）。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import { formatRelativeTime } from '#/utils/diagnostics-format';

import {
  clampLeftWidth,
  columnMode,
  dragWidth,
  loadWidth,
  narrowWidth,
  NUDGE_STEP,
  STS_HISTORY_WIDTH_KEY,
} from '../leftColumnLayout';
import PodsRootCard from './PodsRootCard.vue';
import RevisionDetailDrawer from './RevisionDetailDrawer.vue';

defineOptions({ name: 'StatefulSetWorkbench' });

const props = defineProps<{
  /** 集群 uid。 */
  clusterId: string;
  /** controllerrevisions（原始 apiserver 响应）。 */
  controllerRevisions: any[];
  /** 该 StatefulSet 的容器组。 */
  pods: any[];
  /** 选中的版本修订名（空串 = 全部容器组）。 */
  selected: string;
  /** StatefulSet 对象。 */
  workload: any;
}>();

const emit = defineEmits<{
  debugPod: [payload: any];
  openDetail: [payload: any];
  removePod: [payload: { name: string; namespace: string }];
  select: [name: string];
  viewYaml: [payload: { pod: any }];
}>();

// ---------------------------------------------------------------------------
// 布局（与 Deployment 面板同一个纯计算层；localStorage 键不同）
// ---------------------------------------------------------------------------

const root = ref<HTMLElement | null>(null);
const containerWidth = ref(0);
const mode = ref<'chip' | 'full' | 'narrow'>('full');
const leftWidth = ref(loadWidth(safeGet(STS_HISTORY_WIDTH_KEY)));
const dragging = ref(false);

function safeGet(key: string): null | string {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // 私密模式 ⇒ 忽略（原版同样吞掉）
  }
}

const narrowPx = narrowWidth();

function measure() {
  const width = root.value?.clientWidth ?? 0;
  containerWidth.value = width;
  mode.value = columnMode(width);
  if (width > 0) leftWidth.value = clampLeftWidth(leftWidth.value, width);
}

let resizeObserver: ResizeObserver | undefined;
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
    safeSet(STS_HISTORY_WIDTH_KEY, String(leftWidth.value));
    dragCleanup?.();
    dragCleanup = undefined;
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

function nudge(direction: -1 | 1) {
  leftWidth.value = clampLeftWidth(
    leftWidth.value + NUDGE_STEP * direction,
    containerWidth.value,
  );
  safeSet(STS_HISTORY_WIDTH_KEY, String(leftWidth.value));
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
  dragCleanup?.();
  dragCleanup = undefined;
});

// ---------------------------------------------------------------------------
// 版本行（原版 revisionList-cKWD… 的纯函数逐字）
// ---------------------------------------------------------------------------

interface RevisionImage {
  image: string;
  name: string;
}

interface RevisionRow {
  createdAt: string;
  hash: string;
  images: RevisionImage[];
  isCurrent: boolean;
  isUpdate: boolean;
  name: string;
  podCount: number;
  revision: number;
}

function intOf(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.floor(n);
}

/**
 * controllerrevision.data.spec.template.spec 里的容器镜像（init 在前、containers 在后）。
 * 原版卡片用短名（`clickhouse-server:k3s43`），抽屉用全名
 * （`tuxbuddy/clickhouse-server:k3s43`），所以两样都留。
 */
function imagesOf(rev: any): RevisionImage[] {
  const spec = rev?.data?.spec?.template?.spec ?? rev?.data?.spec;
  if (!spec) return [];
  const out: RevisionImage[] = [];
  const push = (list: any) => {
    for (const c of Array.isArray(list) ? list : []) {
      const image = String(c?.image ?? '').trim();
      if (!image) continue;
      out.push({ image, name: String(c?.name ?? '') });
    }
  };
  push(spec.initContainers);
  push(spec.containers);
  return out;
}

/** 卡片上的短镜像名（原版取最后一段）。 */
function shortImage(img: RevisionImage): string {
  return img.image.split('/').pop() ?? img.image;
}

const revisions = computed<RevisionRow[]>(() => {
  const status = props.workload?.status ?? {};
  const currentRevision = String(status.currentRevision ?? '');
  const updateRevision = String(status.updateRevision ?? '');
  const same = currentRevision !== '' && currentRevision === updateRevision;
  const rows = (props.controllerRevisions ?? [])
    .filter((r) => r && typeof r === 'object')
    .map((rev) => {
      const name = String(rev?.metadata?.name ?? '');
      const isCurrent = name !== '' && name === currentRevision;
      const isUpdate = name !== '' && name === updateRevision;
      let podCount = 0;
      if (isUpdate) podCount = intOf(status.updatedReplicas);
      else if (isCurrent) podCount = intOf(status.currentReplicas);
      if (isCurrent && same) podCount = intOf(status.replicas);
      const hashLabel = String(
        rev?.metadata?.labels?.['controller.kubernetes.io/hash'] ?? '',
      );
      return {
        createdAt: String(rev?.metadata?.creationTimestamp ?? ''),
        hash: (hashLabel || name.split('-').pop() || '').slice(0, 6),
        images: imagesOf(rev),
        isCurrent,
        isUpdate,
        name,
        podCount,
        revision: intOf(rev?.revision),
      };
    });
  return rows.toSorted((a, b) => b.revision - a.revision);
});

const historyLimit = computed(() => {
  const raw = props.workload?.spec?.revisionHistoryLimit;
  return typeof raw === 'number' ? raw : null;
});

const podTotal = computed(() => (props.pods ?? []).length);

function isSelected(row: RevisionRow): boolean {
  return props.selected === row.name;
}

function selectRow(row: null | RevisionRow) {
  const next = row ? row.name : null;
  emit('select', props.selected === next || next === null ? '' : next);
}

function toneOf(row: RevisionRow): 'info' | 'success' | 'warning' {
  if (row.isCurrent) return 'success';
  if (row.isUpdate) return 'warning';
  return 'info';
}

const TAG_TEXT: Record<'info' | 'success' | 'warning', string> = {
  info: '历史',
  success: '当前',
  warning: '更新',
};

function tagText(row: RevisionRow): string {
  return TAG_TEXT[toneOf(row)];
}

function rowAriaLabel(row: RevisionRow): string {
  return `#${row.revision} · ${tagText(row)} · ${row.podCount} 个容器组`;
}

function primaryImage(row: RevisionRow): string {
  const first = row.images[0];
  return first ? shortImage(first) : '';
}

// chip 模式的展开面板
const chipsOpen = ref(false);

// 版本详情抽屉（原版 RevisionDetailDrawer，420px rtl）
const drawerOpen = ref(false);
const drawerRow = ref<null | RevisionRow>(null);

function openDetail(row: RevisionRow) {
  drawerRow.value = row;
  drawerOpen.value = true;
  emit('openDetail', row);
}

function onlyPodsOf(row: RevisionRow) {
  selectRow(row);
}

function selectFromChips(row: null | RevisionRow) {
  selectRow(row);
  chipsOpen.value = false;
}

/** 选中行被删/换名 ⇒ 回退到「全部容器组」（原版 watcher）。 */
watch(
  () => revisions.value.map((r) => r.name).join(','),
  () => {
    if (
      props.selected &&
      revisions.value.every((r) => r.name !== props.selected)
    ) {
      emit('select', '');
    }
  },
);
</script>

<template>
  <div ref="root" class="sts-workbench width-full">
    <div
      class="sts-workbench__body"
      :class="
        mode === 'chip'
          ? 'sts-workbench__body--compact'
          : 'sts-workbench__body--split'
      "
    >
      <!-- full：版本卡列表 + splitter -->
      <template v-if="mode === 'full'">
        <div
          class="rev-list rev-list--full sts-workbench__left"
          :style="{ width: `${leftWidth}px` }"
        >
          <div class="rev-list__head">
            <span class="rev-list__title">发布版本</span>
            <span class="rev-list__meta">
              {{
                historyLimit === null
                  ? `共 ${revisions.length} 个`
                  : `共 ${revisions.length} 个 · 上限 ${historyLimit}`
              }}
            </span>
          </div>

          <button
            class="rev-card rev-card--all"
            :class="{ 'is-selected': selected === '' }"
            type="button"
            :aria-pressed="selected === ''"
            @click="selectRow(null)"
          >
            <span class="rev-card__all-label">全部容器组</span>
            <span class="rev-card__all-count">{{ podTotal }} 个</span>
          </button>

          <div v-if="revisions.length === 0" class="rev-list__empty">
            没有发布版本
          </div>

          <div
            v-for="row in revisions"
            :key="row.name || String(row.revision)"
            class="rev-card"
            :class="{
              'is-current': row.isCurrent,
              'is-selected': isSelected(row),
            }"
            :data-testid="`revision-card-${row.revision}`"
          >
            <button
              class="rev-card__main"
              type="button"
              :aria-pressed="isSelected(row)"
              :title="row.name"
              @click="selectRow(row)"
            >
              <span class="rev-card__line">
                <span class="rev-card__rev">#{{ row.revision }}</span>
                <span class="rev-card__hash">{{ row.hash }}</span>
                <el-tag
                  class="rev-card__tag"
                  effect="plain"
                  size="small"
                  :type="
                    row.isCurrent
                      ? 'primary'
                      : row.isUpdate
                        ? 'success'
                        : 'info'
                  "
                >
                  {{ tagText(row) }}
                </el-tag>
              </span>
              <span class="rev-card__line rev-card__line--meta">
                <span>{{ formatRelativeTime(row.createdAt) }}</span>
                <span class="rev-card__dot">·</span>
                <span>{{ row.podCount }} 个容器组</span>
              </span>
              <span
                v-if="primaryImage(row)"
                class="rev-card__image"
                :title="primaryImage(row)"
              >
                {{ primaryImage(row) }}
              </span>
            </button>
            <button
              class="rev-card__detail"
              type="button"
              aria-label="查看版本参数"
              title="查看版本参数"
              @click="openDetail(row)"
            >
              查看版本参数 ›
            </button>
          </div>
        </div>

        <div
          class="sts-workbench__splitter"
          :class="{ 'sts-workbench__splitter--dragging': dragging }"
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
          <span class="sts-workbench__grip"></span>
        </div>
      </template>

      <!-- narrow：168px 紧凑列 -->
      <template v-else-if="mode === 'narrow'">
        <div
          class="rev-list rev-list--narrow sts-workbench__left"
          :style="{ width: `${narrowPx}px` }"
        >
          <div class="rev-narrow">
            <button
              class="rev-narrow__all"
              :class="{ 'is-selected': selected === '' }"
              type="button"
              :aria-pressed="selected === ''"
              title="全部容器组"
              @click="selectRow(null)"
            >
              <span>全部容器组</span>
              <span class="rev-narrow__all-count">{{ podTotal }}</span>
            </button>

            <div v-if="revisions.length === 0" class="rev-list__empty">
              没有发布版本
            </div>

            <div
              v-for="row in revisions"
              :key="`narrow-${row.name || String(row.revision)}`"
              class="rev-narrow__row"
              :class="{
                'is-current': row.isCurrent,
                'is-selected': isSelected(row),
              }"
              :data-testid="`revision-narrow-${row.revision}`"
            >
              <button
                class="rev-narrow__select"
                type="button"
                :aria-label="rowAriaLabel(row)"
                :aria-pressed="isSelected(row)"
                :title="row.name"
                @click="selectRow(row)"
              >
                <span
                  class="rev-narrow__dot"
                  :class="`rev-narrow__dot--${toneOf(row)}`"
                ></span>
                <span class="rev-narrow__rev">#{{ row.revision }}</span>
                <span class="rev-narrow__time">{{
                  formatRelativeTime(row.createdAt)
                }}</span>
                <span v-if="row.isCurrent" class="rev-narrow__current"
                  >当前</span
                >
              </button>
              <button
                class="rev-narrow__detail"
                type="button"
                aria-label="查看版本参数"
                title="查看版本参数"
                @click="openDetail(row)"
              >
                ›
              </button>
            </div>
          </div>
        </div>
      </template>

      <!-- chip：无左栏，芯片条与展开面板落在版本区 -->
      <template v-else>
        <div class="rev-list rev-list--chip sts-workbench__left">
          <div class="rev-chips">
            <div class="rev-chips__disclosure">
              <el-button
                link
                size="small"
                type="primary"
                @click="chipsOpen = !chipsOpen"
              >
                发布版本 {{ revisions.length }} ·
                {{ chipsOpen ? '收起' : '点击展开' }}
              </el-button>
            </div>
            <div v-if="chipsOpen" class="rev-chips__panel">
              <div class="rev-list__head">
                <span class="rev-list__title">发布版本</span>
                <span class="rev-list__meta">
                  {{
                    historyLimit === null
                      ? `共 ${revisions.length} 个`
                      : `共 ${revisions.length} 个 · 上限 ${historyLimit}`
                  }}
                </span>
              </div>
              <div
                v-for="row in revisions"
                :key="`cp-${row.name || String(row.revision)}`"
                class="rev-card"
                :class="{
                  'is-current': row.isCurrent,
                  'is-selected': isSelected(row),
                }"
              >
                <button
                  class="rev-card__main"
                  type="button"
                  :aria-pressed="isSelected(row)"
                  :title="row.name"
                  @click="selectFromChips(row)"
                >
                  <span class="rev-card__line">
                    <span class="rev-card__rev">#{{ row.revision }}</span>
                    <span class="rev-card__hash">{{ row.hash }}</span>
                    <el-tag
                      class="rev-card__tag"
                      effect="plain"
                      size="small"
                      :type="
                        row.isCurrent
                          ? 'primary'
                          : row.isUpdate
                            ? 'success'
                            : 'info'
                      "
                    >
                      {{ tagText(row) }}
                    </el-tag>
                  </span>
                  <span class="rev-card__line rev-card__line--meta">
                    <span>{{ formatRelativeTime(row.createdAt) }}</span>
                    <span class="rev-card__dot">·</span>
                    <span>{{ row.podCount }} 个容器组</span>
                  </span>
                </button>
              </div>
            </div>

            <button
              class="rev-chip"
              :class="{ 'is-selected': selected === '' }"
              type="button"
              :aria-pressed="selected === ''"
              title="全部容器组"
              @click="selectRow(null)"
            >
              全部容器组 <span class="rev-chip__count">{{ podTotal }}</span>
            </button>

            <div
              v-for="row in revisions"
              :key="`chip-${row.name || String(row.revision)}`"
              class="rev-chip"
              :class="{
                'is-current': row.isCurrent,
                'is-selected': isSelected(row),
              }"
            >
              <button
                class="rev-chip__main"
                type="button"
                :aria-pressed="isSelected(row)"
                :title="`${row.name} · ${tagText(row)} · ${row.podCount} 个容器组`"
                @click="selectRow(row)"
              >
                <span class="rev-chip__rev">#{{ row.revision }}</span>
                <span
                  class="rev-chip__dot-indicator"
                  :class="`rev-chip__dot-indicator--${toneOf(row)}`"
                  aria-hidden="true"
                ></span>
              </button>
              <button
                class="rev-chip__more"
                type="button"
                aria-label="查看版本参数"
                title="查看版本参数"
                @click="openDetail(row)"
              >
                ›
              </button>
            </div>
          </div>
        </div>
      </template>

      <!-- 右栏：容器组（原版 Pods 组件；选中某个版本时只显示该版本的容器组） -->
      <PodsRootCard
        class="sts-workbench__pods"
        :cluster-id="clusterId"
        :filter-revision="selected"
        :pods="pods"
        show-revision
        @clear-filter="emit('select', '')"
        @debug-pod="emit('debugPod', $event)"
        @remove-pod="emit('removePod', $event)"
        @view-yaml="emit('viewYaml', $event)"
      />
    </div>

    <RevisionDetailDrawer
      v-model="drawerOpen"
      :revision="drawerRow"
      @only-pods="onlyPodsOf"
    />
  </div>
</template>

<style scoped>
.sts-workbench {
  width: 100%;
}

.sts-workbench__body {
  display: flex;
  width: 100%;
  min-width: 0;
  overflow: hidden;
}

.sts-workbench__body--split {
  height: 100%;
}

.sts-workbench__body--compact {
  flex-direction: column;
}

.sts-workbench__left {
  flex-shrink: 0;
  min-width: 0;
  overflow: hidden;
}

.sts-workbench__pods {
  flex: 1 1 auto;
  min-width: 0;
}

.sts-workbench__splitter {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 8px;
  cursor: col-resize;
  outline: none;
  border-radius: 4px;
  transition: background-color 150ms ease;
}

.sts-workbench__splitter:hover,
.sts-workbench__splitter:focus-visible,
.sts-workbench__splitter--dragging {
  background-color: var(--el-color-primary-light-8);
}

.sts-workbench__grip {
  width: 2px;
  height: 28px;
  background-color: var(--el-border-color);
  border-radius: 2px;
}

.sts-workbench__splitter:hover .sts-workbench__grip,
.sts-workbench__splitter--dragging .sts-workbench__grip {
  background-color: var(--el-color-primary);
}

/* ---- rev-list ---- */

.rev-list {
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow-y: auto;
}

.rev-list__head {
  display: flex;
  flex-shrink: 0;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
  padding: 4px 8px;
  margin: 0 8px 8px 0;
  background-color: var(--el-fill-color);
  border-radius: 4px;
}

.rev-list__title {
  font-size: 14px;
  font-weight: 600;
}

.rev-list__meta {
  font-size: 11px;
  color: var(--el-text-color-secondary);
}

.rev-list__empty {
  padding: 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.rev-card {
  position: relative;
  display: flex;
  flex: 0 0 auto;
  flex-direction: column;
  margin: 0 8px 8px 0;
  background-color: var(--el-fill-color-light);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 4px;
  transition:
    border-color 150ms ease,
    background-color 150ms ease;
}

.rev-card:hover {
  border-color: var(--el-color-primary);
}

.rev-card.is-selected {
  background-color: var(--el-color-primary-light-9);
  border-color: var(--el-color-primary);
}

.rev-card.is-current::before {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  width: 3px;
  content: '';
  background-color: var(--el-color-primary);
  border-radius: 4px 0 0 4px;
}

.rev-card--all {
  flex-direction: row;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
  padding: 6px 8px;
  font-size: 12px;
  color: var(--el-text-color-regular);
  cursor: pointer;
}

.rev-card__all-count {
  font-size: 11px;
  color: var(--el-text-color-secondary);
}

.rev-card__main {
  display: flex;
  flex-direction: column;
  gap: 2px;
  width: 100%;
  padding: 6px 8px 2px;
  font: inherit;
  text-align: left;
  cursor: pointer;
  background: transparent;
  border: 0;
}

.rev-card__line {
  display: flex;
  gap: 6px;
  align-items: center;
  font-size: 13px;
  font-weight: 600;
}

.rev-card__line--meta {
  font-size: 11px;
  font-weight: 400;
  color: var(--el-text-color-secondary);
}

.rev-card__rev {
  font-family: var(--el-font-family-monospace, monospace);
}

.rev-card__hash {
  font-family: var(--el-font-family-monospace, monospace);
  font-size: 11px;
  font-weight: 400;
  color: var(--el-text-color-secondary);
}

.rev-card__image {
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 11px;
  color: var(--el-text-color-secondary);
  white-space: nowrap;
}

.rev-card__detail {
  align-self: flex-start;
  padding: 2px 8px 6px;
  font: inherit;
  font-size: 11px;
  color: var(--el-color-primary);
  cursor: pointer;
  background: transparent;
  border: 0;
}

/* ---- narrow ---- */

.rev-narrow {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 4px;
  min-height: 0;
  padding-right: 4px;
  overflow-y: auto;
}

.rev-narrow__all {
  display: flex;
  flex: 0 0 auto;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
  padding: 4px 6px;
  font: inherit;
  font-size: 12px;
  color: var(--el-text-color-regular);
  cursor: pointer;
  background-color: var(--el-fill-color-light);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 4px;
}

.rev-narrow__all-count {
  font-size: 11px;
  color: var(--el-text-color-secondary);
}

.rev-narrow__row {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 4px;
  background-color: var(--el-fill-color-light);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 4px;
}

.rev-narrow__row.is-current {
  background-color: var(--el-color-primary-light-9);
  border-color: var(--el-color-primary-light-7);
}

.rev-narrow__row.is-selected {
  border-color: var(--el-color-primary);
  box-shadow: inset 3px 0 0 0 var(--el-color-primary);
}

.rev-narrow__select {
  display: flex;
  gap: 2px;
  align-items: center;
  width: 100%;
  min-width: 0;
  padding: 2px;
  font: inherit;
  font-size: 12px;
  color: var(--el-text-color-regular);
  text-align: left;
  cursor: pointer;
  background: transparent;
  border: 0;
}

.rev-narrow__dot {
  flex-shrink: 0;
  width: 6px;
  height: 6px;
  background-color: var(--el-border-color-darker);
  border-radius: 50%;
}

.rev-narrow__dot--success {
  background-color: var(--el-color-success);
}

.rev-narrow__dot--warning {
  background-color: var(--el-color-warning);
}

.rev-narrow__dot--info {
  background-color: var(--el-text-color-secondary);
}

.rev-narrow__rev {
  flex-shrink: 0;
  font-family: var(--el-font-family-monospace, monospace);
  font-size: 13px;
  font-weight: 600;
}

.rev-narrow__time {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 11px;
  color: var(--el-text-color-secondary);
  white-space: nowrap;
}

.rev-narrow__current {
  flex-shrink: 0;
  padding: 0 3px;
  font-size: 11px;
  font-weight: 600;
  color: var(--el-color-primary);
  background-color: var(--el-color-primary-light-9);
  border-radius: 999px;
}

.rev-narrow__detail {
  align-self: flex-end;
  padding: 0 4px;
  font: inherit;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  cursor: pointer;
  background: transparent;
  border: 0;
}

/* ---- chip ---- */

.rev-list--chip {
  flex: 0 0 auto;
  padding: 0 8px 4px;
  overflow: visible;
}

.rev-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  align-items: center;
  min-width: 0;
}

.rev-chips__disclosure {
  flex: 0 0 auto;
}

.rev-chips__panel {
  flex: 1 1 100%;
  max-height: 50vh;
  padding: 4px;
  margin-bottom: 4px;
  overflow-y: auto;
  background: var(--el-bg-color-overlay);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 4px;
}

.rev-chip {
  display: inline-flex;
  gap: 2px;
  align-items: center;
  padding: 2px 6px;
  font-size: 12px;
  color: var(--el-text-color-regular);
  background-color: var(--el-fill-color-light);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 999px;
}

.rev-chip.is-selected {
  color: #fff;
  background-color: var(--el-color-primary);
  border-color: var(--el-color-primary);
}

.rev-chip__main,
.rev-chip__more {
  display: inline-flex;
  gap: 3px;
  align-items: center;
  padding: 0;
  font: inherit;
  color: inherit;
  cursor: pointer;
  background: transparent;
  border: 0;
}

.rev-chip__count {
  font-size: 11px;
  opacity: 0.8;
}

.rev-chip__rev {
  font-family: var(--el-font-family-monospace, monospace);
  font-weight: 600;
}

.rev-chip__dot-indicator {
  width: 6px;
  height: 6px;
  background-color: var(--el-text-color-secondary);
  border-radius: 50%;
}

.rev-chip__dot-indicator--success {
  background-color: var(--el-color-success);
}

.rev-chip__dot-indicator--warning {
  background-color: var(--el-color-warning);
}

.rev-chip__dot-indicator--info {
  background-color: var(--el-text-color-secondary);
}

.rev-card__dot {
  opacity: 0.6;
}
</style>
