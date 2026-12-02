<script setup lang="ts">
/**
 * 「新增用户组角色绑定」（角色详情页的「关联用户组」）—— 逐字移植上游
 * `GroupRoleAddGroup-Dt9RgG2c.js`。
 *
 * 上游语义：
 *   · 表单 = `{groups[], clusterId, namespace}`；作用域字段**跟着角色自己的
 *     `spec.scopeType` 走**（角色是 kuboard 作用域就没有作用域块，cluster 只要集群，
 *     namespace 要集群 + 名称空间）；
 *   · 用户组下拉的 `exclude-role` 只在**非 namespace** 作用域下传
 *     （上游 `e.role.spec.scopeType==namespace ? undefined : role.uid`），
 *     因为 namespace 作用域下一个角色可以按不同集群/名称空间重复绑同一组；
 *   · 切集群会清空已选名称空间；
 *   · 提交是**顶层数组**：每个组一条 `{groupId, roleId}`，再按需追加
 *     `scopeCluster` / `scopeNamespace`（`model/auth/auth.go:523`）。
 */
import { computed, reactive, ref, watch } from 'vue';

import { ElMessage } from '#/adapter/element-plus';
import { bindGroupRole, listUserGroups } from '#/api/core/auth';
import { selectCluster, selectNamespace } from '#/api/core/cluster';

defineOptions({ name: 'BindGroupToRoleDialog' });

const props = defineProps<{
  modelValue: boolean;
  /** 目标角色（KuboardRole：metadata.uid / metadata.name / spec.scopeType）。 */
  role?: any;
}>();

const emit = defineEmits<{
  saved: [];
  'update:modelValue': [value: boolean];
}>();

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
});

/** 上游 KbSelectCluster / KbSelectNamespace 的 '*' 冲突提示（逐字）。 */
const STAR_CLUSTER_TIP = '如果需要指定具体的集群，请先清除已选择的 ‘任意集群’';
const STAR_NAMESPACE_TIP =
  '如果需要指定具体的名称空间，请先清除已选择的 ‘任意名称空间’';

const SCOPE_TEXT: Record<string, string> = {
  cluster: '集群',
  kuboard: 'KuBuddy',
  namespace: '名称空间',
};

const SCOPE_TAG: Record<string, 'danger' | 'success' | 'warning'> = {
  cluster: 'warning',
  kuboard: 'danger',
  namespace: 'success',
};

const submitting = ref(false);
const groups = ref<Array<{ label: string; value: string }>>([]);
const clusters = ref<Array<{ id: string; label: string }>>([]);
const namespaces = ref<Array<{ label: string; value: string }>>([]);

const form = reactive<{
  clusterId: string;
  groups: string[];
  namespace: string;
}>({ clusterId: '', groups: [], namespace: '' });

const roleUid = computed(() =>
  String(props.role?.metadata?.uid ?? props.role?.uid ?? ''),
);
const roleName = computed(() =>
  String(props.role?.metadata?.name ?? props.role?.name ?? ''),
);
const scopeType = computed(() => String(props.role?.spec?.scopeType ?? ''));

watch(visible, async (open) => {
  if (!open) {
    return;
  }
  form.clusterId = '';
  form.groups = [];
  form.namespace = '';
  namespaces.value = [];
  await Promise.all([loadClusters(), loadGroups()]);
});

/** 用户组下拉：`exclude-role` 只在非 namespace 作用域下传（见文件头注记）。 */
async function loadGroups() {
  try {
    const page: any = await listUserGroups({
      excludeRole: scopeType.value === 'namespace' ? undefined : roleUid.value,
      pageSize: 100,
    });
    groups.value = (page?.list ?? []).map((g: any) => ({
      label: String(g?.metadata?.name ?? ''),
      value: String(g?.metadata?.uid ?? ''),
    }));
  } catch (error: any) {
    ElMessage.error(error?.message ?? '加载用户组失败');
  }
}

async function loadClusters() {
  try {
    const list: any[] = (await selectCluster()) ?? [];
    clusters.value = [
      { id: '*', label: '任意集群' },
      ...list.map((c) => ({
        id: String(c?.id ?? ''),
        label: [c?.name, c?.id, c?.version].filter(Boolean).join(' '),
      })),
    ];
  } catch (error: any) {
    ElMessage.error(error?.message ?? '加载集群列表失败');
  }
}

