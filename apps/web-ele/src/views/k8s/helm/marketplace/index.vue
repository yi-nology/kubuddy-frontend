<script setup lang="ts">
/**
 * Helm Chart 市场（菜单路由 /helm/marketplace/list）。
 *
 * 取数：
 *   · 仓库  GET /api/helm.kubuddy.cn/v4/chart-repos
 *   · Chart GET /api/helm.kubuddy.cn/v4/charts?keyword=&repoName=
 */
import { onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';

import { ElMessage } from '#/adapter/element-plus';
import { useVbenVxeGrid } from '#/adapter/vxe-table';
import { listChartRepos, listCharts } from '#/api/core/helm';

defineOptions({ name: 'HelmMarketplaceList' });

const router = useRouter();

const repos = ref<any[]>([]);
const keyword = ref('');
const repoName = ref('');
const loading = ref(false);

const [Grid, gridApi] = useVbenVxeGrid<Record<string, any>>({
  gridOptions: {
    columns: [
      { field: 'name', title: '名称', width: 220 },
      { field: 'repository', title: '仓库', width: 160 },
      { field: 'version', title: '版本', width: 130 },
      { field: 'appVersion', title: '应用版本', width: 130 },
      { field: 'description', title: '描述', minWidth: 320 },
      {
        field: 'action',
        slots: { default: 'action' },
        title: '操作',
        width: 170,
      },
    ],
    data: [],
    height: 'auto',
    pagerConfig: { pageSize: 20, pageSizes: [10, 20, 50, 100] },
  },
});

async function loadRepos() {
  try {
    const list = await listChartRepos();
    repos.value = Array.isArray(list) ? list : [];
  } catch {
    repos.value = [];
  }
}

async function loadCharts() {
  loading.value = true;
  try {
    const list = await listCharts({
      keyword: keyword.value.trim() || undefined,
      repoName: repoName.value || undefined,
    });
    gridApi.setGridOptions({
      data: (Array.isArray(list) ? list : []).map((item: any) => ({
        appVersion: item.appVersion ?? '',
        description: item.description ?? '',
        name: item.name ?? '',
        repository: item.repository ?? '',
        version: item.version ?? '',
      })),
    });
  } catch (error: any) {
    gridApi.setGridOptions({ data: [] });
    ElMessage.error(error?.message ?? '加载 Chart 列表失败');
  } finally {
    loading.value = false;
  }
}

function onReset() {
  keyword.value = '';
  repoName.value = '';
  loadCharts();
}

function goDetail(row: any) {
  router.push({
    path: '/helm/marketplace/view',
    query: { name: row.name, repo: row.repository },
  });
}

function goInstall(row: any) {
  router.push({
    path: '/helm/releases/install',
    query: { name: row.name, repo: row.repository, version: row.version },
  });
}

onMounted(async () => {
  await loadRepos();
  await loadCharts();
});
</script>

<template>
  <div v-loading="loading" class="page">
    <div class="toolbar">
      <el-input
        v-model="keyword"
        class="w-64"
        clearable
        placeholder="请输入 Chart 名称或描述"
        @keyup.enter="loadCharts"
      />
      <el-select
        v-model="repoName"
        class="w-48"
        clearable
        placeholder="全部仓库"
      >
        <el-option
          v-for="r in repos"
          :key="r?.id"
          :label="r?.name"
          :value="r?.name"
        />
      </el-select>
      <el-button type="primary" @click="loadCharts">搜索</el-button>
      <el-button @click="loadCharts">刷新</el-button>
      <el-button @click="onReset">重置</el-button>
      <el-button @click="router.push('/helm/marketplace/repos')">
        仓库管理
      </el-button>
    </div>

    <Grid>
      <template #action="{ row }">
        <a class="row-action" @click.stop="goDetail(row)">详情</a>
        <a class="row-action" @click.stop="goInstall(row)">安装</a>
      </template>
    </Grid>
  </div>
</template>

<style scoped>
.page {
  padding: 12px;
}

.toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 12px;
}

.w-64 {
  width: 280px;
}

.w-48 {
  width: 200px;
}

.row-action {
  margin-right: 10px;
  color: var(--el-color-primary);
  cursor: pointer;
}
</style>
