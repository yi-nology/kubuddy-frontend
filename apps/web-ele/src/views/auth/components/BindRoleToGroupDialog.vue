<script setup lang="ts">
/**
 * 「新增用户组角色绑定」对话框（逐字移植上游 `GroupRoleAddRole-p1yeRMQA.js`）。
 *
 * 上游语义（`GroupRoleAddRole` setup 里的 R/K/k）：
 *   · 表单 = `{scopeType, role, clusterIds[], clusterId, namespaces[]}`；
 *   · 切作用域类型 ⇒ 清空 clusterId / clusterIds / namespaces / role（K）；
 *   · 单选集群变 `*` ⇒ namespaces 直接置 `['*']`，否则清空（k）；
 *   · 提交按作用域分支拼**顶层数组**：
 *       kuboard   ⇒ `[{groupId, roleId}]`
 *       cluster   ⇒ 每个 clusterId 一条 `{groupId, roleId, scopeCluster}`
 *       namespace ⇒ 每个名称空间一条 `{groupId, roleId, scopeCluster, scopeNamespace}`
 *     （后端模型 `model/auth/auth.go:523`；发单对象 ⇒ 400，见 ISSUE-127）
 *   · 角色下拉按 `scopeType` 过滤，且 kuboard 作用域下 `exclude-group=<本组>`
 *     （后端 `biz/service/auth.go:2487/2490`）。
 *
 * ⚠️ 有意偏差 1 处：上游成功提示写的是
 *   ``$t("bindRoleToGroupSuccess") ${group.name}`` —— i18n 调用没被编译，界面上会**逐字**
 *   显示 `$t("bindRoleToGroupSuccess") <组名>`（同一个仓库的 GroupRoleAddGroup 用的是
 *   正常写法 `${t(...)}`）。这里按 zh 表的正确文案给出「成功绑定角色到用户组 <组名>」，
 *   不复制这个 i18n 误用（记在台账第二十九轮）。
 */
import { computed, reactive, ref, watch } from 'vue';

import { ElMessage } from '#/adapter/element-plus';
import { bindGroupRole, listRoles } from '#/api/core/auth';
import { selectCluster, selectNamespace } from '#/api/core/cluster';

defineOptions({ name: 'BindRoleToGroupDialog' });

const props = defineProps<{
  /** 目标用户组（KuboardUserGroup 或扁平行，取 metadata.uid / metadata.name）。 */
  group?: any;
  modelValue: boolean;
}>();

const emit = defineEmits<{
  saved: [];
  'update:modelValue': [value: boolean];
}>();

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
});

/** 作用域类型选项（对齐 KuboardAuthScopeTypeEnumWrapper 的三值）。 */
const SCOPE_OPTIONS = [
  { label: 'KuBuddy', value: 'kuboard' },
  { label: '集群', value: 'cluster' },
  { label: '名称空间', value: 'namespace' },
];

/** 上游 KbSelectCluster / KbSelectNamespace 的 '*' 冲突提示（逐字）。 */
const STAR_CLUSTER_TIP = '如果需要指定具体的集群，请先清除已选择的 ‘任意集群’';
const STAR_NAMESPACE_TIP =
  '如果需要指定具体的名称空间，请先清除已选择的 ‘任意名称空间’';

const submitting = ref(false);
const rolesLoading = ref(false);
const clusters = ref<Array<{ id: string; label: string }>>([]);
const roles = ref<Array<{ label: string; value: string }>>([]);
const namespaces = ref<Array<{ label: string; value: string }>>([]);

const form = reactive<{
  clusterId: string;
  clusterIds: string[];
  namespaces: string[];
  role: string;
  scopeType: string;
}>({
  clusterId: '',
  clusterIds: [],
  namespaces: [],
  role: '',
  scopeType: '',
});

const groupUid = computed(() =>
  String(props.group?.metadata?.uid ?? props.group?.uid ?? ''),
);
const groupName = computed(() =>
  String(props.group?.metadata?.name ?? props.group?.name ?? ''),
);

function reset() {
  form.scopeType = '';
  form.role = '';
  form.clusterId = '';
  form.clusterIds = [];
  form.namespaces = [];
  roles.value = [];
  namespaces.value = [];
}

watch(visible, async (open) => {
  if (!open) {
    return;
  }
  reset();
  await loadClusters();
});

/** 集群下拉：`select-cluster` + 头插「任意集群」（对齐 can-select-star）。 */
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

