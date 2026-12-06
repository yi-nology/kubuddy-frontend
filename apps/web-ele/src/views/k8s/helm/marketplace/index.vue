<script setup lang="ts">
/**
 * Helm Chart 市场（菜单路由 /helm/marketplace/list）。
 *
 * 结构按原版 dist `index-D82FEwsc.js`（`/src/views/k8s/helm/marketplace/index.vue`）
 * 逐层还原，**不是表格**：
 *
 *   .helm-marketplace
 *   ├─ .market-toolbar
 *   │   ├─ .toolbar-left  > h2.market-title「Helm Chart 市场」
 *   │   └─ .toolbar-right > span.filter-label「集群:」+ el-select(200px, data-testid=market-cluster-select)
 *   │                      + span.filter-label「仓库:」+ el-select(200px, 全部仓库, clearable)
 *   │                      + el-input(280px, 搜索 Chart...) + el-button[primary] 搜索
 *   │                      + el-button 刷新 + el-button(data-testid=repo-manager-btn) 仓库管理
 *   ├─ loading  → .market-loading > el-skeleton[rows=6, animated]
 *   ├─ 空       → .kb-empty.kb-empty--neutral（.kb-empty__art / __title「暂无 Chart」/ __desc）
 *   └─ 有数据   → .chart-grid-scroll > .chart-grid > el-card.chart-card（shadow=hover）
 *                  .chart-card-header（.chart-name / .chart-version「v{version}」）
 *                  .chart-card-body（.chart-meta[App:] / .chart-meta[仓库:] / p.chart-description）
 *                  .chart-card-footer（el-button[size=small, primary]「查看详情」）
 *
 * 两个抽屉（原版也是抽屉，`repos`/`view` 两个路由单独访问时渲染为空页）：
 *   · RepoManager  → 仓库管理
 *   · ChartDetail  → Chart 详情（visible / chart / cluster-id）
 *
 * 取数：
 *   · 仓库  GET /api/helm.kubuddy.cn/v4/chart-repos
 *   · Chart GET /api/helm.kubuddy.cn/v4/charts?keyword=&repoName=
 */
import { onMounted, ref, watch } from 'vue';

import { listChartRepos, listCharts } from '#/api/core/helm';
import { useClusterStore } from '#/store/cluster';

import ChartDetail from './chartDetail.vue';
import RepoManager from './repoManager.vue';

defineOptions({ name: 'HelmMarketplaceList' });

const clusterStore = useClusterStore();

const chartClusterId = ref('');

const loading = ref(false);
const keyword = ref('');
const repoName = ref('');
const repos = ref<any[]>([]);
const charts = ref<any[]>([]);

const repoVisible = ref(false);
const detailVisible = ref(false);
const detailClusterId = ref('');
const selectedChart = ref<any>(null);

/** 仓库下拉的选项值：原版用 `repo.name`（不是 id）。 */
async function loadRepos() {
  try {
    const list = await listChartRepos();
    repos.value = Array.isArray(list) ? list : [];
  } catch {
    repos.value = [];
  }
}

async function search() {
  loading.value = true;
  try {
    const list = await listCharts({
      keyword: keyword.value.trim() || undefined,
      repoName: repoName.value || undefined,
    });
    charts.value = Array.isArray(list) ? list : [];
  } catch {
    charts.value = [];
  } finally {
    loading.value = false;
  }
}

function refreshAll() {
  loadRepos();
  search();
}

/** 原版：点卡片或「查看详情」都打开 Chart 详情抽屉，并带上当前集群。 */
function openDetail(chart: any) {
  selectedChart.value = chart;
  detailClusterId.value = chartClusterId.value;
  detailVisible.value = true;
}

// 原版 watch(clusterIds)：没有选中集群时取第一个
watch(
  () => clusterStore.clusters,
  (list) => {
    if (!chartClusterId.value && list?.length) {
      chartClusterId.value = clusterStore.uidOf(list[0]);
    }
  },
);

onMounted(async () => {
  await clusterStore.load();
  if (!chartClusterId.value) {
    chartClusterId.value = clusterStore.currentId || '';
  }
  await loadRepos();
  await search();
});
</script>

