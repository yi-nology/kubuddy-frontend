<script setup lang="ts">
/**
 * Chart 仓库管理（原版 dist `repoManager-epf-uHMx.js`）。
 *
 * ⚠️ 原版这是一个 **el-drawer 对话框组件**（props: visible；emits: update:visible /
 *    repos-updated），挂到菜单路由 `/helm/marketplace/repos` 只是为了让路由存在 ——
 *    单独访问该路由时 visible 恒为 false ⇒ 页面渲染为空（原版实测 main.innerText === ''）。
 *    复刻此前把它做成了独立表格页，属于结构性偏差，这里按原版恢复成抽屉。
 *
 * 结构：
 *   drawer(title「Chart 仓库管理」, size 500px)
 *   ├─ header > .drawer-header（span 标题 + el-button[primary,small] 添加仓库）
 *   └─ body
 *      ├─ loading → .drawer-loading > el-skeleton[rows=4]
 *      ├─ .repo-list > .repo-card × N
 *      │     .repo-card-header（.repo-name + el-tag[status]）
 *      │     .repo-url
 *      │     .repo-meta（"{chartCount} 个 Chart" + "最近更新: {time}"）
 *      │     .repo-error（title=lastError > icon + .repo-error__text）
 *      │     .repo-actions（刷新 / 编辑 / 删除[popconfirm]）
 *      └─ el-empty[description「暂无仓库」]
 *   + el-dialog(添加仓库 / 编辑仓库, width 500px)
 *     表单字段顺序：Preset / Name / URL / Username / Password / Insecure TLS / Pass Credentials
 *
 * 取数：
 *   · 列表 GET    /api/helm.kubuddy.cn/v4/chart-repos
 *   · 新增 POST   /api/helm.kubuddy.cn/v4/chart-repos
 *   · 编辑 PUT    /api/helm.kubuddy.cn/v4/chart-repos/{id}
 *   · 删除 DELETE /api/helm.kubuddy.cn/v4/chart-repos/{id}
 *   · 刷新 PUT    /api/helm.kubuddy.cn/v4/chart-repos/{id}/refresh
 */
import { computed, ref, watch } from 'vue';

import { ElMessage } from '#/adapter/element-plus';
import {
  createChartRepo,
  deleteChartRepo,
  listChartRepos,
  refreshChartRepo,
  updateChartRepo,
} from '#/api/core/helm';
import { createLogger } from '#/utils/logger';

const log = createLogger('view.helm.repo-manager');

defineOptions({ name: 'HelmMarketplaceRepos' });

const props = withDefaults(defineProps<{ visible?: boolean }>(), {
  visible: false,
});

const emit = defineEmits<{
  reposUpdated: [];
  'update:visible': [boolean];
}>();

/** 原版内置的常用仓库预设（逐字照抄 dist 里的常量表）。 */
const PRESETS = [
  { name: 'bitnami', url: 'https://charts.bitnami.com/bitnami' },
  {
    name: 'prometheus-community',
    url: 'https://prometheus-community.github.io/helm-charts',
  },
  { name: 'grafana', url: 'https://grafana.github.io/helm-charts' },
  { name: 'jetstack', url: 'https://charts.jetstack.io' },
  {
    name: 'ingress-nginx',
    url: 'https://kubernetes.github.io/ingress-nginx',
  },
  { name: 'argo', url: 'https://argoproj.github.io/argo-helm' },
  { name: 'elastic', url: 'https://helm.elastic.co' },
  { name: 'jenkins', url: 'https://charts.jenkins.io' },
  { name: 'gitlab', url: 'https://charts.gitlab.io' },
  { name: 'longhorn', url: 'https://charts.longhorn.io' },
  { name: 'minio', url: 'https://charts.min.io' },
];

const loading = ref(false);
const repos = ref<any[]>([]);
const refreshing = ref<Set<string>>(new Set());

const formVisible = ref(false);
const editing = ref<any>(null);
const preset = ref('');
const submitting = ref(false);

const form = ref({
  insecureSkipTlsVerify: false,
  name: '',
  passCredentialsAll: false,
  password: null as null | string,
  url: '',
  username: null as null | string,
});

const drawerVisible = computed({
  get: () => props.visible,
  set: (v: boolean) => emit('update:visible', v),
});

const isEdit = computed(() => editing.value !== null);

function fmtTime(v: any): string {
  if (!v) return '-';
  try {
    return new Date(v).toLocaleString();
  } catch {
    return String(v);
  }
}

