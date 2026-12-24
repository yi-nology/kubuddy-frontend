<script setup lang="ts">
/**
 * 顶栏全局搜索弹窗（对齐原版 30895 v4.3.7.3 实测 DOM / 样式 / 交互）。
 *
 * 原版结构：
 *   .kb-gs-mask（fixed 全屏，rgba(15,17,21,.32)，padding-top:60px，z-index:3000）
 *   └ .kb-gs-palette（660px 宽，白卡，12px 圆角，1px #e5e7eb 边框，阴影 0 12px 32px rgba(16,24,40,.12)）
 *       ├ .kb-gs-input（搜索框 46px，主色边 + 3px 光环，⌘K 徽标）
 *       ├ .kb-gs-scope（范围：全部集群 / 全部资源类型 两个多选，右侧耗时）
 *       ├ .kb-gs-body（空态提示 / 按 Kind 分组结果，最多 800px 高内滚动）
 *       └ .kb-gs-foot（↑↓ 选择 · Enter 打开 · Esc 关闭 / 仅搜索已缓存的资源类型）
 *
 * 打开方式：顶栏搜索按钮点击或 Ctrl/⌘+K；Esc 或点遮罩关闭。
 */
import type {
  SearchableTypeItem,
  SearchGroup,
  SearchHit,
} from '#/api/core/search';

import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
} from 'vue';
import { useRouter } from 'vue-router';

import { listSearchableTypes, searchK8sObjects } from '#/api/core/search';
import { EpSearch } from '#/components/epIcons';
import {
  resolveHitTarget,
  resolveListPath,
} from '#/components/globalSearchTargets';
import { useClusterStore } from '#/store/cluster';
import { objectDetailPath } from '#/views/k8s/resource/helpers';
import { kindIconUrl } from '#/views/k8s/resourceMap/kubeIcons';

defineOptions({ name: 'KubuddyGlobalSearch' });

const router = useRouter();
const clusterStore = useClusterStore();

const open = ref(false);
const keyword = ref('');
const inputRef = ref<HTMLInputElement | null>(null);
const selectedClusterIds = ref<string[]>([]);
const selectedTypeKeys = ref<string[]>([]);
const types = ref<SearchableTypeItem[]>([]);
const typesLoaded = ref(false);
const loading = ref(false);

const result = reactive({
  groups: [] as SearchGroup[],
  searchedTypes: 0,
  tookMs: 0,
  truncated: false,
});

const activeIndex = ref(0);
let timer: ReturnType<typeof setTimeout> | undefined;
let seq = 0;

const isMac = computed(() => {
  if (typeof navigator === 'undefined') return true;
  return /Mac|iPhone|iPad/.test(navigator.userAgent);
});
const shortcutLabel = computed(() => (isMac.value ? '⌘K' : 'Ctrl K'));

const clusterOptions = computed(() =>
  clusterStore.clusters.map((c: any) => ({
    label: c?.metadata?.name ?? c?.name ?? '',
    value: c?.metadata?.uid ?? c?.uid ?? '',
  })),
);

const typeOptions = computed(() =>
  types.value.map((t) => {
    const key = typeKey(t);
    const apiGroup = t.apiGroup ?? '';
    const resource = t.resource ?? '';
    const states = statesOfType(t);
    const supported = states.includes('supported');
    const stateLabel = supported
      ? t.syncType === 'watch'
        ? '监听'
        : '轮询'
      : states.includes('noPermission')
        ? '无权限'
        : '集群不支持';
    return {
      apiGroup,
      key,
      label: apiGroup ? `${resource} (${apiGroup})` : resource,
      resource,
      stateLabel,
      supported,
    };
  }),
);

const flatHits = computed(() => {
  const list: Array<{ group: SearchGroup; hit: SearchHit; index: number }> = [];
  for (const group of result.groups) {
    for (const hit of group.hits ?? []) {
      list.push({ group, hit, index: list.length });
    }
  }
  return list;
});

const hasKeyword = computed(() => keyword.value.trim().length > 0);

function typeKey(t: SearchableTypeItem): string {
  return `${t.apiGroup ?? ''}/${t.resource ?? ''}`;
}