<template>
  <div class="helm-marketplace">
    <div class="market-toolbar">
      <div class="toolbar-left">
        <h2 class="market-title">Helm Chart 市场</h2>
      </div>
      <div class="toolbar-right">
        <span class="filter-label">集群:</span>
        <el-select
          v-model="chartClusterId"
          data-testid="market-cluster-select"
          style="width: 200px"
        >
          <el-option
            v-for="c in clusterStore.clusters"
            :key="clusterStore.uidOf(c)"
            :label="clusterStore.nameOf(c) || clusterStore.uidOf(c)"
            :value="clusterStore.uidOf(c)"
          />
        </el-select>
        <span class="filter-label">仓库:</span>
        <el-select
          v-model="repoName"
          clearable
          placeholder="全部仓库"
          style="width: 200px"
          @change="search"
        >
          <el-option label="全部仓库" value="" />
          <el-option
            v-for="r in repos"
            :key="r?.name"
            :label="r?.name"
            :value="r?.name"
          />
        </el-select>
        <el-input
          v-model="keyword"
          clearable
          placeholder="搜索 Chart..."
          style="width: 280px"
          @keyup.enter="search"
        />
        <el-button type="primary" @click="search">搜索</el-button>
        <el-button style="margin-left: 0" @click="refreshAll">刷新</el-button>
        <el-button
          data-testid="repo-manager-btn"
          style="margin-left: 0"
          type="default"
          @click="repoVisible = true"
        >
          仓库管理
        </el-button>
      </div>
    </div>

    <div v-if="loading" class="market-loading">
      <el-skeleton :rows="6" animated />
    </div>
    <div v-else-if="charts.length === 0" class="kb-empty kb-empty--neutral">
      <div class="kb-empty__art">
        <svg fill="none" viewBox="0 0 64 64" width="64" height="64">
          <circle
            cx="32"
            cy="32"
            r="26"
            stroke="currentColor"
            stroke-width="2"
          />
          <path
            d="M32 18v28M20 26l24 12M44 26L20 38"
            stroke="currentColor"
            stroke-width="2"
          />
        </svg>
      </div>
      <p class="kb-empty__title">暂无 Chart</p>
      <p class="kb-empty__desc">
        当前 Helm 仓库里还没有可安装的 Chart。可以刷新仓库，或在「系统管理 →
        Helm 仓库」添加新的仓库。
      </p>
    </div>
    <div v-else class="chart-grid-scroll">
      <div class="chart-grid">
        <el-card
          v-for="c in charts"
          :key="c.name"
          class="chart-card"
          shadow="hover"
          @click="openDetail(c)"
        >
          <div class="chart-card-header">
            <span class="chart-name">{{ c.name }}</span>
            <span class="chart-version">v{{ c.version }}</span>
          </div>
          <div class="chart-card-body">
            <div class="chart-meta">
              <span class="meta-label">App:</span>
              <span class="meta-value">{{ c.appVersion || '-' }}</span>
            </div>
            <div class="chart-meta">
              <span class="meta-label">仓库:</span>
              <span class="meta-value">{{ c.repository }}</span>
            </div>
            <p class="chart-description">{{ c.description }}</p>
          </div>
          <div class="chart-card-footer">
            <el-button size="small" type="primary" @click.stop="openDetail(c)">
              查看详情
            </el-button>
          </div>
        </el-card>
      </div>
    </div>

    <RepoManager v-model:visible="repoVisible" @repos-updated="loadRepos" />
    <ChartDetail
      v-model:visible="detailVisible"
      :chart="selectedChart"
      :cluster-id="detailClusterId"
    />
  </div>
</template>

<style scoped>
.helm-marketplace {
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 16px;
}

.market-toolbar {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 16px;
}

.toolbar-left {
  display: flex;
  align-items: center;
}

.market-title {
  margin: 0;
  font-size: var(--kb-font-size-2xl);
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.toolbar-right {
  display: flex;
  gap: 12px;
  align-items: center;
}

.filter-label {
  font-size: var(--kb-font-size-base);
  color: var(--el-text-color-secondary);
  white-space: nowrap;
}

.market-loading {
  padding: 24px;
}

.chart-grid-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}

.chart-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
  gap: 16px;
}

.chart-card {
  cursor: pointer;
  transition:
    transform 0.2s,
    box-shadow 0.2s;
}

.chart-card:hover {
  transform: translateY(-2px);
}

.chart-card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}

.chart-name {
  font-size: var(--kb-font-size-md);
  font-weight: 600;
  color: var(--kb-color-primary-text);
}

.chart-version {
  padding: 2px 8px;
  font-size: var(--kb-font-size-xs);
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color-light);
  border-radius: var(--kb-radius-sm);
}

.chart-card-body {
  margin-bottom: 12px;
}

.chart-meta {
  display: flex;
  gap: 4px;
  align-items: center;
  margin-bottom: 4px;
  font-size: var(--kb-font-size-sm);
}

.meta-label {
  color: var(--el-text-color-secondary);
}

.meta-value {
  color: var(--el-text-color-primary);
}

.chart-description {
  display: -webkit-box;
  margin: 8px 0 0;
  overflow: hidden;
  -webkit-line-clamp: 2;
  font-size: var(--kb-font-size-sm);
  line-height: 1.5;
  color: var(--el-text-color-regular);
  -webkit-box-orient: vertical;
}

.chart-card-footer {
  text-align: right;
}

/* 空状态（原版 KbEmptyState 的 .kb-empty 结构；本项目没有该全局组件，这里按同一套类名自绘） */
.kb-empty {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 8px;
  align-items: center;
  justify-content: center;
  padding: 48px 16px;
}

.kb-empty__art {
  display: flex;
  color: var(--el-text-color-placeholder);
}

.kb-empty__title {
  margin: 0;
  font-size: var(--kb-font-size-md);
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.kb-empty__desc {
  max-width: 520px;
  margin: 0;
  font-size: var(--kb-font-size-sm);
  line-height: 1.6;
  color: var(--el-text-color-secondary);
  text-align: center;
}
</style>
