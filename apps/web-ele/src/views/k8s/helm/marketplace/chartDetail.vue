<script setup lang="ts">
/**
 * Chart 详情（菜单路由 /helm/marketplace/view）。
 *
 * 入参：query.repo（仓库名）、query.name（Chart 名）、query.version（可选版本）
 * 取数：
 *   · 元信息  GET /api/helm.kuboard.cn/v4/charts/{repo}/{name}/chart-info
 *   · README  GET /api/helm.kuboard.cn/v4/charts/{repo}/{name}/readme
 *   · 版本    GET /api/helm.kuboard.cn/v4/charts/{repo}/{name}/versions
 */
import { onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { ElMessage } from '#/adapter/element-plus';
import { useVbenVxeGrid } from '#/adapter/vxe-table';
import {
  getChartInfo,
  getChartReadme,
  listChartVersions,
} from '#/api/core/helm';

defineOptions({ name: 'HelmMarketplaceView' });

const route = useRoute();
const router = useRouter();

const repo = String(route.query.repo ?? '');
const name = String(route.query.name ?? '');
const version = String(route.query.version ?? '');

const info = ref<any>({});
const readme = ref('');
const loading = ref(false);

const [Grid, gridApi] = useVbenVxeGrid<Record<string, any>>({
  gridOptions: {
    columns: [
      { field: 'version', title: '版本', width: 160 },
      { field: 'appVersion', title: '应用版本', width: 140 },
      { field: 'kubeVersion', title: 'K8s 版本', width: 140 },
      { field: 'description', title: '描述', minWidth: 320 },
    ],
    data: [],
    height: 'auto',
    pagerConfig: { pageSize: 20, pageSizes: [10, 20, 50, 100] },
  },
});

async function loadInfo() {
  if (!repo || !name) {
    ElMessage.warning('缺少仓库或 Chart 参数');
    return;
  }
  loading.value = true;
  try {
    const [detailRes, readmeRes, versions] = await Promise.all([
      getChartInfo(repo, name, version || undefined),
      getChartReadme(repo, name, version || undefined),
      listChartVersions(repo, name),
    ]);
    info.value = detailRes ?? {};
    readme.value = readmeRes ?? '';
    gridApi.setGridOptions({
      data: (Array.isArray(versions) ? versions : []).map((item: any) => ({
        appVersion: item.appVersion ?? '',
        description: item.description ?? '',
        kubeVersion: item.kubeVersion ?? '',
        version: item.version ?? '',
      })),
    });
  } catch (error: any) {
    ElMessage.error(error?.message ?? '加载 Chart 详情失败');
  } finally {
    loading.value = false;
  }
}

function goInstall() {
  router.push({
    path: '/helm/releases/install',
    query: { name, repo, version: info.value?.version ?? version },
  });
}

onMounted(loadInfo);
</script>

<template>
  <div v-loading="loading" class="page">
    <div class="head">
      <h3 class="title">{{ info?.name ?? name }}</h3>
      <div class="actions">
        <el-button type="primary" @click="goInstall">安装此 Chart</el-button>
        <el-button @click="router.back()">取消</el-button>
      </div>
    </div>

    <el-descriptions :column="3" border class="info">
      <el-descriptions-item label="仓库">{{ repo }}</el-descriptions-item>
      <el-descriptions-item label="名称">
        {{ info?.name ?? name }}
      </el-descriptions-item>
      <el-descriptions-item label="版本">
        {{ info?.version ?? '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="应用版本">
        {{ info?.appVersion ?? '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="K8s 版本">
        {{ info?.kubeVersion ?? '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="类型">
        {{ info?.type ?? '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="描述" :span="3">
        {{ info?.description ?? '-' }}
      </el-descriptions-item>
      <el-descriptions-item v-if="info?.home" label="主页" :span="3">
        {{ info.home }}
      </el-descriptions-item>
      <el-descriptions-item
        v-if="info?.keywords?.length"
        label="关键字"
        :span="3"
      >
        {{ info.keywords.join('、') }}
      </el-descriptions-item>
      <el-descriptions-item
        v-if="info?.maintainers?.length"
        label="维护者"
        :span="3"
      >
        {{ info.maintainers.map((m: any) => m?.name).join('、') }}
      </el-descriptions-item>
    </el-descriptions>

    <h4 class="section-title">可用版本</h4>
    <Grid />

    <h4 class="section-title">README</h4>
    <pre class="readme">{{ readme || '该 Chart 未提供 README' }}</pre>
  </div>
</template>

<style scoped>
.page {
  padding: 12px;
}

.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}

.title {
  margin: 0;
}

.actions {
  display: flex;
  gap: 8px;
}

.info {
  margin-bottom: 12px;
}

.section-title {
  margin: 18px 0 8px;
}

.readme {
  max-height: 50vh;
  padding: 12px;
  overflow: auto;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  word-break: break-all;
  white-space: pre-wrap;
  background: var(--el-fill-color-lighter);
  border-radius: 4px;
}
</style>