function statesOfType(t: SearchableTypeItem): string[] {
  const clusters = t.clusters ?? [];
  const ids = selectedClusterIds.value;
  const picked =
    ids.length > 0
      ? clusters.filter((c) => ids.includes(c.clusterId ?? ''))
      : clusters;
  return (picked.length > 0 ? picked : clusters).map((c) => c.state ?? '');
}

async function loadTypes() {
  if (typesLoaded.value && types.value.length > 0) return;
  try {
    const res = await listSearchableTypes();
    types.value = Array.isArray(res) ? res : [];
    typesLoaded.value = true;
  } catch {
    types.value = [];
  }
}

function resetResult() {
  result.groups = [];
  result.searchedTypes = 0;
  result.tookMs = 0;
  result.truncated = false;
  activeIndex.value = 0;
}

async function run() {
  const kw = keyword.value.trim();
  if (!kw) {
    seq++;
    resetResult();
    loading.value = false;
    return;
  }
  const my = ++seq;
  loading.value = true;
  const chosenTypes = types.value.filter((t) =>
    selectedTypeKeys.value.includes(typeKey(t)),
  );
  const apiGroups = [...new Set(chosenTypes.map((t) => t.apiGroup ?? ''))];
  const resources = chosenTypes.map((t) => typeKey(t));
  try {
    const res = await searchK8sObjects({
      apiGroups: chosenTypes.length > 0 ? apiGroups : undefined,
      clusterIds:
        selectedClusterIds.value.length > 0
          ? selectedClusterIds.value
          : undefined,
      globalLimit: 30,
      keyword: kw,
      limit: 5,
      resources: chosenTypes.length > 0 ? resources : undefined,
    });
    if (my !== seq) return;
    const data = (res ?? {}) as {
      groups?: SearchGroup[];
      searchedTypes?: number;
      tookMs?: number;
      truncated?: boolean;
    };
    result.groups = data.groups ?? [];
    result.searchedTypes = data.searchedTypes ?? 0;
    result.tookMs = data.tookMs ?? 0;
    result.truncated = data.truncated === true;
    activeIndex.value = 0;
  } catch {
    if (my !== seq) return;
    resetResult();
  } finally {
    if (my === seq) loading.value = false;
  }
}

function scheduleSearch() {
  if (timer) clearTimeout(timer);
  if (!keyword.value.trim()) {
    resetResult();
    loading.value = false;
    return;
  }
  timer = setTimeout(() => {
    void run();
  }, 300);
}

watch(keyword, scheduleSearch);
watch(
  [selectedClusterIds, selectedTypeKeys],
  () => {
    if (keyword.value.trim()) void run();
  },
  { deep: true },
);

function highlight(name = '') {
  const kw = keyword.value.trim();
  if (!kw) return [{ mark: false, text: name }];
  const lower = name.toLowerCase();
  const needle = kw.toLowerCase();
  const parts: Array<{ mark: boolean; text: string }> = [];
  let from = 0;
  while (from < name.length) {
    const at = lower.indexOf(needle, from);
    if (at === -1 || !needle) {
      parts.push({ mark: false, text: name.slice(from) });
      break;
    }
    if (at > from) parts.push({ mark: false, text: name.slice(from, at) });
    parts.push({ mark: true, text: name.slice(at, at + needle.length) });
    from = at + needle.length;
  }
  return parts.length > 0 ? parts : [{ mark: false, text: name }];
}

function displayKind(group: SearchGroup): string {
  return group.kind || group.resource || '';
}

function hitsOf(group: SearchGroup): SearchHit[] {
  return group.hits ?? [];
}

function groupPath(group: SearchGroup): string {
  // CR 的列表路由是 /k8s/cr/<group>/<resource>，必须按路由表解析（#88）。
  return resolveListPath(router, group.apiGroup, group.resource);
}

function viewAll(group: SearchGroup) {
  close();
  router.push(groupPath(group)).catch(() => undefined);
}