/** 名称空间下拉：`select-namespace` + 头插「任意名称空间」。 */
async function loadNamespaces() {
  if (!form.clusterId || form.clusterId === '*') {
    namespaces.value = [];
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

/** 角色下拉：按作用域类型过滤 + 排除已绑定的角色（上游 KbSelectRole）。 */
async function loadRoles(keyword?: string) {
  if (!form.scopeType) {
    roles.value = [];
    return;
  }
  rolesLoading.value = true;
  try {
    const page: any = await listRoles({
      excludeGroup: form.scopeType === 'kuboard' ? groupUid.value : undefined,
      name: keyword || undefined,
      pageSize: 100,
      scopeType: form.scopeType,
    });
    roles.value = (page?.list ?? []).map((r: any) => ({
      label: String(r?.metadata?.name ?? ''),
      value: String(r?.metadata?.uid ?? ''),
    }));
    if (roles.value.length === 0) {
      ElMessage.warning('没有可选项');
    }
  } catch (error: any) {
    ElMessage.error(error?.message ?? '加载角色失败');
  } finally {
    rolesLoading.value = false;
  }
}

function onScopeTypeChange() {
  // 上游 K()：切作用域把下钻字段与已选角色全部清掉
  form.clusterId = '';
  form.clusterIds = [];
  form.namespaces = [];
  form.role = '';
  namespaces.value = [];
  loadRoles();
}

async function onClusterChange(value: string) {
  // 上游 k()：单选集群为 '*' ⇒ namespaces 置 ['*']，否则清空（并重取名称空间）
  if (value === '*') {
    form.namespaces = ['*'];
    namespaces.value = [];
    return;
  }
  form.namespaces = [];
  await loadNamespaces();
}

function onClusterIdsChange(value: string[]) {
  if (value.includes('*')) {
    form.clusterIds = ['*'];
    ElMessage.warning(STAR_CLUSTER_TIP);
  }
}

function onNamespacesChange(value: string[]) {
  if (value.includes('*')) {
    form.namespaces = ['*'];
    ElMessage.warning(STAR_NAMESPACE_TIP);
  }
}

function validate(): boolean {
  if (!form.scopeType) {
    ElMessage.warning('请选择作用域类型');
    return false;
  }
  if (form.scopeType === 'cluster' && form.clusterIds.length === 0) {
    ElMessage.warning('请选择集群');
    return false;
  }
  if (form.scopeType === 'namespace') {
    if (!form.clusterId) {
      ElMessage.warning('请选择集群');
      return false;
    }
    if (form.clusterId !== '*' && form.namespaces.length === 0) {
      ElMessage.warning('请选择名称空间');
      return false;
    }
  }
  if (!form.role) {
    ElMessage.warning('请选择角色');
    return false;
  }
  return true;
}

async function submit() {
  if (!validate()) {
    return;
  }
  const groupId = groupUid.value;
  const items: Array<Record<string, string>> = [];
  if (form.scopeType === 'kuboard') {
    items.push({ groupId, roleId: form.role });
  } else if (form.scopeType === 'cluster') {
    for (const clusterId of form.clusterIds) {
      items.push({ groupId, roleId: form.role, scopeCluster: clusterId });
    }
  } else {
    for (const namespace of form.namespaces) {
      items.push({
        groupId,
        roleId: form.role,
        scopeCluster: form.clusterId,
        scopeNamespace: namespace,
      });
    }
  }
  submitting.value = true;
  try {
    await bindGroupRole(items);
    ElMessage.success(`成功绑定角色到用户组 ${groupName.value}`);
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
        <el-descriptions-item label="用户组">
          <el-form-item label="用户组名称">
            <span class="mono">{{ groupName || '--' }}</span>
          </el-form-item>
        </el-descriptions-item>

        <el-descriptions-item label="绑定作用域">
          <el-form-item label="作用域类型" required>
            <el-select
              v-model="form.scopeType"
              class="w-320"
              placeholder="请选择作用域类型"
              @change="onScopeTypeChange"
            >
              <el-option
                v-for="item in SCOPE_OPTIONS"
                :key="item.value"
                :label="item.label"
                :value="item.value"
              />
            </el-select>
          </el-form-item>

          <el-form-item
            v-if="form.scopeType === 'cluster'"
            label="关联集群"
            required
          >
            <el-select
              v-model="form.clusterIds"
              class="w-480"
              filterable
              multiple
              placeholder="请选择集群"
              @change="onClusterIdsChange"
            >
              <el-option
                v-for="c in clusters"
                :key="c.id"
                :label="c.label"
                :value="c.id"
              />
            </el-select>
          </el-form-item>

          <template v-if="form.scopeType === 'namespace'">
            <el-form-item label="关联集群" required>
              <el-select
                v-model="form.clusterId"
                class="w-480"
                filterable
                placeholder="请选择集群"
                @change="onClusterChange"
              >
                <el-option
                  v-for="c in clusters"
                  :key="c.id"
                  :label="c.label"
                  :value="c.id"
                />
              </el-select>
            </el-form-item>
            <el-form-item label="关联名称空间" required>
              <el-select
                v-if="form.clusterId !== '*'"
                v-model="form.namespaces"
                class="w-480"
                :disabled="!form.clusterId"
                filterable
                multiple
                placeholder="请选择名称空间"
                @change="onNamespacesChange"
              >
                <el-option
                  v-for="n in namespaces"
                  :key="n.value"
                  :label="n.label"
                  :value="n.value"
                />
              </el-select>
              <el-tag v-else type="warning">任意名称空间</el-tag>
            </el-form-item>
          </template>
        </el-descriptions-item>

        <el-descriptions-item label="角色">
          <el-form-item label="角色名称" required>
            <el-select
              v-model="form.role"
              class="w-480"
              :disabled="!form.scopeType"
              filterable
              :loading="rolesLoading"
              placeholder="请选择角色"
              remote
              :remote-method="loadRoles"
              @visible-change="(open: boolean) => open && loadRoles()"
            >
              <el-option
                v-for="r in roles"
                :key="r.value"
                :label="r.label"
                :value="r.value"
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

.w-320 {
  width: 320px;
}

.w-480 {
  width: 480px;
}
</style>
