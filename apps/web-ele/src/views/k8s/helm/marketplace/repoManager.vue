<script setup lang="ts">
/**
 * Chart 仓库管理（菜单路由 /helm/marketplace/repos）。
 *
 * 取数：
 *   · 列表    GET    /api/helm.kubuddy.cn/v4/chart-repos
 *   · 新增    POST   /api/helm.kubuddy.cn/v4/chart-repos
 *   · 编辑    PUT    /api/helm.kubuddy.cn/v4/chart-repos/{id}
 *   · 删除    DELETE /api/helm.kubuddy.cn/v4/chart-repos/{id}
 *   · 刷新    PUT    /api/helm.kubuddy.cn/v4/chart-repos/{id}/refresh
 */
import { onMounted, ref } from 'vue';

import { ElMessage, ElMessageBox } from '#/adapter/element-plus';
import { useVbenVxeGrid } from '#/adapter/vxe-table';
import {
  createChartRepo,
  deleteChartRepo,
  listChartRepos,
  refreshChartRepo,
  updateChartRepo,
} from '#/api/core/helm';

defineOptions({ name: 'HelmMarketplaceRepos' });

const loading = ref(false);
const submitting = ref(false);

const dialogVisible = ref(false);
const dialogMode = ref<'create' | 'edit'>('create');
const editingId = ref('');

const form = ref({
  insecureSkipTlsVerify: false,
  name: '',
  passCredentialsAll: false,
  password: '',
  url: '',
  username: '',
});

/** 仓库状态 → 中文。 */
const STATUS_TEXT: Record<string, string> = {
  failed: '同步失败',
  pending: '待同步',
  ready: '就绪',
  refreshing: '同步中',
};

const [Grid, gridApi] = useVbenVxeGrid<Record<string, any>>({
  gridOptions: {
    columns: [
      { field: 'name', title: '名称', width: 180 },
      { field: 'url', title: 'URL', minWidth: 280 },
      { field: 'statusText', title: '状态', width: 120 },
      { field: 'chartCount', title: 'Chart 数', width: 100 },
      { field: 'lastUpdateTime', title: '最近更新', width: 200 },
      { field: 'lastError', title: '错误信息', minWidth: 220 },
      {
        field: 'action',
        slots: { default: 'action' },
        title: '操作',
        width: 200,
      },
    ],
    data: [],
    height: 'auto',
    pagerConfig: { pageSize: 20, pageSizes: [10, 20, 50, 100] },
  },
});

async function loadRepos() {
  loading.value = true;
  try {
    const list = await listChartRepos();
    gridApi.setGridOptions({
      data: (Array.isArray(list) ? list : []).map((item: any) => ({
        chartCount: item.chartCount ?? 0,
        id: item.id,
        lastError: item.lastError ?? '',
        lastUpdateTime: item.lastUpdateTime ?? '',
        name: item.name ?? '',
        statusText: STATUS_TEXT[item.status] ?? item.status ?? '',
        url: item.url ?? '',
      })),
    });
  } catch (error: any) {
    gridApi.setGridOptions({ data: [] });
    ElMessage.error(error?.message ?? '加载仓库列表失败');
  } finally {
    loading.value = false;
  }
}

function openCreate() {
  dialogMode.value = 'create';
  editingId.value = '';
  form.value = {
    insecureSkipTlsVerify: false,
    name: '',
    passCredentialsAll: false,
    password: '',
    url: '',
    username: '',
  };
  dialogVisible.value = true;
}

function openEdit(row: any) {
  dialogMode.value = 'edit';
  editingId.value = row?.id ?? '';
  form.value = {
    insecureSkipTlsVerify: false,
    name: row?.name ?? '',
    passCredentialsAll: false,
    password: '',
    url: row?.url ?? '',
    username: '',
  };
  dialogVisible.value = true;
}