function go(hit: SearchHit) {
  const detail = objectDetailPath({
    apiGroup: hit.apiGroup,
    apiVersion: hit.apiVersion,
    clusterId: hit.clusterId,
    name: hit.name,
    namespace: hit.namespace,
    resource: hit.resource,
  });
  // 无详情页的资源（events / CRD / CR）要落列表页；CR 走 /k8s/cr/...（#88）。
  const fallback = resolveListPath(router, hit.apiGroup, hit.resource);
  const target = resolveHitTarget(router, detail, hit.apiGroup, hit.resource);
  close();
  router.push(target).catch(() => router.push(fallback).catch(() => undefined));
}

function moveActive(delta: number) {
  const total = flatHits.value.length;
  if (total === 0) return;
  activeIndex.value = (activeIndex.value + delta + total) % total;
}

function onMaskClick(e: MouseEvent) {
  if (e.target === e.currentTarget) close();
}

function onGlobalKeydown(e: KeyboardEvent) {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    if (open.value) {
      inputRef.value?.focus();
    } else {
      void show();
    }
    return;
  }
  if (!open.value) return;
  switch (e.key) {
    case 'ArrowDown': {
      e.preventDefault();
      moveActive(1);

      break;
    }
    case 'ArrowUp': {
      e.preventDefault();
      moveActive(-1);

      break;
    }
    case 'Enter': {
      const item = flatHits.value[activeIndex.value];
      if (item) {
        e.preventDefault();
        go(item.hit);
      }

      break;
    }
    case 'Escape': {
      e.preventDefault();
      close();

      break;
    }
    // No default
  }
}

async function show() {
  keyword.value = '';
  selectedClusterIds.value = [];
  selectedTypeKeys.value = [];
  resetResult();
  open.value = true;
  void clusterStore.load();
  void loadTypes();
  await nextTick();
  inputRef.value?.focus();
}

function close() {
  open.value = false;
  if (timer) clearTimeout(timer);
}

defineExpose({ close, open: show });

onMounted(() => {
  document.addEventListener('keydown', onGlobalKeydown, { capture: true });
});

