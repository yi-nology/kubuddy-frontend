<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';

import { stringify } from 'yaml';

/**
 * 「创建副本」弹窗（原版 `KbDuplicateObjectDialog`，入口是新增弹窗里的「从已有对象复制」）。
 *
 * 原版实测结构（集群内探针，kb-orig v4.3.7.1 / /k8s/apps/deployments）：
 *   标题 `创建副本`；正文 `.dup` 两段 `section.dup__section`：
 *     ① 源对象 —— `.dup__section-head > span.dup__section-title` + `form.el-form--label-top`
 *        的 集群 / 名称空间 / 名称（名称是**筛选式 select**，选项来自该资源的对象列表）
 *     ② 目标   —— 同上三字段，名称是**输入框**
 *   下面一个 el-checkbox（默认勾选）`记录复制来源注解` +
 *   说明 `写入 k8s.kuboard.cn/copied-from，便于溯源与审计（可在 YAML 预览中删除）` +
 *   结尾说明 `下一步会打开 YAML 预览，确认后才真正创建对象`
 *   页脚：`取消` / `下一步（预览 YAML）`（未选完时 disabled）
 *
 * 点「下一步」后不是直接创建：先按 `objectCopy.ts`（原版 objectCopy bundle 的移植）
 * 生成副本对象，再交给「从 YAML 创建」弹窗预览 + 保存。
 */
import { ElMessage } from '#/adapter/element-plus';
import { k8sNamespaces } from '#/api/core/k8s';
import { requestClient } from '#/api/request';
import { useClusterStore } from '#/store/cluster';

import {
  buildCopyObject,
  defaultCopyName,
  resolveKind,
  sortIssues,
  validateName,
} from '../objectCopy';

const props = withDefaults(
  defineProps<{
    apiGroup?: string;
    /** apiVersion 全形态（'apps/v1' / 'v1'）。 */
    apiVersion: string;
    /** 打开时默认落在的集群（列表页当前集群）。 */
    clusterId?: string;
    modelValue: boolean;
    /** 打开时默认落在的名称空间。 */
    namespace?: string;
    namespaced?: boolean;
    resource: string;
  }>(),
  {
    clusterId: '',
    namespace: '',
    namespaced: true,
    apiGroup: '',
  },
);

const emit = defineEmits<{
  /** 交给「从 YAML 创建」弹窗预览。 */
  preview: [
    {
      clusterId: string;
      namespace: string;
      yaml: string;
    },
  ];
  'update:modelValue': [boolean];
}>();

const clusterStore = useClusterStore();

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
});

const source = reactive({ clusterId: '', namespace: '', name: '' });
const target = reactive({ clusterId: '', namespace: '', name: '' });
/** 目标名称是否被用户改过（改过就不再跟着源对象自动填）。 */
const nameTouched = ref(false);
/** 记录复制来源注解（原版 options.annotateSource，默认开）。 */
const annotateSource = ref(true);

const clusterOptions = computed(() =>
  (clusterStore.clusters ?? [])
    .map((c: any) => ({
      id: String(c?.metadata?.uid ?? c?.uid ?? c?.id ?? ''),
      name: String(c?.metadata?.name ?? c?.name ?? ''),
    }))
    .filter((c) => c.id),
);

/** 名称空间缓存（按集群）。 */
const namespaceCache = new Map<string, string[]>();
const sourceNamespaces = ref<string[]>([]);
const targetNamespaces = ref<string[]>([]);

/** 源对象候选（打开时按 资源 + 集群 + 名称空间 拉一次）。 */
const candidates = ref<Record<string, any>[]>([]);
const loadingCandidates = ref(false);

function collectionPath(clusterId: string, namespace: string): string {
  const index = props.apiVersion.indexOf('/');
  const base =
    index === -1
      ? `/api/${props.apiVersion}`
      : `/apis/${props.apiVersion.slice(0, index)}/${props.apiVersion.slice(index + 1)}`;
  const ns = props.namespaced && namespace ? `/namespaces/${namespace}` : '';
  return `/k8s-api/${clusterId}${base}${ns}/${props.resource}`;
}

