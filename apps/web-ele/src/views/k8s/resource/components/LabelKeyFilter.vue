<script setup lang="ts">
/**
 * 标签筛选（对齐上游 v4.3.7.1 的 FilterBar / LabelFilterChip）。
 *
 * 标签键来自 GET .../cluster-cache/label-keys（服务端按当前用户授权的
 * scope 过滤、结果缓存 60s、limit 上限 500）⇒ 这里按输入前缀做远程补全。
 *
 * 产出的是 kubectl -l 语法的 labelSelector（如 `app=web,env=prod`），
 * 直接透传给导出接口的 filters.labelSelector。
 */
import { computed, ref, watch } from 'vue';

import { getLabelKeys } from '#/api/core/cluster';

defineOptions({ name: 'LabelKeyFilter' });

const props = defineProps<{
  /** API 组（nodes 为空串）。 */
  apiGroup?: string;
  /** 集群 id（限定补全范围）。 */
  clusterId?: string;
  /** 是否命名空间级资源。 */
  namespaced?: boolean;
  /** 复数资源名。 */
  resource: string;
}>();

const emit = defineEmits<{ change: [string] }>();

/** 补全上限（服务端默认 200、最大 500）。 */
const KEY_LIMIT = 200;

const keyOptions = ref<string[]>([]);
const labelKey = ref('');
const labelValue = ref('');
const searching = ref(false);

/** 当前生效的 selector。 */
const selector = computed(() =>
  labelKey.value && labelValue.value
    ? `${labelKey.value}=${labelValue.value}`
    : '',
);

/** 拉标签键（按前缀补全）。 */
async function searchKeys(prefix: string) {
  searching.value = true;
  try {
    const res = await getLabelKeys({
      apiGroup: props.apiGroup ?? '',
      clusterIds: props.clusterId ? [props.clusterId] : undefined,
      limit: KEY_LIMIT,
      namespaced: props.namespaced ?? false,
      prefix: prefix || undefined,
      resource: props.resource,
    });
    keyOptions.value = res?.keys ?? [];
  } catch {
    keyOptions.value = [];
  } finally {
    searching.value = false;
  }
}

/** 选中标签键后若之前选过同一个键，保留值。 */
watch(labelKey, (key) => {
  if (key) {
    searchKeys(key);
  }
});

/** 值或键变化 ⇒ 上抛 selector。 */
watch(
  () => [labelKey.value, labelValue.value],
  () => {
    emit('change', selector.value);
  },
  { immediate: true },
);

watch(
  () => props.clusterId,
  () => {
    searchKeys('');
  },
  { immediate: true },
);

/** 清空。 */
function clear() {
  labelKey.value = '';
  labelValue.value = '';
}
</script>

<template>
  <div class="label-filter">
    <el-select
      v-model="labelKey"
      class="label-filter__key"
      clearable
      filterable
      remote
      :loading="searching"
      :remote-method="searchKeys"
      placeholder="标签键"
    >
      <el-option v-for="k in keyOptions" :key="k" :label="k" :value="k" />
    </el-select>
    <el-input
      v-model="labelValue"
      class="label-filter__value"
      clearable
      placeholder="标签值"
    />
    <span
      v-if="selector"
      class="label-filter__chip"
      data-testid="kb-label-chip"
    >
      {{ selector }}
    </span>
    <el-button v-if="selector" link type="primary" @click="clear">
      清除
    </el-button>
  </div>
</template>

<style scoped>
.label-filter {
  display: inline-flex;
  gap: 6px;
  align-items: center;
}

.label-filter__key {
  width: 200px;
}

.label-filter__value {
  width: 160px;
}

.label-filter__chip {
  padding: 2px 8px;
  font-size: 12px;
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
  border-radius: 10px;
}
</style>