async function load() {
  loading.value = true;
  try {
    const list = await listChartRepos();
    repos.value = Array.isArray(list) ? list : [];
  } catch (error: any) {
    log.error('加载 Chart 仓库列表失败', error);
    ElMessage.error('仓库列表加载失败');
  } finally {
    loading.value = false;
  }
}

function onPresetChange(name: string) {
  const hit = PRESETS.find((p) => p.name === name);
  if (hit) {
    form.value.name = hit.name;
    form.value.url = hit.url;
  }
}

/** 刷新：原版先提示「仓库刷新已开始」，再每 2 秒轮询一次、最多 60 次，直到状态离开 refreshing。 */
async function onRefresh(repo: any) {
  if (refreshing.value.has(repo.id)) return;
  refreshing.value.add(repo.id);
  try {
    await refreshChartRepo(repo.id);
    ElMessage.success('仓库刷新已开始');
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 2000));
      const list = await listChartRepos();
      repos.value = Array.isArray(list) ? list : [];
      const cur = repos.value.find((r) => r.id === repo.id);
      if (!cur || cur.status !== 'refreshing') break;
    }
    await load();
    emit('reposUpdated');
  } catch (error: any) {
    log.error('刷新 Chart 仓库失败', error);
    ElMessage.error('仓库刷新失败');
  } finally {
    refreshing.value.delete(repo.id);
  }
}

function onEdit(repo: any) {
  editing.value = repo;
  preset.value = '';
  form.value = {
    insecureSkipTlsVerify: repo.insecureSkipTlsVerify ?? false,
    name: repo.name,
    passCredentialsAll: repo.passCredentialsAll ?? false,
    password: repo.password ?? null,
    url: repo.url,
    username: repo.username ?? null,
  };
  formVisible.value = true;
}

async function onDelete(repo: any) {
  try {
    await deleteChartRepo(repo.id);
    ElMessage.success('仓库已删除');
    await load();
    emit('reposUpdated');
  } catch (error: any) {
    log.error('删除 Chart 仓库失败', error);
    ElMessage.error('删除失败');
  }
}

async function onSave() {
  submitting.value = true;
  try {
    const payload = {
      insecureSkipTlsVerify: form.value.insecureSkipTlsVerify,
      passCredentialsAll: form.value.passCredentialsAll,
      password: form.value.password ?? undefined,
      url: form.value.url,
      username: form.value.username ?? undefined,
    };
    if (isEdit.value && editing.value) {
      await updateChartRepo(editing.value.id, payload);
      ElMessage.success('仓库已更新');
    } else {
      await createChartRepo({ ...payload, name: form.value.name });
      ElMessage.success('仓库已添加');
    }
    formVisible.value = false;
    editing.value = null;
    await load();
    emit('reposUpdated');
  } catch (error: any) {
    log.error('保存 Chart 仓库失败', error);
    ElMessage.error('保存失败');
  } finally {
    submitting.value = false;
  }
}

function onAdd() {
  editing.value = null;
  preset.value = '';
  form.value = {
    insecureSkipTlsVerify: false,
    name: '',
    passCredentialsAll: false,
    password: null,
    url: '',
    username: null,
  };
  formVisible.value = true;
}

watch(
  () => props.visible,
  (v) => {
    if (v) load();
  },
);

// 单独访问 /helm/marketplace/repos 时也要把列表拉起来（抽屉不开，数据预取与原版 visible=true 才拉取保持一致的表面行为）
</script>

