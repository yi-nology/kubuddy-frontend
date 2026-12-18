<script setup lang="ts">
/**
 * StatefulSet 的「发布版本」版本视图卡（原版 `sts-workbench`，43 实测 30895，2026-12-18）。
 *
 * 原版逐字：
 *   「发布版本  共 5 个 · 上限 5
 *     #5 77dfc9 当前 2 个月前 · 1 个容器组 argocd:v2.11.7  查看版本参数 ›
 *     #4 b7fd4d 历史 2 个月前 · 0 个容器组 argocd:v2.11.7  查看版本参数 ›
 *     点击版本可只显示该版本的容器组；「全部容器组」为默认视图。」
 *
 * 数据：apps/v1 controllerrevisions（属主 = 该 StatefulSet）；每个版本对应的容器组
 * 按 `controller-revision-hash` 标签匹配。
 */
import { computed } from 'vue';

import { formatRelativeTime } from '#/utils/diagnostics-format';

defineOptions({ name: 'StatefulSetRevisions' });

const props = defineProps<{
  /** controllerrevisions 列表（原始 apiserver 响应）。 */
  controllerRevisions: any[];
  /** 该 StatefulSet 的全部容器组。 */
  pods: any[];
  /** 选中的版本修订名（空串 = 全部容器组）。 */
  selected: string;
  /** StatefulSet 对象。 */
  workload: any;
}>();

const emit = defineEmits<{
  /** 选中的版本修订名变化（空串 = 全部）。 */
  'update:selected': [string];
}>();

interface Row {
  age: string;
  clusters: string;
  hash: string;
  images: string;
  name: string;
  podCount: number;
  revision: number;
  current: boolean;
}

function imagesOf(rev: any): string {
  const containers: any[] =
    rev?.data?.spec?.template?.spec?.containers ??
    rev?.data?.spec?.template?.spec?.initContainers ??
    [];
  const out: string[] = [];
  for (const c of containers) {
    const image = String(c?.image ?? '');
    if (!image) continue;
    const last = image.split('/').pop() ?? image;
    if (!out.includes(last)) out.push(last);
  }
  return out.join(', ');
}

const rows = computed<Row[]>(() => {
  const currentRevision = String(props.workload?.status?.currentRevision ?? '');
  const pods: any[] = props.pods ?? [];
  const list = (props.controllerRevisions ?? []).map((rev) => {
    const name = String(rev?.metadata?.name ?? '');
    const hashLabel = String(
      rev?.metadata?.labels?.['controller.kubernetes.io/hash'] ?? '',
    );
    const hash = hashLabel || name.split('-').pop() || '';
    const count = pods.filter(
      (p) =>
        String(p?.metadata?.labels?.['controller-revision-hash'] ?? '') ===
        name,
    ).length;
    return {
      age: formatRelativeTime(rev?.metadata?.creationTimestamp),
      clusters: `${count} 个容器组`,
      current: currentRevision !== '' && name === currentRevision,
      hash: hash.slice(0, 6),
      images: imagesOf(rev),
      name,
      podCount: count,
      revision: Number(rev?.revision ?? 0),
    };
  });
  return list.toSorted((a, b) => b.revision - a.revision);
});

const limit = computed(
  () => props.workload?.spec?.revisionHistoryLimit ?? null,
);
const podTotal = computed(() => (props.pods ?? []).length);

function pick(row: Row) {
  emit('update:selected', props.selected === row.name ? '' : row.name);
}
</script>

<template>
  <section class="sts-revisions">
    <div class="sts-revisions__head">
      <h3 class="sts-revisions__title">发布版本</h3>
      <el-tag v-if="limit !== null" effect="plain" size="small" type="info">
        共 {{ rows.length }} 个 · 上限 {{ limit }}
      </el-tag>
    </div>

    <div class="sts-revisions__list">
      <button
        type="button"
        class="sts-rev sts-rev--all"
        :class="{ 'sts-rev--active': selected === '' }"
        @click="emit('update:selected', '')"
      >
        <span class="sts-rev__title">全部容器组</span>
        <span class="sts-rev__meta">{{ podTotal }} 个</span>
      </button>

      <div
        v-for="row in rows"
        :key="row.name"
        class="sts-rev"
        :class="{ 'sts-rev--active': selected === row.name }"
        @click="pick(row)"
      >
        <div class="sts-rev__line">
          <span class="sts-rev__num text-mono">#{{ row.revision }}</span>
          <span class="sts-rev__hash text-mono">{{ row.hash }}</span>
          <el-tag
            effect="plain"
            size="small"
            :type="row.current ? 'success' : 'info'"
          >
            {{ row.current ? '当前' : '历史' }}
          </el-tag>
          <span class="sts-rev__meta">
            {{ row.age }} · {{ row.clusters }}
          </span>
          <span class="sts-rev__images text-mono">{{ row.images }}</span>
          <el-button
            class="sts-rev__params"
            link
            size="small"
            type="primary"
            @click.stop
          >
            查看版本参数 ›
          </el-button>
        </div>
      </div>
    </div>

    <div class="sts-revisions__hint">
      点击版本可只显示该版本的容器组；「全部容器组」为默认视图。
    </div>
  </section>
</template>

<style scoped>
.sts-revisions {
  margin-top: 12px;
}

.sts-revisions__head {
  display: flex;
  gap: 8px;
  align-items: center;
  margin-bottom: 8px;
}

.sts-revisions__title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
}

.sts-revisions__list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.sts-rev {
  padding: 6px 10px;
  cursor: pointer;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 4px;
}

.sts-rev--all {
  display: flex;
  gap: 8px;
  align-items: baseline;
  font: inherit;
  text-align: left;
  background: transparent;
}

.sts-rev--active {
  background: var(--el-fill-color-light);
  border-color: var(--el-color-primary);
}

.sts-rev__line {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: baseline;
  font-size: 13px;
}

.sts-rev__num {
  font-weight: 600;
}

.sts-rev__hash {
  color: var(--el-text-color-secondary);
}

.sts-rev__title {
  font-weight: 600;
}

.sts-rev__meta {
  color: var(--el-text-color-secondary);
}

.sts-rev__images {
  color: var(--el-text-color-regular);
}

.sts-rev__params {
  margin-left: auto;
}

.sts-revisions__hint {
  margin-top: 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