async function submit() {
  if (!form.value.url.trim()) {
    ElMessage.warning('请填写仓库 URL');
    return;
  }
  if (dialogMode.value === 'create' && !form.value.name.trim()) {
    ElMessage.warning('请填写仓库名称');
    return;
  }
  submitting.value = true;
  try {
    if (dialogMode.value === 'create') {
      await createChartRepo({
        insecureSkipTlsVerify: form.value.insecureSkipTlsVerify,
        name: form.value.name.trim(),
        passCredentialsAll: form.value.passCredentialsAll,
        password: form.value.password,
        url: form.value.url.trim(),
        username: form.value.username,
      });
      ElMessage.success('仓库已添加');
    } else {
      await updateChartRepo(editingId.value, {
        insecureSkipTlsVerify: form.value.insecureSkipTlsVerify,
        passCredentialsAll: form.value.passCredentialsAll,
        password: form.value.password,
        url: form.value.url.trim(),
        username: form.value.username,
      });
      ElMessage.success('仓库已更新');
    }
    dialogVisible.value = false;
    await loadRepos();
  } catch (error: any) {
    ElMessage.error(error?.message ?? '保存仓库失败');
  } finally {
    submitting.value = false;
  }
}

async function onDelete(row: any) {
  try {
    await ElMessageBox.confirm(`确认删除仓库 ${row?.name}？`, '删除确认', {
      confirmButtonText: '删除',
      type: 'warning',
    });
  } catch {
    return;
  }
  try {
    await deleteChartRepo(row?.id);
    ElMessage.success('仓库已删除');
    await loadRepos();
  } catch (error: any) {
    ElMessage.error(error?.message ?? '删除仓库失败');
  }
}

async function onRefresh(row: any) {
  try {
    await refreshChartRepo(row?.id);
    ElMessage.success('仓库刷新已提交，稍后刷新列表查看结果');
    await loadRepos();
  } catch (error: any) {
    ElMessage.error(error?.message ?? '刷新仓库失败');
  }
}

onMounted(loadRepos);
</script>

<template>
  <div v-loading="loading" class="page">
    <div class="toolbar">
      <el-button type="primary" @click="openCreate">添加仓库</el-button>
      <el-button @click="loadRepos">刷新列表</el-button>
    </div>

    <Grid>
      <template #action="{ row }">
        <a class="row-action" @click.stop="onRefresh(row)">刷新</a>
        <a class="row-action" @click.stop="openEdit(row)">编辑</a>
        <a class="row-action danger" @click.stop="onDelete(row)">删除</a>
      </template>
    </Grid>

    <el-dialog
      v-model="dialogVisible"
      :title="dialogMode === 'create' ? '添加仓库' : '编辑仓库'"
      width="560px"
    >
      <el-form :model="form" label-width="130px">
        <el-form-item label="名称">
          <el-input
            v-model="form.name"
            :disabled="dialogMode === 'edit'"
            placeholder="仓库名称"
          />
        </el-form-item>
        <el-form-item label="URL">
          <el-input
            v-model="form.url"
            placeholder="https://charts.example.com"
          />
        </el-form-item>
        <el-form-item label="用户名">
          <el-input v-model="form.username" placeholder="可选" />
        </el-form-item>
        <el-form-item label="密码">
          <el-input
            v-model="form.password"
            placeholder="可选"
            show-password
            type="password"
          />
        </el-form-item>
        <el-form-item label="跳过 TLS 校验">
          <el-switch v-model="form.insecureSkipTlsVerify" />
        </el-form-item>
        <el-form-item label="透传凭据到子仓库">
          <el-switch v-model="form.passCredentialsAll" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button :loading="submitting" type="primary" @click="submit">
          确定
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.page {
  padding: 12px;
}

.toolbar {
  display: flex;
  gap: 8px;
  margin-bottom: 12px;
}

.row-action {
  margin-right: 10px;
  color: var(--el-color-primary);
  cursor: pointer;
}

.row-action.danger {
  color: var(--el-color-danger);
}
</style>