onBeforeUnmount(() => {
  document.removeEventListener('keydown', onGlobalKeydown, true);
  if (timer) clearTimeout(timer);
});
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="kb-gs-mask"
      data-testid="kb-global-search"
      @click="onMaskClick"
    >
      <div
        aria-label="全局搜索"
        aria-modal="true"
        class="kb-gs-palette"
        role="dialog"
      >
        <div class="kb-gs-input">
          <span aria-hidden="true" class="kb-gs-input__glyph">
            <i class="el-icon"><EpSearch /></i>
          </span>
          <input
            ref="inputRef"
            v-model="keyword"
            class="kb-gs-input__field"
            data-testid="kb-gs-input"
            placeholder="搜索资源名称…"
          />
          <span class="kb-gs-input__kbd">{{ shortcutLabel }}</span>
        </div>

        <div class="kb-gs-scope">
          <span class="kb-gs-scope__label">范围</span>
          <el-select
            v-model="selectedClusterIds"
            class="kb-gs-scope__select"
            collapse-tags
            collapse-tags-tooltip
            multiple
            placeholder="全部集群"
            popper-class="kb-gs-popper"
            size="small"
          >
            <el-option
              v-for="opt in clusterOptions"
              :key="opt.value"
              :label="opt.label"
              :value="opt.value"
            />
          </el-select>
          <el-select
            v-model="selectedTypeKeys"
            class="kb-gs-scope__select kb-gs-scope__select--types"
            collapse-tags
            collapse-tags-tooltip
            multiple
            placeholder="全部资源类型"
            popper-class="kb-gs-popper"
            size="small"
          >
            <el-option
              v-for="opt in typeOptions"
              :key="opt.key"
              :label="opt.label"
              :value="opt.key"
            >
              <span class="kb-gs-type-option">
                <span class="kb-gs-type-option__name">{{ opt.label }}</span>
                <span class="kb-gs-type-option__state">{{
                  opt.stateLabel
                }}</span>
              </span>
            </el-option>
          </el-select>
          <span class="kb-gs-scope__meta">
            <template v-if="hasKeyword && !loading && result.groups.length > 0">
              耗时 {{ result.tookMs }} ms
            </template>
          </span>
        </div>

        <div class="kb-gs-body">
          <div v-if="!hasKeyword" class="kb-gs-empty">
            <p class="kb-gs-empty__title">输入关键词开始搜索</p>
            <p class="kb-gs-empty__note">
              按名称包含匹配，仅搜索已缓存的资源类型
            </p>
          </div>
          <div v-else-if="loading" class="kb-gs-empty">
            <p class="kb-gs-empty__title">搜索中…</p>
          </div>
          <div v-else-if="result.groups.length === 0" class="kb-gs-empty">
            <p class="kb-gs-empty__title">未找到匹配的对象</p>
            <p class="kb-gs-empty__note">
              按名称包含匹配，仅搜索已缓存的资源类型
            </p>
          </div>
          <template v-else>
            <section
              v-for="group in result.groups"
              :key="`${group.apiGroup ?? ''}/${group.resource ?? ''}`"
              class="kb-gs-group"
              :data-testid="`kb-gs-group-${group.resource}`"
            >
              <header class="kb-gs-group__head">
                <span class="kb-gs-group__kind">{{ displayKind(group) }}</span>
                <span class="kb-gs-group__count">
                  · {{ hitsOf(group).length }} 项 / 共 {{ group.total ?? 0 }} 项
                </span>
                <span class="kb-gs-group__spacer"></span>
                <button
                  v-if="(group.total ?? 0) > hitsOf(group).length"
                  class="kb-gs-group__more"
                  type="button"
                  @click="viewAll(group)"
                >
                  查看全部 →
                </button>
              </header>
              <div
                v-for="hit in hitsOf(group)"
                :key="
                  hit.uid || `${hit.clusterId}/${hit.namespace}/${hit.name}`
                "
                class="kb-gs-item"
                :class="{
                  'kb-gs-item--active': flatHits[activeIndex]?.hit === hit,
                }"
                :data-testid="`kb-gs-item-${flatHits.findIndex((f) => f.hit === hit)}`"
                @click="go(hit)"
                @mouseenter="
                  activeIndex = flatHits.findIndex((f) => f.hit === hit)
                "
              >
                <span class="kube-icon kb-gs-item__icon">
                  <img
                    v-if="kindIconUrl(displayKind(group))"
                    :alt="displayKind(group)"
                    :src="kindIconUrl(displayKind(group))"
                  />
                </span>
                <span class="kb-gs-item__name" :title="hit.name">
                  <template v-for="(part, pi) in highlight(hit.name)" :key="pi">
                    <mark v-if="part.mark" class="kb-gs-mark">{{
                      part.text
                    }}</mark>
                    <template v-else>{{ part.text }}</template>
                  </template>
                </span>
                <span v-if="hit.namespace" class="kb-gs-item__ns">{{
                  hit.namespace
                }}</span>
              </div>
            </section>
          </template>
        </div>

        <footer class="kb-gs-foot">
          <span class="kb-gs-foot__hint">↑↓ 选择 · Enter 打开 · Esc 关闭</span>
          <span class="kb-gs-foot__spacer"></span>
          <span class="kb-gs-foot__note">
            按名称包含匹配，仅搜索已缓存的资源类型
          </span>
        </footer>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.kb-gs-mask {
  position: fixed;
  inset: 0;
  z-index: 3000;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding-top: 60px;
  background: rgb(15 17 21 / 32%);
}

/* 暗色遮罩对齐原版：rgb(0 0 0 / 60%) = --kb-color-bg-mask 暗色值 */
html.dark .kb-gs-mask {
  background: var(--kb-color-bg-mask);
}

.kb-gs-palette {
  display: flex;
  flex-direction: column;
  width: 660px;
  max-width: calc(100vw - 32px);
  max-height: min(800px, calc(100vh - 120px));
  overflow: hidden;
  color: var(--el-text-color-primary);
  background: var(--kb-color-bg-elevated);
  border: 1px solid var(--kb-color-border);
  border-radius: 12px;
  box-shadow: var(--kb-shadow-lg);
}

.kb-gs-input {
  display: flex;
  gap: 12px;
  align-items: center;
  height: 46px;
  padding: 12px 16px;
  margin: 12px;
  background: var(--kb-color-bg-base);
  border: 1px solid var(--el-color-primary);
  border-radius: 8px;
  box-shadow: 0 0 0 3px var(--kb-color-primary-soft);
}