async function loadNamespaces(clusterId: string): Promise<string[]> {
  if (!clusterId) return [];
  const cached = namespaceCache.get(clusterId);
  if (cached) return cached;
  try {
    const res: any = await k8sNamespaces(clusterId);
    const list = (res?.items ?? res?.data?.items ?? [])
      .map((item: any) => String(item?.metadata?.name ?? ''))
      .filter(Boolean)
      .toSorted((a: string, b: string) => a.localeCompare(b));
    namespaceCache.set(clusterId, list);
    return list;
  } catch {
    return [];
  }
}

/** 源对象列表（原版 `i()`：直接按 apiVersion+kind 取 items）。 */
async function loadCandidates() {
  if (!source.clusterId || (props.namespaced && !source.namespace)) {
    candidates.value = [];
    return;
  }
  loadingCandidates.value = true;
  try {
    const res: any = await requestClient.get(
      collectionPath(source.clusterId, source.namespace),
    );
    candidates.value = Array.isArray(res?.items) ? res.items : [];
  } catch {
    candidates.value = [];
  } finally {
    loadingCandidates.value = false;
  }
}

/** 打开：用列表页当前范围预填源与目标（原版 mode:`from-create` 的 target 语义）。 */
watch(
  () => props.modelValue,
  async (open) => {
    if (!open) return;
    const clusterId = props.clusterId || clusterStore.currentId || '';
    source.clusterId = clusterId;
    target.clusterId = clusterId;
    source.namespace = props.namespaced ? props.namespace : '';
    target.namespace = props.namespaced ? props.namespace : '';
    source.name = '';
    target.name = '';
    nameTouched.value = false;
    annotateSource.value = true;
    sourceNamespaces.value = await loadNamespaces(clusterId);
    targetNamespaces.value = sourceNamespaces.value;
    await loadCandidates();
  },
  { immediate: true },
);

async function onSourceCluster(value: string) {
  sourceNamespaces.value = await loadNamespaces(value);
  // 换集群后原名称空间可能不存在 ⇒ 校正到新集群的第一个，否则对象列表会 404 空表
  if (props.namespaced && !sourceNamespaces.value.includes(source.namespace)) {
    source.namespace = sourceNamespaces.value[0] ?? '';
  }
  source.name = '';
  await loadCandidates();
}

async function onSourceNamespace() {
  source.name = '';
  await loadCandidates();
}

async function onTargetCluster(value: string) {
  targetNamespaces.value = await loadNamespaces(value);
}

/** 选中源对象 ⇒ 目标名自动填「原名-copy」（用户改过就不再覆盖）。 */
function onSourceName(name: string) {
  if (nameTouched.value) return;
  target.name = defaultCopyName(String(name)).name;
}

const nextDisabled = computed(() => {
  if (!source.clusterId || !source.name) return true;
  if (props.namespaced && !source.namespace) return true;
  if (!target.clusterId || !target.name) return true;
  if (props.namespaced && !target.namespace) return true;
  return false;
});

/** 下一步：生成副本对象 ⇒ 交给 YAML 预览。 */
function next() {
  const picked = candidates.value.find(
    (item) => String(item?.metadata?.name ?? '') === source.name,
  );
  if (!picked) {
    ElMessage.warning('请选择要复制的源对象');
    return;
  }
  // 列表 items 不保证带 kind ⇒ 用资源名兜底推导（否则名称校验会放宽到 253 字符）
  const kind = resolveKind(picked, props.resource);
  const invalid = validateName(target.name, kind);
  if (invalid) {
    ElMessage.warning(
      invalid === 'empty'
        ? '请填写目标名称'
        : `目标名称不符合 DNS-1123 规范（${invalid === 'dns63' ? '最长 63 字符' : '最长 253 字符'}）`,
    );
    return;
  }
  const issues: any[] = [];
  const object = buildCopyObject(picked, {
    annotateSource: annotateSource.value,
    apiVersion: props.apiVersion,
    clusterId: target.clusterId,
    issues,
    kind,
    resource: props.resource,
    sourceClusterId: source.clusterId,
    sourceName: source.name,
    sourceNamespace: source.namespace,
    targetName: target.name,
    targetNamespace: props.namespaced ? target.namespace : undefined,
  });
  // 阻断级问题（原版 blocked：danger 且不是可共享 selector）
  const danger = sortIssues(issues).filter(
    (issue) => issue.severity === 'danger',
  );
  if (danger.length > 0) {
    ElMessage.error(`无法按当前设置复制：${danger[0]?.code ?? '未知原因'}`);
    return;
  }
  emit('preview', {
    clusterId: target.clusterId,
    namespace: props.namespaced ? target.namespace : '',
    yaml: stringify(object, { lineWidth: 120 }),
  });
  visible.value = false;
}
</script>

