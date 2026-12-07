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

import { formatAuthTime } from '../time';

defineOptions({ name: 'AuthGroups' });

const router = useRouter();

const name = ref('');
const status = ref('');
const createRange = ref<any>([]);
const rows = ref<any[]>([]);
const total = ref(0);
const loading = ref(false);

const columns: AuthColumn[] = [
  { field: 'uid', title: '编号', width: 150 },
  { field: 'name', title: '名称', width: 180 },
  { field: 'description', title: '描述', width: 300 },
  { field: 'status', title: '状态', width: 110 },
  { field: 'createdAt', title: '创建时间', width: 180 },
  { field: 'updatedAt', title: '更新时间', width: 180 },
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
  };
}

async function load() {
  loading.value = true;
  try {
    const res: any = await listUserGroups({
      name: name.value || undefined,
      pageNum: 1,
      pageSize: 100,
    });
    const list = (res?.list ?? []) as KubuddyUserGroup[];
    rows.value = list.map((g) => toRow(g));
    total.value = Number(res?.total ?? list.length);
  } catch {
    rows.value = [];
    total.value = 0;
  } finally {
    loading.value = false;
  }
}

function onReset() {
  name.value = '';
  status.value = '';
  createRange.value = [];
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
    add-text="新增用户组"
    batch-delete-text="批量删除用户组"
    :columns="columns"
    :data="rows"
    detail-title="组信息"
    :loading="loading"
    :total="total"
    @add="ElMessage.info('新增用户组表单待接入')"
    @batch-delete="onBatchDelete"
    @delete="onDelete"
    @edit="(row: any) => router.push(`/auth/groups/${row.uid}`)"
    @refresh="load"
    @reset="onReset"
  >
    <template #filters>
      <span class="fl">名称 :</span>
      <el-input
        v-model="name"
        class="w-220"
        placeholder="请输入名称"
        size="small"
      />
      <span class="fl">状态 :</span>
      <el-select
        v-model="status"
        class="w-180"
        placeholder="请选择状态"
        size="small"
      >
        <el-option label="已启用" value="enabled" />
        <el-option label="已禁用" value="disabled" />
      </el-select>
    </template>

    <template #filters-extra>
      <span class="fl">创建时间 :</span>
      <el-date-picker
        v-model="createRange"
        class="w-300"
        end-placeholder="结束日期"
        range-separator="至"
        start-placeholder="开始日期"
        size="small"
        type="datetimerange"
      />
    </template>

    <template #action="{ row }">
      <span class="link" @click.stop="router.push(`/auth/groups/${row.uid}`)"
        >编辑</span
      >
      <span class="link danger" @click.stop="onDelete(row)">删除</span>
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

.link {
  margin-right: 10px;
  color: var(--el-color-primary);
  cursor: pointer;

  &.danger {
    color: var(--el-color-danger);
  }
}
</style>