.kb-gs-input__glyph {
  display: flex;
  align-items: center;
  font-size: 20px;
  color: var(--kb-color-text-regular);
}

.kb-gs-input__field {
  flex: 1;
  min-width: 0;
  height: 19px;
  padding: 1px 2px;
  font:
    15px Arial,
    var(--el-font-family);
  color: var(--el-text-color-primary);
  outline: none;
  background: transparent;
  border: none;
}

.kb-gs-input__field::placeholder {
  color: var(--el-text-color-placeholder);
}

.kb-gs-input__kbd {
  box-sizing: content-box;
  padding: 1px 6px;
  font:
    12px ui-monospace,
    SFMono-Regular,
    Menlo,
    monospace;
  line-height: normal;
  color: var(--kb-color-text-secondary);
  background: transparent;
  border: 1px solid var(--kb-color-border);
  border-bottom-width: 2px;
  border-radius: 4px;
}

.kb-gs-scope {
  display: flex;
  gap: 8px;
  align-items: center;
  min-height: 45px;
  padding: 8px 16px;
  background: var(--kb-color-bg-subtle);
  border-bottom: 1px solid var(--kb-color-border-lighter);
}

.kb-gs-scope__label {
  font-size: 12px;
  color: var(--kb-color-text-secondary);
}

.kb-gs-scope__select {
  width: 211px;
}

.kb-gs-scope__select--types {
  width: 282px;
}

.kb-gs-scope__meta {
  margin-left: auto;
  font-size: 12px;
  color: var(--kb-color-text-secondary);
}

.kb-gs-type-option {
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
}

.kb-gs-type-option__name {
  overflow: hidden;
  text-overflow: ellipsis;
}

.kb-gs-type-option__state {
  flex-shrink: 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.kb-gs-body {
  flex: 1 1 auto;
  min-height: 109px;
  overflow-y: auto;
}

.kb-gs-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 109px;
  padding: 0 16px;
  text-align: center;
}

.kb-gs-empty__title {
  margin: 0;
  font-size: 14px;
  font-weight: 500;
  line-height: 22px;
  color: var(--el-text-color-primary);
}

.kb-gs-empty__note {
  margin: 4px 0 0;
  font-size: 12px;
  color: var(--kb-color-text-secondary);
}

.kb-gs-group__head {
  display: flex;
  gap: 8px;
  align-items: center;
  height: 33px;
  padding: 8px 16px;
}

.kb-gs-group__kind {
  font-size: 12px;
  font-weight: 600;
  color: var(--kb-color-text-secondary);
}

.kb-gs-group__count {
  font-size: 12px;
  color: var(--kb-color-text-secondary);
}

.kb-gs-group__spacer {
  flex: 1;
}

.kb-gs-group__more {
  padding: 0;
  font-size: 12px;
  color: var(--kb-current-primary-text, var(--kb-color-primary-text));
  cursor: pointer;
  background: transparent;
  border: none;
}

.kb-gs-item {
  display: flex;
  gap: 8px;
  align-items: center;
  height: 36px;
  padding: 8px 16px;
  cursor: pointer;
}

.kb-gs-item--active,
.kb-gs-item:hover {
  background: var(--kb-color-primary-soft);
}

.kb-gs-item__icon {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  width: 20px;
  height: 20px;
}

.kb-gs-item__icon img {
  width: 20px;
  height: 20px;
}

.kb-gs-item__name {
  font-size: 13px;
  color: var(--el-text-color-primary);
}

.kb-gs-item__ns {
  margin-left: auto;
  font:
    12px ui-monospace,
    SFMono-Regular,
    Menlo,
    monospace;
  color: var(--kb-color-text-secondary);
}

.kb-gs-mark {
  font-weight: 700;
  color: var(--kb-current-primary-text, var(--kb-color-primary-text));
  background: transparent;
}

.kb-gs-foot {
  display: flex;
  gap: 12px;
  align-items: center;
  height: 34px;
  padding: 8px 16px;
  font-size: 12px;
  color: var(--kb-color-text-secondary);
  background: var(--kb-color-bg-subtle);
  border-top: 1px solid var(--kb-color-border-lighter);
}

.kb-gs-foot__spacer {
  flex: 1;
}
</style>
