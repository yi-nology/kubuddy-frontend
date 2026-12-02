<script setup lang="ts">
import type { AuthorityNode } from '#/api/core/auth';

/**
 * 角色详情（对应原版 auth/roles/RolePage，路由 /auth/roles/:uid）。
 *
 * 原版版式：页头「选择自动刷新频率」；角色详情（编号 / 名称 / 描述 / 作用域类型 / 状态 /
 * 更新时间）；**权限授权**（业务视图 / API 视图（高级）/ 仅显示 KuBuddy 类型的授权项 /
 * 搜索资源 / 资源授权树 / 保存授权）；「关联用户组」表。
 *
 * 授权树的数据源＝后端 `/v4/authority-option/catalog?type=<scopeType>`（业务视图树），
 * 「API 视图（高级）」＝同一批叶子按 apiGroup 重排后的 API 视角树。
 */
import { computed, nextTick, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';

import { ElMessage, ElMessageBox } from '#/adapter/element-plus';
import {
  bindGroupRole,
  getAuthorityCatalog,
  getRole,
  listGroupRoleBindings,
  listUserGroups,
  unbindGroupRole,
  updateRole,
} from '#/api/core/auth';

defineOptions({ name: 'AuthRolePage' });

const route = useRoute();

/** 三种作用域的目录都要拉（对齐原版：业务视图树展示全量资源，他作用域只读）。 */
const SCOPE_TYPES = ['kuboard', 'cluster', 'namespace'] as const;

/**
 * 原版的「套用模板」预设（对齐原版 RolePageAuthorities 的模板表）。
 *
 * resources 里写的是**中文资源名**（与业务视图树的叶子标题一致），
 * '*' 表示该作用域下的全部资源。
 */
const TEMPLATES = [
  {
    id: 'readonly',
    resources: ['*'],
    scopeType: 'namespace',
    title: '只读查看',
    verbs: ['get', 'list'],
  },
  {
    id: 'app-ops',
    resources: ['守护进程集', '有状态副本集', '服务', '容器组', '路由', '部署'],
    scopeType: 'namespace',
    title: '应用运维',
    verbs: ['create', 'delete', 'get', 'list', 'update'],
  },
  {
    id: 'namespace-admin',
    resources: ['*'],
    scopeType: 'namespace',
    title: '命名空间管理员',
    verbs: ['create', 'delete', 'get', 'list', 'update'],
  },
  {
    id: 'cluster-admin',
    resources: ['*'],
    scopeType: 'cluster',
    title: '集群管理员',
    verbs: ['create', 'delete', 'get', 'list', 'update'],
  },
  {
    id: 'node-ops',
    resources: ['节点'],
    scopeType: 'cluster',
    title: '节点运维',
    verbs: ['get', 'list'],
  },
  {
    id: 'platform-admin',
    resources: ['*'],
    scopeType: 'kuboard',
    title: '平台管理',
    verbs: ['create', 'delete', 'get', 'list', 'update'],
  },
  {
    id: 'audit-readonly',
    resources: ['审计事件', '审计策略'],
    scopeType: 'kuboard',
    title: '审计只读',
    verbs: ['get', 'list'],
  },
];

const REFRESH_OPTIONS = [
  '1 分钟内，每 2 秒刷新',
  '3 分钟内，每 2 秒刷新',
  '5 分钟内，每 3 秒刷新',
  '10 分钟内，每 5 秒刷新',
  '10 分钟内，每 10 秒刷新',
];

const uid = computed(() => String(route.params.uid ?? ''));
const loading = ref(false);
const saving = ref(false);
const role = ref<any>(null);
const catalog = ref<AuthorityNode[]>([]);
const groupBindings = ref<any[]>([]);
const groupOptions = ref<any[]>([]);
const viewMode = ref<'api' | 'business'>('business');
const onlyKubuddy = ref(false);
const keyword = ref('');
const treeRef = ref<any>(null);
const bindOpen = ref(false);
const bindGroupId = ref('');
const templateId = ref('');

/** 角色自身的作用域（决定哪些叶子可勾选）。 */
const currentScope = computed(
  () =>
    (role.value?.spec?.scopeType ?? 'kuboard') as
      | 'cluster'
      | 'kuboard'
      | 'namespace',
);

/**
 * 合并三份目录（同 key 合并 children）⇒ 全量资源树。
 *
 * 原版后端按 scopeType 过滤目录（KuBuddy 角色只能看到 KuBuddy 级资源），
 * 但原版前端的业务视图树**展示全部作用域**，只把「其他作用域」的项置为只读。
 * ⇒ 复刻侧改为：三种作用域各拉一份，前端合并。
 */
function mergeCatalogs(lists: AuthorityNode[][]): AuthorityNode[] {
  const out: AuthorityNode[] = [];
  for (const list of lists) {
    for (const node of list ?? []) {
      const exist = out.find((n) => n.key === node.key);
      if (exist) {
        exist.children = mergeCatalogs([
          [...(exist.children ?? []), ...(node.children ?? [])],
        ]);
      } else {
        out.push({ ...node, children: mergeCatalogs([node.children ?? []]) });
      }
    }
  }
  return out;
}

/** 树的 props：他作用域的叶子只读（不可勾选）。 */
/** 树里是否存在「其他作用域」的项（用于显示只读提示）。 */
const hasOtherScopeItems = computed(() =>
  leaves.value.some((leaf) => leaf.scopeType !== currentScope.value),
);

const treeProps = computed(() => ({
  children: 'children',
  disabled: (node: AuthorityNode) =>
    Boolean(node.scopeType) && node.scopeType !== currentScope.value,
  label: 'title',
}));

function dash(v: any): string {
  return v === undefined || v === null || v === '' ? '--' : String(v);
}

function scopeText(s?: string): string {
  if (s === 'kuboard') return 'KuBuddy';
  if (s === 'cluster') return '集群';
  if (s === 'namespace') return '名称空间';
  return s ?? '--';
}

/** 业务视图树的叶子（带 apiGroup / resource 的授权项）。 */
const leaves = computed(() => {
  const out: AuthorityNode[] = [];
  const walk = (nodes: AuthorityNode[]) => {
    for (const n of nodes ?? []) {
      if (n.apiGroup && n.resource) out.push(n);
      if (n.children?.length) walk(n.children);
    }
  };
  walk(catalog.value);
  return out;
});

/** 「API 视图（高级）」＝同一批叶子按 apiGroup 重排。 */
const apiTree = computed(() => {
  const groups = new Map<string, AuthorityNode[]>();
  for (const leaf of leaves.value) {
    const g = leaf.apiGroup ?? '';
    let bucket = groups.get(g);
    if (!bucket) {
      bucket = [];
      groups.set(g, bucket);
    }
    bucket.push(leaf);
  }
  return [...groups.entries()].map(([g, items]) => ({
    children: items.map((i) => ({
      apiGroup: i.apiGroup,
      key: i.key,
      resource: i.resource,
      scopeType: i.scopeType,
      title: i.title,
      verbs: i.verbs,
    })),
    key: `api-group->${g}`,
    title: g,
  }));
});

/** 叶子过滤（仅 KuBuddy 类型 ＋ 搜索资源）。 */
function filterTree(nodes: AuthorityNode[]): AuthorityNode[] {
  const kw = keyword.value.trim();
  return (nodes ?? [])
    .map((n) => {
      const children = filterTree(n.children ?? []);
      const isLeaf = Boolean(n.apiGroup && n.resource);
      const hitKw = !kw || n.title.includes(kw) || children.length > 0;
      const hitScope =
        !onlyKubuddy.value || !isLeaf || n.scopeType === 'kuboard';
      if (isLeaf) {
        return hitKw && hitScope ? n : null;
      }
      return children.length > 0 ? { ...n, children } : null;
    })
    .filter(Boolean) as AuthorityNode[];
}

const treeData = computed(() => {
  if (viewMode.value === 'api') {
    return filterTree(apiTree.value as AuthorityNode[]);
  }
  return filterTree(catalog.value);
});

/** 角色已有规则 ⇒ 勾选树节点。 */
function checkedKeysOf(rules: any[]): string[] {
  const keys: string[] = [];
  for (const rule of rules ?? []) {
    for (const leaf of leaves.value) {
      if (
        leaf.apiGroup === rule?.apiGroup &&
        leaf.resource === rule?.resource &&
        !keys.includes(leaf.key)
      ) {
        keys.push(leaf.key);
      }
    }
  }
  return keys;
}

async function load() {
  loading.value = true;
  try {
    const detail: any = await getRole(uid.value);
    role.value = detail ?? null;
    const [tree, binds, groups]: any[] = await Promise.all([
      Promise.all(SCOPE_TYPES.map((t) => getAuthorityCatalog(t))).then(
        (lists) => mergeCatalogs(lists as AuthorityNode[][]),
      ),
      listGroupRoleBindings({ pageNum: 1, pageSize: 100, roleUid: uid.value }),
      listUserGroups({ pageNum: 1, pageSize: 100 }),
    ]);
    catalog.value = tree ?? [];
    groupBindings.value = binds?.list ?? [];
    groupOptions.value = groups?.list ?? [];
    await nextTick();
    treeRef.value?.setCheckedKeys(checkedKeysOf(detail?.spec?.rules ?? []));
  } catch (error: any) {
    ElMessage.error(error?.message ?? '加载失败');
  } finally {
    loading.value = false;
  }
}

/** 保存授权：勾选的叶子 ⇒ spec.rules。 */
async function onSave() {
  const checked: string[] = treeRef.value?.getCheckedKeys?.() ?? [];
  const rules = leaves.value
    .filter((leaf) => checked.includes(leaf.key))
    .map((leaf) => ({
      apiGroup: leaf.apiGroup ?? '',
      resource: leaf.resource ?? '',
      verbs: leaf.verbs ?? [],
    }));
  saving.value = true;
  try {
    await updateRole(uid.value, {
      spec: {
        ...role.value?.spec,
        rules,
      },
    });
    ElMessage.success('保存授权成功');
    load();
  } catch (error: any) {
    ElMessage.error(error?.message ?? '保存授权失败');
  } finally {
    saving.value = false;
  }
}

/**
 * 套用模板：把模板覆盖的叶子勾上（已有勾选保留）。
 *
 * 对齐原版：先确认「套用模板「X」会把权限添加到当前角色（已有权限保留），是否继续？」，
 * 完成后提示「已套用模板，共添加 N 项授权」。
 */
async function onApplyTemplate(id: string) {
  const tpl = TEMPLATES.find((t) => t.id === id);
  if (!tpl) return;
  try {
    await ElMessageBox.confirm(
      `套用模板「${tpl.title}」会把权限添加到当前角色（已有权限保留），是否继续？`,
      '提示',
      { type: 'warning' },
    );
  } catch {
    return;
  }
  const targets = leaves.value.filter(
    (leaf) =>
      leaf.scopeType === tpl.scopeType &&
      (tpl.resources.includes('*') || tpl.resources.includes(leaf.title ?? '')),
  );
  const checked = new Set<string>([
    ...((treeRef.value?.getCheckedKeys?.() ?? []) as string[]),
    ...targets.map((l) => l.key),
  ]);
  treeRef.value?.setCheckedKeys([...checked]);
  ElMessage.success(`已套用模板，共添加 ${targets.length} 项授权`);
}

function openBind() {
  bindGroupId.value = '';
  bindOpen.value = true;
}

async function onBind() {
  if (!bindGroupId.value) {
    ElMessage.warning('请选择用户组');
    return;
  }
  await bindGroupRole({ kbGroupId: bindGroupId.value, kbRoleId: uid.value });
  ElMessage.success('新增用户组角色绑定成功');
  bindOpen.value = false;
  load();
}

async function onUnbind(row: any) {
  try {
    await ElMessageBox.confirm(
      `确认删除用户组绑定「${row.groupName ?? row.kbGroupId}」吗？`,
      '确认',
      { type: 'warning' },
    );
  } catch {
    return;
  }
  await unbindGroupRole([row.id]);
  ElMessage.success('删除成功');
  load();
}

onMounted(load);
</script>

<template>
  <div class="detail-page" v-loading="loading">
    <div class="page-actions">
      <el-select
        class="refresh-select"
        placeholder="选择自动刷新频率"
        size="small"
      >
        <el-option
          v-for="opt in REFRESH_OPTIONS"
          :key="opt"
          :label="opt"
          :value="opt"
        />
      </el-select>
    </div>

    <el-card class="block">
      <template #header>角色详情</template>
      <el-descriptions :column="2" border size="small">
        <el-descriptions-item label="编号">
          {{ dash(role?.metadata?.uid) }}
        </el-descriptions-item>
        <el-descriptions-item label="名称">
          {{ dash(role?.metadata?.name) }}
        </el-descriptions-item>
        <el-descriptions-item label="描述">
          {{ dash(role?.spec?.description) }}
        </el-descriptions-item>
        <el-descriptions-item label="作用域类型">
          {{ scopeText(role?.spec?.scopeType) }}
        </el-descriptions-item>
        <el-descriptions-item label="状态">
          {{ dash(role?.status?.status) }}
        </el-descriptions-item>
        <el-descriptions-item label="更新时间">
          {{ dash(role?.metadata?.updateTime) }}
        </el-descriptions-item>
      </el-descriptions>
    </el-card>

    <el-card class="block">
      <template #header>
        <div class="block-head">
          <span>权限授权</span>
          <span>
            <el-button
              size="small"
              type="primary"
              :loading="saving"
              @click="onSave"
            >
              保存授权
            </el-button>
          </span>
        </div>
      </template>
      <div class="auth-toolbar">
        <el-radio-group v-model="viewMode" size="small">
          <el-radio-button value="business">业务视图</el-radio-button>
          <el-radio-button value="api">API 视图（高级）</el-radio-button>
        </el-radio-group>
        <el-checkbox v-model="onlyKubuddy">
          仅显示 KuBuddy 类型的授权项
        </el-checkbox>
        <el-select
          v-model="templateId"
          class="template-select"
          clearable
          placeholder="套用模板"
          size="small"
          @change="onApplyTemplate"
        >
          <el-option
            v-for="tpl in TEMPLATES"
            :key="tpl.id"
            :label="tpl.title"
            :value="tpl.id"
          />
        </el-select>
        <el-input
          v-model="keyword"
          class="search-input"
          clearable
          placeholder="搜索资源..."
          size="small"
        />
      </div>
      <div v-if="hasOtherScopeItems" class="scope-hint">
        其他类型角色的授权项仅作展示，请在对应类型角色中配置。
      </div>
      <el-tree
        ref="treeRef"
        class="auth-tree"
        :data="treeData"
        :props="treeProps"
        default-expand-all
        node-key="key"
        show-checkbox
      />
    </el-card>

    <el-card class="block">
      <template #header>
        <div class="block-head">
          <span>关联用户组</span>
          <span>
            <el-button size="small" type="primary" @click="openBind">
              新增用户组角色绑定
            </el-button>
          </span>
        </div>
      </template>
      <el-table :data="groupBindings" size="small">
        <el-table-column label="编号" prop="id" width="140" />
        <el-table-column label="用户组名称" prop="groupName" width="200" />
        <el-table-column label="作用域类型" width="130">
          <template #default="{ row }">
            {{ scopeText(row?.scopeType) }}
          </template>
        </el-table-column>
        <el-table-column label="关联集群" prop="scopeClusterName" width="170" />
        <el-table-column
          label="关联名称空间"
          prop="scopeNamespace"
          width="170"
        />
        <el-table-column label="绑定时间" prop="createTime" width="200" />
        <el-table-column label="操作" width="100">
          <template #default="{ row }">
            <span class="link danger" @click="onUnbind(row)">删除</span>
          </template>
        </el-table-column>
      </el-table>
    </el-card>

    <el-dialog v-model="bindOpen" title="新增用户组角色绑定">
      <el-form label-width="90px">
        <el-form-item label="用户组">
          <el-select
            v-model="bindGroupId"
            class="w-320"
            placeholder="请选择用户组"
          >
            <el-option
              v-for="g in groupOptions"
              :key="g?.metadata?.uid"
              :label="g?.metadata?.name"
              :value="g?.metadata?.uid"
            />
          </el-select>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="bindOpen = false">取消</el-button>
        <el-button type="primary" @click="onBind">确定</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped lang="scss">
.detail-page {
  padding: 12px;
}

.page-actions {
  display: flex;
  gap: 10px;
  margin-bottom: 12px;
}

.refresh-select {
  width: 200px;
}

.block {
  margin-bottom: 12px;
}

.block-head {
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
}

.auth-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
  margin-bottom: 10px;
}

.search-input {
  width: 240px;
}

.auth-tree {
  max-height: 420px;
  overflow: auto;
}

.link {
  color: var(--el-color-primary);
  cursor: pointer;

  &.danger {
    color: var(--el-color-danger);
  }
}

.w-320 {
  width: 320px;
}
</style>