<template>
  <el-dialog
    v-model="visible"
    :close-on-click-modal="false"
    title="创建副本"
    width="640px"
  >
    <div class="dup">
      <section class="dup__section">
        <div class="dup__section-head">
          <span class="dup__section-title">源对象</span>
        </div>
        <el-form class="dup__form" label-position="top">
          <el-form-item label="集群" required>
            <el-select
              v-model="source.clusterId"
              class="full-width text-mono"
              filterable
              @change="onSourceCluster"
            >
              <el-option
                v-for="c in clusterOptions"
                :key="c.id"
                :label="c.name"
                :value="c.id"
              />
            </el-select>
          </el-form-item>
          <el-form-item v-if="namespaced" label="名称空间" required>
            <el-select
              v-model="source.namespace"
              class="full-width"
              filterable
              @change="onSourceNamespace"
            >
              <el-option
                v-for="ns in sourceNamespaces"
                :key="ns"
                :label="ns"
                :value="ns"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="名称" required>
            <el-select
              v-model="source.name"
              :loading="loadingCandidates"
              class="full-width text-mono"
              filterable
              placeholder="请选择"
              @change="onSourceName"
            >
              <el-option
                v-for="item in candidates"
                :key="item?.metadata?.name"
                :label="item?.metadata?.name"
                :value="item?.metadata?.name"
              />
            </el-select>
          </el-form-item>
        </el-form>
      </section>

      <section class="dup__section">
        <div class="dup__section-head">
          <span class="dup__section-title">目标</span>
        </div>
        <el-form class="dup__form" label-position="top">
          <el-form-item label="集群" required>
            <el-select
              v-model="target.clusterId"
              class="full-width text-mono"
              filterable
              @change="onTargetCluster"
            >
              <el-option
                v-for="c in clusterOptions"
                :key="c.id"
                :label="c.name"
                :value="c.id"
              />
            </el-select>
          </el-form-item>
          <el-form-item v-if="namespaced" label="名称空间" required>
            <el-select v-model="target.namespace" class="full-width" filterable>
              <el-option
                v-for="ns in targetNamespaces"
                :key="ns"
                :label="ns"
                :value="ns"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="名称" required>
            <el-input
              v-model="target.name"
              class="full-width"
              placeholder="副本名称"
              @input="nameTouched = true"
            />
          </el-form-item>
        </el-form>
      </section>

      <div class="dup__options">
        <el-checkbox v-model="annotateSource">记录复制来源注解</el-checkbox>
        <div class="dup__hint">
          写入 k8s.kuboard.cn/copied-from，便于溯源与审计（可在 YAML
          预览中删除）
        </div>
        <div class="dup__hint">
          下一步会打开 YAML 预览，确认后才真正创建对象
        </div>
      </div>
    </div>
    <template #footer>
      <div>
        <el-button @click="visible = false">取消</el-button>
        <el-button :disabled="nextDisabled" type="primary" @click="next">
          下一步（预览 YAML）
        </el-button>
      </div>
    </template>
  </el-dialog>
</template>

<style scoped>
.dup__section + .dup__section {
  margin-top: 16px;
}

.dup__section-head {
  display: flex;
  gap: 8px;
  align-items: center;
  margin-bottom: 8px;
}

.dup__section-title {
  font-size: 14px;
  font-weight: 600;
}

.dup__form {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0 12px;
}

.dup__options {
  padding-top: 8px;
}

.dup__hint {
  font-size: 12px;
  line-height: 20px;
  color: var(--el-text-color-secondary);
}

.full-width {
  width: 100%;
}
</style>