<template>
  <el-drawer v-model="drawerVisible" size="500px">
    <template #header>
      <div class="drawer-header">
        <span>Chart 仓库管理</span>
        <el-button size="small" type="primary" @click="onAdd">
          添加仓库
        </el-button>
      </div>
    </template>

    <div v-if="loading" class="drawer-loading">
      <el-skeleton :rows="4" animated />
    </div>
    <div v-else>
      <div class="repo-list">
        <div v-for="repo in repos" :key="repo.id" class="repo-card">
          <div class="repo-card-header">
            <span class="repo-name">{{ repo.name }}</span>
            <el-tag
              :type="
                repo.status === 'ready'
                  ? 'success'
                  : repo.status === 'failed'
                    ? 'danger'
                    : 'warning'
              "
              size="small"
            >
              {{ repo.status }}
            </el-tag>
          </div>
          <div class="repo-url">{{ repo.url }}</div>
          <div class="repo-meta">
            <span>{{ repo.chartCount }} 个 Chart</span>
            <span v-if="repo.lastUpdateTime" class="repo-time">
              最近更新: {{ fmtTime(repo.lastUpdateTime) }}
            </span>
          </div>
          <div v-if="repo.lastError" :title="repo.lastError" class="repo-error">
            <svg
              class="repo-error__icon"
              fill="none"
              viewBox="0 0 16 16"
              width="16"
              height="16"
            >
              <circle cx="8" cy="8" r="6.5" stroke="currentColor" />
              <path
                d="M8 4.8v3.6M8 11h.01"
                stroke="currentColor"
                stroke-width="1.5"
              />
            </svg>
            <span class="repo-error__text">{{ repo.lastError }}</span>
          </div>
          <div class="repo-actions">
            <el-button
              size="small"
              :loading="refreshing.has(repo.id)"
              @click="onRefresh(repo)"
            >
              刷新
            </el-button>
            <el-button size="small" @click="onEdit(repo)">编辑</el-button>
            <el-popconfirm title="确认删除此仓库？" @confirm="onDelete(repo)">
              <template #reference>
                <el-button size="small" type="danger">删除</el-button>
              </template>
            </el-popconfirm>
          </div>
        </div>
      </div>
      <el-empty v-if="repos.length === 0" description="暂无仓库" />
    </div>

    <el-dialog
      v-model="formVisible"
      :title="isEdit ? '编辑仓库' : '添加仓库'"
      width="500px"
    >
      <el-form :model="form" label-width="120px">
        <el-form-item v-if="!isEdit" label="Preset">
          <el-select
            v-model="preset"
            clearable
            filterable
            placeholder="选择常用仓库..."
            style="width: 100%"
            @change="onPresetChange"
          >
            <el-option
              v-for="p in PRESETS"
              :key="p.name"
              :label="`${p.name} (${p.url})`"
              :value="p.name"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="Name" required>
          <el-input v-model="form.name" />
        </el-form-item>
        <el-form-item label="URL" required>
          <el-input v-model="form.url" />
        </el-form-item>
        <el-form-item label="Username">
          <el-input v-model="form.username" />
        </el-form-item>
        <el-form-item label="Password">
          <el-input v-model="form.password" type="password" show-password />
        </el-form-item>
        <el-form-item label="Insecure TLS">
          <el-switch v-model="form.insecureSkipTlsVerify" />
        </el-form-item>
        <el-form-item label="Pass Credentials">
          <el-switch v-model="form.passCredentialsAll" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="formVisible = false">取消</el-button>
        <el-button :loading="submitting" type="primary" @click="onSave">
          保存
        </el-button>
      </template>
    </el-dialog>
  </el-drawer>
</template>

<style scoped>
.drawer-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
}

.drawer-header > span {
  font-size: var(--kb-font-size-lg);
  line-height: 17px;
  color: var(--el-text-color-primary);
}

.drawer-loading {
  padding: 16px;
}

.repo-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.repo-card {
  padding: 12px 16px;
  background: var(--el-fill-color-light);
  border: 1px solid var(--el-border-color-light);
  border-radius: var(--kb-radius-md);
}

.repo-card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 4px;
}

.repo-name {
  font-size: var(--kb-font-size-md);
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.repo-url {
  margin-bottom: 8px;
  font-size: var(--kb-font-size-xs);
  color: var(--el-text-color-secondary);
  word-break: break-all;
}

.repo-meta {
  display: flex;
  gap: 12px;
  align-items: center;
  margin-bottom: 4px;
  font-size: var(--kb-font-size-xs);
  color: var(--el-text-color-secondary);
}

.repo-time {
  color: var(--el-text-color-placeholder);
}

.repo-error {
  display: flex;
  gap: 4px;
  align-items: center;
  margin: 4px 0;
  font-size: var(--kb-font-size-xs);
  line-height: 1.4;
  color: var(--el-color-danger);
}

.repo-error__icon {
  flex-shrink: 0;
  font-size: var(--kb-font-size-base);
}

.repo-error__text {
  display: -webkit-box;
  overflow: hidden;
  text-overflow: ellipsis;
  -webkit-line-clamp: 2;
  word-break: break-all;
  white-space: normal;
  -webkit-box-orient: vertical;
}

.repo-actions {
  display: flex;
  gap: 8px;
  align-items: center;
  margin-top: 8px;
}
</style>
