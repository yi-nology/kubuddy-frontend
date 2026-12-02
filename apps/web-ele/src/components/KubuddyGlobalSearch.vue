<script setup lang="ts">
import type { SearchGroup, SearchHit } from '#/api/core/search';

/**
 * 顶栏全局搜索：跨资源类型按名称检索 K8s 对象，结果按 Kind 分组。
 *
 * 上游真相源：
 *   - cn/kuboard/cluster/cache/ClusterCacheController.java:323-339
 *     （端点 / 参数：keyword、clusterIds、clusterIdNamespaces、apiGroups、
 *       resources、limit、globalLimit）
 *   - cn/kuboard/cluster/cache/model/KuboardSearchResult.java
 *     （groups / searchedTypes / truncated / tookMs）
 *   - cn/kuboard/cluster/cache/model/SearchGroup.java
 *   - cn/kuboard/cluster/cache/model/SearchHit.java
 *
 * ⚠️ 只覆盖**已缓存**的资源类型（上游口径：仅覆盖已缓存的资源类型）。
 */
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';

import { Search } from '@kubuddy/icons';

import { searchK8sObjects } from '#/api/core/search';
import { objectDetailPath } from '#/views/k8s/resource/helpers';

defineOptions({ name: 'KubuddyGlobalSearch' });

const router = useRouter();

const keyword = ref('');
const groups = ref<SearchGroup[]>([]);
const loading = ref(false);
const searchedTypes = ref(0);
const truncated = ref(false);
const tookMs = ref(0);
const panelOpen = ref(false);
const rootRef = ref<HTMLElement | null>(null);

let timer: ReturnType<typeof setTimeout> | undefined;
/** 请求序号：只认最后一次响应，避免慢响应覆盖新结果。 */
let seq = 0;

function reset() {
  groups.value = [];
  searchedTypes.value = 0;
  truncated.value = false;
  tookMs.value = 0;
  panelOpen.value = false;
}

watch(keyword, (val) => {
  if (timer) clearTimeout(timer);
  const kw = val.trim();
  if (!kw) {
    reset();
    return;
  }
  timer = setTimeout(() => {
    void run(kw);
  }, 300);
});

async function run(kw: string) {
  const my = ++seq;
  loading.value = true;
  try {
    const res = await searchK8sObjects({
      globalLimit: 30,
      keyword: kw,
      limit: 5,
    });
    if (my !== seq) return;
    const data = (res ?? {}) as {
      groups?: SearchGroup[];
      searchedTypes?: number;
      tookMs?: number;
      truncated?: boolean;
    };
    groups.value = data.groups ?? [];
    searchedTypes.value = data.searchedTypes ?? 0;
    tookMs.value = data.tookMs ?? 0;
    truncated.value = data.truncated === true;
    panelOpen.value = true;
  } catch {
    if (my !== seq) return;
    reset();
  } finally {
    if (my === seq) loading.value = false;
  }
}

/**
 * 跳到命中对象的详情页。
 *
 * 详情页路径由上游菜单按「每个资源类型」注册（族 B：
 * /k8s/:clusterId/{group}/:version[/namespaces/:ns]/{resource}/{name}），
 * 搜索命中的资源类型未必都有详情页路由 ⇒ 匹配失败时兜底回该资源类型的
 * 列表页（族 A：/k8s/{group}/{resource}）。
 */
function go(hit: SearchHit) {
  const detail = objectDetailPath({
    apiGroup: hit.apiGroup,
    apiVersion: hit.apiVersion,
    clusterId: hit.clusterId,
    name: hit.name,
    namespace: hit.namespace,
    resource: hit.resource,
  });
  const group = hit.apiGroup || 'api';
  const fallback = `/k8s/${group}/${hit.resource}`;
  const target = detail ?? fallback;
  keyword.value = '';
  panelOpen.value = false;
  router.push(target).catch(() => router.push(fallback).catch(() => undefined));
}

function onDocClick(e: MouseEvent) {
  if (!rootRef.value) return;
  if (!rootRef.value.contains(e.target as Node)) {
    panelOpen.value = false;
  }
}

onMounted(() => {
  document.addEventListener('click', onDocClick, true);
});

onBeforeUnmount(() => {
  document.removeEventListener('click', onDocClick, true);
  if (timer) clearTimeout(timer);
});
</script>

<template>
  <div ref="rootRef" class="kb-search">
    <el-input
      v-model="keyword"
      class="kb-search__input"
      placeholder="搜索 K8s 对象"
      size="small"
    >
      <template #prefix>
        <Search class="kb-search__icon" :size="14" />
      </template>
    </el-input>

    <div v-if="panelOpen" class="kb-search__panel">
      <div v-if="loading" class="kb-search__hint">搜索中…</div>

      <div v-else-if="groups.length === 0" class="kb-search__hint">
        未找到匹配的对象
      </div>

      <template v-else>
        <div class="kb-search__meta">
          命中 {{ searchedTypes }} 种资源类型 · {{ tookMs }} ms
          <span v-if="truncated" class="kb-search__truncated"
            >（结果已截断）</span
          >
        </div>
        <div
          v-for="g in groups"
          :key="g.kind || g.resource || ''"
          class="kb-search__group"
        >
          <div class="kb-search__group-title">
            <span>{{ g.kind || g.resource }}</span>
            <span class="kb-search__count">{{
              g.total ?? g.hits?.length ?? 0
            }}</span>
          </div>
          <div
            v-for="h in g.hits ?? []"
            :key="h.uid || `${h.clusterId}/${h.namespace}/${h.name}`"
            class="kb-search__hit"
            @click="go(h)"
          >
            <span class="kb-search__hit-name">{{ h.name }}</span>
            <span v-if="h.namespace" class="kb-search__hit-ns">
              {{ h.namespace }}
            </span>
            <span class="kb-search__hit-cluster">
              {{ h.clusterName || h.clusterId }}
            </span>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.kb-search {
  position: relative;
  margin-right: 12px;
}

.kb-search__input {
  width: 220px;
}

.kb-search__icon {
  color: hsl(var(--muted-foreground));
}

.kb-search__panel {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  z-index: 3000;
  width: 360px;
  max-height: 420px;
  padding: 8px;
  overflow-y: auto;
  background-color: hsl(var(--popover));
  border: 1px solid hsl(var(--border));
  border-radius: 8px;
  box-shadow: 0 8px 24px rgb(0 0 0 / 12%);
}

.kb-search__hint {
  padding: 12px;
  font-size: 13px;
  color: hsl(var(--muted-foreground));
  text-align: center;
}

.kb-search__meta {
  padding: 2px 6px 8px;
  font-size: 12px;
  color: hsl(var(--muted-foreground));
}

.kb-search__truncated {
  color: hsl(var(--warning));
}

.kb-search__group {
  margin-bottom: 6px;
}

.kb-search__group-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 6px;
  font-size: 12px;
  font-weight: 600;
  color: hsl(var(--muted-foreground));
}

.kb-search__count {
  font-weight: 400;
}

.kb-search__hit {
  display: flex;
  gap: 8px;
  align-items: center;
  padding: 5px 6px;
  font-size: 13px;
  cursor: pointer;
  border-radius: 4px;
}

.kb-search__hit:hover {
  background-color: hsl(var(--accent));
}

.kb-search__hit-name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.kb-search__hit-ns,
.kb-search__hit-cluster {
  font-size: 12px;
  color: hsl(var(--muted-foreground));
}
</style>
