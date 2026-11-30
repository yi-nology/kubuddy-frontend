<script setup lang="ts">
import type { KuboardRole } from '#/api/core/auth';
import type { AuthColumn } from '#/components/auth-column';

/**
 * 角色列表（对应原版 auth/roles/index.vue）。
 *
 * 原版版式：过滤卡（名称 / 作用域类型 / 创建时间）+ 查询 / 重置 / 展开；
 * 工具栏：新增角色 / 批量删除角色；表格列：编号 | 名称 | 描述 | 作用域类型 | 状态 |
 * 规则数 | 创建时间 | 更新时间 | 操作（编辑 / 删除）；常驻详情面板：概览 + 更新时间 +
 * 权限规则。
 */
import { onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';

import { ElMessage, ElMessageBox } from '#/adapter/element-plus';
import { deleteRoles, listRoles } from '#/api/core/auth';
import AuthListPage from '#/components/AuthListPage.vue';

defineOptions({ name: 'AuthRoles' });

const router = useRouter();

const name = ref('');
const scopeType = ref('');
const createRange = ref<any>([]);
const rows = ref<any[]>([]);
const total = ref(0);
const loading = ref(false);

const columns: AuthColumn[] = [
  { field: 'uid', title: '编号', width: 150 },
  { field: 'name', title: '名称', width: 180 },
  { field: 'description', title: '描述', width: 260 },
  { field: 'scopeType', title: '作用域类型', width: 120 },
  { field: 'status', title: '状态', width: 110 },
  { field: 'ruleCount', title: '规则数', width: 100 },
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

function scopeText(s?: string): string {
  if (s === 'kuboard') return 'KuBuddy';
  if (s === 'cluster') return '集群';
  if (s === 'namespace') return '名称空间';
  return s ?? '--';
}

function toRow(r: KuboardRole) {
  const meta = r?.metadata ?? {};
  const spec = r?.spec ?? {};
  return {
    __raw: r,
    createdAt: dash(meta.createTime),
    description: dash(spec.description),
    name: dash(meta.name),
    ruleCount: String((spec?.rules ?? []).length),
    scopeType: scopeText(spec?.scopeType),
    status: statusText(r?.status?.status),
    uid: dash(meta.uid),
    updatedAt: dash(meta.updateTime),
  };
}

async function load() {
  loading.value = true;
  try {
    const res: any = await listRoles({
      name: name.value || undefined,
      pageNum: 1,
      pageSize: 100,
    });
    const list = (res?.list ?? []) as KuboardRole[];
    rows.value = list.map((r) => toRow(r));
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
  scopeType.value = '';
  createRange.value = [];
  load();
}

async function onBatchDelete(records: any[]) {
  if (!records?.length) {
    ElMessage.warning('请先选择要删除的角色');
    return;
  }
  try {
    await ElMessageBox.confirm(
      `确认删除选中的 ${records.length} 个角色吗？`,
      '确认',
      { type: 'warning' },
    );
  } catch {
    return;
  }
  await deleteRoles(records.map((r) => r.uid));
  ElMessage.success('删除成功');
  load();
}

async function onDelete(row: any) {
  try {
    await ElMessageBox.confirm(`确认删除角色「${row.name}」吗？`, '确认', {
      type: 'warning',
    });
  } catch {
    return;
  }
  await deleteRoles([row.uid]);
  ElMessage.success('删除成功');
  load();
}

onMounted(load);
</script>

<template>
  <AuthListPage
    add-text="新增角色"
    batch-delete-text="批量删除角色"
    :columns="columns"
    :data="rows"
    detail-title="概览"
    :loading="loading"
    :total="total"
    @add="ElMessage.info('新增角色表单待接入')"
    @batch-delete="onBatchDelete"
    @delete="onDelete"
    @edit="(row: any) => router.push(`/auth/roles/${row.uid}`)"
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
      <span class="fl">作用域类型 :</span>
      <el-select
        v-model="scopeType"
        class="w-180"
        placeholder="请选择作用域类型"
        size="small"
      >
        <el-option label="KuBuddy" value="kuboard" />
        <el-option label="集群" value="cluster" />
        <el-option label="名称空间" value="namespace" />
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
      <span class="link" @click.stop="router.push(`/auth/roles/${row.uid}`)"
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
        <el-descriptions-item label="作用域类型">
          {{ row?.scopeType ?? '--' }}
        </el-descriptions-item>
        <el-descriptions-item label="状态">
          {{ row?.status ?? '--' }}
        </el-descriptions-item>
        <el-descriptions-item label="权限规则">
          {{ row?.ruleCount ?? '0' }}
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
