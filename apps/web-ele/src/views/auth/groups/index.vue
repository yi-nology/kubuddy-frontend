<script setup lang="ts">
import type { KubuddyUserGroup } from '#/api/core/auth';
import type { AuthColumn } from '#/components/auth-column';

/**
 * 用户组列表（对应原版 auth/groups/index.vue）。
 *
 * 原版版式：过滤卡（名称 / 状态 / 创建时间）+ 查询 / 重置 / 展开；
 * 工具栏：新增用户组 / 批量删除用户组；表格列：编号 | 名称 | 描述 | 状态 |
 * 创建时间 | 更新时间 | 操作（编辑 / 删除）；常驻详情面板：组信息 + 更新时间 + 编辑 / 删除。
 */
import { onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';

import { ElMessage, ElMessageBox } from '#/adapter/element-plus';
import { deleteUserGroups, listUserGroups } from '#/api/core/auth';
import AuthListPage from '#/components/AuthListPage.vue';
import KbRowAction from '#/components/KbRowAction.vue';

import {
  AUTH_PAGE_SIZE_DEFAULT,
  buildAuthQuery,
  buildAuthTimeRange,
  clampAuthPage,
  resolveAuthTotal,
} from '../query';
import { formatAuthTime } from '../time';
import GroupFormDrawer from './components/GroupFormDrawer.vue';

defineOptions({ name: 'AuthGroups' });

const router = useRouter();

/** 新增用户组抽屉（ISSUE-131：表单此前未接入，只弹占位 toast）。 */
const createVisible = ref(false);

function openCreate() {
  editUid.value = '';
  createVisible.value = true;
}

/** 编辑态抽屉（原版行内「编辑」打开的是抽屉，不是详情页 ⇒ 交互形态对齐）。 */
const editUid = ref('');

function openEdit(row: any) {
  editUid.value = String(row?.uid ?? '');
  if (editUid.value) {
    createVisible.value = true;
  }
}

function onCreateSaved(uid: string) {
  // 编辑态保存 ⇒ 留在列表并刷新（原版编辑抽屉保存后不跳页）；
  // 新增态保存 ⇒ 跳详情页（原版同款）。
  if (editUid.value) {
    editUid.value = '';
    load();
    return;
  }
  if (uid) {
    router.push(`/auth/groups/${uid}`);
    return;
  }
  load();
}

const name = ref('');
const status = ref('');
const createRange = ref<any>([]);
const rows = ref<any[]>([]);
const total = ref(0);
const loading = ref(false);
/** 服务端分页：页码与每页条数由本页持有。 */
const pageNum = ref(1);
const pageSize = ref(AUTH_PAGE_SIZE_DEFAULT);

/**
 * 列宽对齐原版 index-CarUAVF9.js：名称 / 描述 / 状态为弹性列；
 * 「更新时间」是自适应可选列（原版 isShow:false + useAdaptiveColumns）：
 * 其余列宽之和 778，加上本列 160 得阈值 938；1440（1147）与 1280（987）均显示。
 */
const columns: AuthColumn[] = [
  // 编号列走 slot 渲染成 el-link（对齐原版 renderMetadataUid）。
  { field: 'uid', slot: 'uid', title: '编号', width: 140 },
  { field: 'name', flexMinWidth: 80, title: '名称' },
  { field: 'description', flexMinWidth: 80, title: '描述' },
  { field: 'status', flexMinWidth: 80, title: '状态' },
  { field: 'createdAt', title: '创建时间', width: 190 },
  { adaptive: true, field: 'updatedAt', title: '更新时间', width: 160 },
];

function dash(v: any): string {
  return v === undefined || v === null || v === '' ? '--' : String(v);
}

function statusText(s?: string): string {
  if (s === 'enabled') return '已启用';
  if (s === 'disabled') return '已禁用';
  return s ?? '--';
}

function toRow(g: KubuddyUserGroup) {
  const meta = g?.metadata ?? {};
  const spec = g?.spec ?? {};
  return {
    __raw: g,
    createdAt: formatAuthTime(meta.createTime),
    description: dash(spec.description),
    name: dash(meta.name),
    status: statusText(g?.status?.status),
    uid: dash(meta.uid),
    updatedAt: formatAuthTime(meta.updateTime),
    // 展开块用**原始 ISO**（原版 `el-descriptions` 直接渲染 metadata 串，带毫秒与时区）。
    rawCreate: meta.createTime ?? '--',
    rawUpdate: meta.updateTime ?? '--',
  };
}

/** 服务端排序（ISSUE-138）：name / description / status / createTime / updateTime。 */
const sortBy = ref('');
const sortDir = ref<'' | 'asc' | 'desc'>('');
const SORT_KEYS: Record<string, string> = {
  createdAt: 'createTime',
  description: 'description',
  name: 'name',
  status: 'status',
  updatedAt: 'updateTime',
};

function onSort({ field, dir }: { dir: '' | 'asc' | 'desc'; field: string }) {
  sortBy.value = dir ? (SORT_KEYS[field] ?? '') : '';
  sortDir.value = sortBy.value ? dir : '';
  pageNum.value = 1;
  void load();
}

async function load() {
  loading.value = true;
  try {
    // status / startTime / endTime 后端 listGroup 都认（biz/service/auth.go:2203+），
    // 之前只发了 name ⇒ 页面上的「状态」与「创建时间」筛选是空转的。
    const res: any = await listUserGroups(
      buildAuthQuery(
        {
          name: name.value,
          status: status.value,
          sortBy: sortBy.value || undefined,
          sortOrder: sortDir.value || undefined,
          ...buildAuthTimeRange(createRange.value),
        },
        { pageNum: pageNum.value, pageSize: pageSize.value },
      ),
    );
    const list = (res?.list ?? []) as KubuddyUserGroup[];
    rows.value = list.map((g) => toRow(g));
    total.value = resolveAuthTotal(
      res?.total,
      pageNum.value,
      pageSize.value,
      list.length,
    );
    const fixed = clampAuthPage(pageNum.value, pageSize.value, total.value);
    if (fixed !== pageNum.value) {
      pageNum.value = fixed;
      await load();
    }
  } catch {
    rows.value = [];
    total.value = 0;
  } finally {
    loading.value = false;
  }
}

/** 「查询」：筛选条件变了 ⇒ 回第 1 页。 */
function onQuery() {
  pageNum.value = 1;
  load();
}

function onPageChange(next: number) {
  pageNum.value = Number(next) || 1;
  load();
}

function onPageSizeChange(size: number) {
  pageSize.value = Number(size) || AUTH_PAGE_SIZE_DEFAULT;
  pageNum.value = 1;
  load();
}

function onReset() {
  name.value = '';
  status.value = '';
  createRange.value = [];
  pageNum.value = 1;
  load();
}

async function onBatchDelete(records: any[]) {
  if (!records?.length) {
    ElMessage.warning('请先选择要删除的用户组');
    return;
  }
  try {
    await ElMessageBox.confirm(
      `确认删除选中的 ${records.length} 个用户组吗？`,
      '确认',
      { type: 'warning' },
    );
  } catch {
    return;
  }
  await deleteUserGroups(records.map((r) => r.uid));
  ElMessage.success('删除成功');
  load();
}

async function onDelete(row: any) {
  try {
    await ElMessageBox.confirm(`确认删除用户组「${row.name}」吗？`, '确认', {
      type: 'warning',
    });
  } catch {
    return;
  }
  await deleteUserGroups([row.uid]);
  ElMessage.success('删除成功');
  load();
}

onMounted(load);
</script>

<template>
  <AuthListPage
    :action-width="330"
    :checkbox-first="true"
    add-text="新增用户组"
    batch-delete-text="批量删除用户组"
    :columns="columns"
    :data="rows"
    :loading="loading"
    :page-num="pageNum"
    :page-size="pageSize"
    :total="total"
    :sortable-fields="[
      'name',
      'description',
      'status',
      'createdAt',
      'updatedAt',
    ]"
    @add="openCreate"
    @sort-change="onSort"
    @batch-delete="onBatchDelete"
    @delete="onDelete"
    @edit="openEdit"
    @page-change="onPageChange"
    @page-size-change="onPageSizeChange"
    @refresh="onQuery"
    @reset="onReset"
  >
    <template #filters>
      <el-form-item label="名称">
        <el-input
          v-model="name"
          class="w-220"
          placeholder="请输入名称"
          size="small"
        />
      </el-form-item>
      <el-form-item label="状态">
        <el-select
          v-model="status"
          class="w-180"
          placeholder="请选择状态"
          size="small"
        >
          <el-option label="已启用" value="enabled" />
          <el-option label="已禁用" value="disabled" />
        </el-select>
      </el-form-item>
    </template>

    <template #filters-extra>
      <el-form-item data-kb-span="2" label="创建时间">
        <el-date-picker
          v-model="createRange"
          class="w-300"
          end-placeholder="结束日期"
          range-separator="至"
          start-placeholder="开始日期"
          size="small"
          type="datetimerange"
        />
      </el-form-item>
    </template>

    <!--
      编号列：对齐原版 renderMetadataUid —— el-link（primary + text-mono），
      点编号跳详情页 /auth/groups/:uid。
    -->
    <template #uid="{ row }">
      <el-link
        class="text-mono"
        type="primary"
        @click.stop="router.push(`/auth/groups/${row.uid}`)"
      >
        {{ row.uid }}
      </el-link>
    </template>

    <template #action="{ row }">
      <!-- 行内动作（差异 C6）：原版是 button.el-button.is-link + div.kb-op-actions，
           间距来自 EP 的 .el-button + .el-button{margin-left:12px}。 -->
      <div class="kb-op-actions">
        <KbRowAction icon="edit" label="编辑" @click.stop="openEdit(row)" />
        <KbRowAction
          icon="delete"
          label="删除"
          type="danger"
          @click.stop="onDelete(row)"
        />
      </div>
    </template>

    <!-- 展开行：对齐原版「组信息」块（字段序 + 原始 ISO 时间）。 -->
    <template #expand="{ row }">
      <div class="expand-detail">
        <el-descriptions :column="1" border size="small" title="组信息">
          <el-descriptions-item label="编号">
            {{ row.uid }}
          </el-descriptions-item>
          <el-descriptions-item label="名称">
            {{ row.name }}
          </el-descriptions-item>
          <el-descriptions-item label="状态">
            {{ row.status }}
          </el-descriptions-item>
          <el-descriptions-item label="更新时间">
            {{ row.rawUpdate }}
          </el-descriptions-item>
          <el-descriptions-item label="创建时间">
            {{ row.rawCreate }}
          </el-descriptions-item>
          <el-descriptions-item label="描述">
            {{ row.description }}
          </el-descriptions-item>
        </el-descriptions>
      </div>
    </template>

    <template #detail="{ row }">
      <el-descriptions :column="1" border size="small">
        <el-descriptions-item label="编号">
          {{ row?.uid ?? '--' }}
        </el-descriptions-item>
        <el-descriptions-item label="名称">
          {{ row?.name ?? '--' }}
        </el-descriptions-item>
        <el-descriptions-item label="描述">
          {{ row?.description ?? '--' }}
        </el-descriptions-item>
        <el-descriptions-item label="状态">
          {{ row?.status ?? '--' }}
        </el-descriptions-item>
        <el-descriptions-item label="更新时间">
          {{ row?.updatedAt ?? '--' }}
        </el-descriptions-item>
      </el-descriptions>
    </template>
  </AuthListPage>

  <GroupFormDrawer
    v-model="createVisible"
    :uid="editUid"
    @saved="onCreateSaved"
  />
</template>

<style scoped lang="scss">
.fl {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.w-180 {
  width: 180px;
}

.w-220 {
  width: 220px;
}

.w-300 {
  width: 300px;
}

.expand-detail {
  padding: 4px 12px;
}

/* 行内动作容器（差异 C6）：间距数字 = 原版实测 12px（EP .el-button + .el-button）。 */
.kb-op-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  min-width: 0;
}

.link {
  color: var(--el-color-primary);
  cursor: pointer;

  &.danger {
    color: var(--el-color-danger);
  }
}

/*
 * 编号列（el-link）的等宽字体。
 *
 * 原版 .text-mono 是**全局**规则（--kb-font-family-mono），复刻这边没有全局
 * .text-mono ⇒ 只给编号链接补上（计算栈与 clusters 页 .cluster-info__value--mono 同口径；
 * EP 未定义 --el-font-family-monospace）。
 */
.el-link.text-mono {
  font-family:
    ui-monospace, sfmono-regular, 'SF Mono', 'JetBrains Mono', menlo, consolas,
    'Liberation Mono', monospace;
}
</style>