async function loadNamespaces() {
  if (!form.clusterId || form.clusterId === '*') {
    // clusterId='*' 时后端按 cluster_id='*' 查不到行 ⇒ 只留「任意名称空间」
    namespaces.value = [{ label: '任意名称空间', value: '*' }];
    return;
  }
  try {
    const list: any[] =
      (await selectNamespace({ clusterId: form.clusterId })) ?? [];
    const seen = new Set<string>();
    const items = list
      .map((n) => String(n?.name ?? ''))
      .filter((name) => name && !seen.has(name) && seen.add(name));
    namespaces.value = [
      { label: '任意名称空间', value: '*' },
      ...items.map((name) => ({ label: name, value: name })),
    ];
  } catch (error: any) {
    ElMessage.error(error?.message ?? '加载名称空间失败');
  }
}

async function onClusterChange() {
  // 上游：切集群清空名称空间（模板里的 onChange）
  form.namespace = '';
  await loadNamespaces();
}

function onNamespaceChange(value: string) {
  if (value === '*') {
    ElMessage.warning(STAR_NAMESPACE_TIP);
  }
}

function onClusterSingleChange(value: string) {
  if (value === '*') {
    ElMessage.warning(STAR_CLUSTER_TIP);
  }
}

function validate(): boolean {
  if (form.groups.length === 0) {
    ElMessage.warning('请选择用户组');
    return false;
  }
  if (scopeType.value === 'cluster' && !form.clusterId) {
    ElMessage.warning('请选择集群');
    return false;
  }
  if (scopeType.value === 'namespace') {
    if (!form.clusterId) {
      ElMessage.warning('请选择集群');
      return false;
    }
    if (!form.namespace) {
      ElMessage.warning('请选择名称空间');
      return false;
    }
  }
  return true;
}

async function submit() {
  if (!validate()) {
    return;
  }
  const items: Array<Record<string, string>> = [];
  for (const groupId of form.groups) {
    const item: Record<string, string> = { groupId, roleId: roleUid.value };
    if (form.clusterId) {
      item.scopeCluster = form.clusterId;
    }
    if (form.namespace) {
      item.scopeNamespace = form.namespace;
    }
    items.push(item);
  }
  submitting.value = true;
  try {
    await bindGroupRole(items);
    ElMessage.success(`成功绑定用户组到角色 ${roleName.value}`);
    visible.value = false;
    emit('saved');
  } catch (error: any) {
    ElMessage.error(error?.message ?? '绑定失败');
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <el-dialog
    v-model="visible"
    :close-on-click-modal="false"
    title="新增用户组角色绑定"
    width="60%"
  >
    <template #footer>
      <el-button @click="visible = false">取消</el-button>
      <el-button :loading="submitting" type="primary" @click="submit">
        确定
      </el-button>
    </template>

    <el-form label-width="160px" :model="form" @submit.prevent>
      <el-descriptions border :column="1" title="用户组角色绑定">
        <el-descriptions-item label="角色">
          <el-form-item label="角色名称">
            <span class="mono">{{ roleName || '--' }}</span>
            <el-tag
              v-if="scopeType"
              class="ml10"
              size="small"
              :type="SCOPE_TAG[scopeType] ?? 'info'"
            >
              {{ SCOPE_TEXT[scopeType] ?? scopeType }}
            </el-tag>
          </el-form-item>
        </el-descriptions-item>

        <el-descriptions-item label="用户组">
          <el-form-item label="用户组名称" required>
            <el-select
              v-model="form.groups"
              class="w-480"
              filterable
              multiple
              placeholder="请选择用户组"
            >
              <el-option
                v-for="g in groups"
                :key="g.value"
                :label="g.label"
                :value="g.value"
              />
            </el-select>
          </el-form-item>
        </el-descriptions-item>

        <el-descriptions-item
          v-if="scopeType && scopeType !== 'kuboard'"
          label="绑定作用域"
        >
          <el-form-item label="关联集群" required>
            <el-select
              v-model="form.clusterId"
              class="w-480"
              filterable
              placeholder="请选择集群"
              @change="
                (v: string) => {
                  onClusterSingleChange(v);
                  onClusterChange();
                }
              "
            >
              <el-option
                v-for="c in clusters"
                :key="c.id"
                :label="c.label"
                :value="c.id"
              />
            </el-select>
          </el-form-item>

          <el-form-item
            v-if="scopeType === 'namespace'"
            label="关联名称空间"
            required
          >
            <el-select
              v-model="form.namespace"
              class="w-480"
              :disabled="!form.clusterId"
              filterable
              placeholder="请选择名称空间"
              @change="onNamespaceChange"
            >
              <el-option
                v-for="n in namespaces"
                :key="n.value"
                :label="n.label"
                :value="n.value"
              />
            </el-select>
          </el-form-item>
        </el-descriptions-item>
      </el-descriptions>
    </el-form>
  </el-dialog>
</template>

<style scoped lang="scss">
.mono {
  font-family: var(--el-font-family-mono, monospace);
}

.ml10 {
  margin-left: 10px;
}

.w-480 {
  width: 480px;
}
</style>
