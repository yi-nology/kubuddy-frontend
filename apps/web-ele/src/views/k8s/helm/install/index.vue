<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';

/**
 * 安装 Helm Release（菜单路由 /helm/releases/install）。
 *
 * 取数：
 *   · 集群      GET /api/cluster.kubuddy.cn/v4/cluster
 *   · 命名空间  GET /k8s-api/{clusterId}/api/v1/namespaces
 *   · 仓库      GET /api/helm.kubuddy.cn/v4/chart-repos
 *   · Chart     GET /api/helm.kubuddy.cn/v4/charts?repoName=...
 *   · 版本      GET /api/helm.kubuddy.cn/v4/charts/{repo}/{name}/versions
 *   · 默认值    GET /api/helm.kubuddy.cn/v4/charts/{repo}/{name}/values
 *   · Schema    GET /api/helm.kubuddy.cn/v4/{clusterId}/namespaces/{ns}/charts/{repo}/{name}/values-schema
 *   · 安装      POST /api/helm.kubuddy.cn/v4/{clusterId}/namespaces/{ns}/releases
 */
import { ElMessage } from '#/adapter/element-plus';
import { listClusters } from '#/api/core/cluster';
import {
  flattenValuesSchema,
  getChartValues,
  getValuesSchema,
  installRelease,
  listChartRepos,
  listCharts,
  listChartVersions,
  schemaDefaultValues,
  toYaml,
  unflattenValues,
} from '#/api/core/helm';
import { k8sNamespaces } from '#/api/core/k8s';
import { copyText } from '#/utils/clipboard';

import { parseHelmPrefillQuery } from '../prefill';
import { releaseSessionRoute } from '../releaseSession';

defineOptions({ name: 'HelmReleaseInstall' });

const route = useRoute();
const router = useRouter();

const clusters = ref<any[]>([]);
const namespaces = ref<string[]>([]);
const repos = ref<any[]>([]);
const charts = ref<any[]>([]);
const versions = ref<any[]>([]);

const form = ref({
  chart: '',
  clusterId: '',
  createNamespace: false,
  dryRun: false,
  name: '',
  namespace: '',
  repo: '',
  timeout: 300,
  values: '',
  version: '',
  wait: false,
});

const submitting = ref(false);
const loadingNamespaces = ref(false);
let namespaceRequest = 0;
const loadingCharts = ref(false);
const loadingVersions = ref(false);
const loadingSchema = ref(false);

/** values.schema.json 展平后的字段。 */
const schemaFields = ref<any[]>([]);
const schemaValues = ref<Record<string, unknown>>({});
/** 初始化闸门：首屏按 query 回填期间不触发 watch 的重置逻辑。 */
const initialized = ref(false);

async function loadClusters(requestedId: unknown, requestedNamespace: unknown) {
  try {
    const res: any = await listClusters({ pageNum: 1, pageSize: 1000 });
    const list = res?.list ?? [];
    clusters.value = Array.isArray(list) ? list : [];
  } catch {
    clusters.value = [];
  }
  // Release 列表和市场都可以传入目标集群。显式目标失效时必须让用户重新选择。
  if (requestedId !== undefined) {
    if (
      typeof requestedId !== 'string' ||
      !requestedId ||
      clusters.value.every((c) => c?.metadata?.uid !== requestedId)
    ) {
      ElMessage.warning('原集群不可用，请重新选择安装集群');
      return;
    }
    form.value.clusterId = requestedId;
  } else {
    const picked =
      clusters.value.find((c: any) => c?.status?.importStatus === 'success') ??
      clusters.value[0];
    form.value.clusterId = picked?.metadata?.uid ?? '';
  }
  await loadNamespaces(
    form.value.clusterId,
    typeof requestedNamespace === 'string' ? requestedNamespace : '',
  );
}

async function loadNamespaces(clusterId: string, requestedNamespace = '') {
  const current = ++namespaceRequest;
  loadingNamespaces.value = Boolean(clusterId);
  namespaces.value = [];
  form.value.namespace = '';
  if (!clusterId) return;
  let available: string[] = [];
  try {
    const res: any = await k8sNamespaces(clusterId);
    const items = res?.items ?? [];
    available = Array.isArray(items)
      ? items.map((it: any) => it?.metadata?.name ?? '').filter(Boolean)
      : [];
  } catch {
    // 没有列出所有命名空间的权限时，仍允许手动输入目标命名空间。
  }
  if (current !== namespaceRequest || form.value.clusterId !== clusterId)
    return;
  namespaces.value = available;
  form.value.namespace = requestedNamespace || available[0] || 'default';
  loadingNamespaces.value = false;
}

async function loadRepos() {
  try {
    const list = await listChartRepos();
    repos.value = Array.isArray(list) ? list : [];
  } catch {
    repos.value = [];
  }
}

async function loadCharts() {
  charts.value = [];
  if (!form.value.repo) return;
  loadingCharts.value = true;
  try {
    const list = await listCharts({ repoName: form.value.repo });
    charts.value = Array.isArray(list) ? list : [];
  } catch {
    charts.value = [];
  } finally {
    loadingCharts.value = false;
  }
}

async function loadVersions() {
  versions.value = [];
  if (!form.value.repo || !form.value.chart) return;
  loadingVersions.value = true;
  try {
    const list = await listChartVersions(form.value.repo, form.value.chart);
    versions.value = Array.isArray(list) ? list : [];
  } catch {
    versions.value = [];
  } finally {
    loadingVersions.value = false;
  }
}

/** 拉取 chart 的默认 values 作为初始 YAML。 */
async function loadDefaultValues() {
  if (!form.value.repo || !form.value.chart) return;
  try {
    const text = await getChartValues(
      form.value.repo,
      form.value.chart,
      form.value.version,
    );
    form.value.values = text ?? '';
  } catch {
    form.value.values = '';
  }
}

/** 拉取 values.schema.json 并展平成表单字段。 */
async function loadSchema() {
  schemaFields.value = [];
  schemaValues.value = {};
  const clusterId = form.value.clusterId;
  if (
    !clusterId ||
    !form.value.namespace ||
    !form.value.repo ||
    !form.value.chart
  ) {
    return;
  }
  loadingSchema.value = true;
  try {
    const text = await getValuesSchema(
      clusterId,
      form.value.namespace,
      form.value.repo,
      form.value.chart,
      form.value.version,
    );
    if (!text) return;
    const parsed = JSON.parse(text);
    schemaFields.value = flattenValuesSchema(parsed);
    schemaValues.value = schemaDefaultValues(schemaFields.value);
  } catch {
    schemaFields.value = [];
    schemaValues.value = {};
  } finally {
    loadingSchema.value = false;
  }
}

/** 用 schema 表单生成 values YAML（覆盖当前 Values 文本）。 */
function applySchemaToValues() {
  if (schemaFields.value.length === 0) {
    ElMessage.warning('该 Chart 未提供 values.schema.json');
    return;
  }
  const nested = unflattenValues(schemaValues.value);
  form.value.values = toYaml(nested);
  ElMessage.success('已按表单生成 Values');
}

/**
 * 「复制」：把当前 Values (YAML) 文本复制到剪贴板。
 *
 * 原版真相源：/assets/js/HelmValuesEditor-DbR3dWB3.js（Values 编辑器的 options2 槽）
 *   —— 原版在 YAML 编辑器工具条上放了一颗「复制」按钮，走全局 v-copy 指令
 *      复制 YAML 文本（index-BKoGh5c-.js 的 v-copy：空值不动作、
 *      成功提示「复制成功」、失败只 console.error；写入在非安全上下文回落 execCommand）。
 * 本页的 Values 是纯文本框，故在 Values 表单项上方补一条同样的工具条。
 */
function copyValues() {
  return copyText(form.value.values ?? '');
}

async function submit() {
  if (!initialized.value || loadingNamespaces.value || submitting.value) return;
  if (!form.value.clusterId) {
    ElMessage.warning('请选择集群');
    return;
  }
  if (!form.value.namespace) {
    ElMessage.warning('请选择命名空间');
    return;
  }
  if (!form.value.repo || !form.value.chart) {
    ElMessage.warning('请选择仓库与 Chart');
    return;
  }
  if (!form.value.name) {
    ElMessage.warning('请填写 Release 名称');
    return;
  }
  submitting.value = true;
  try {
    const { clusterId, namespace, name: releaseName, dryRun } = form.value;
    const res = await installRelease(clusterId, namespace, {
      chart: `${form.value.repo}/${form.value.chart}`,
      createNamespace: form.value.createNamespace,
      dryRun,
      name: releaseName,
      namespace,
      timeout: form.value.timeout,
      values: form.value.values,
      version: form.value.version,
      wait: form.value.wait,
    });
    if (dryRun) {
      ElMessage.success('安装校验通过，未执行变更');
      return;
    }
    ElMessage.info('安装已提交');
    await router.push(
      releaseSessionRoute(clusterId, namespace, releaseName, 'install', res),
    );
  } catch (error: any) {
    ElMessage.error(error?.message ?? '安装失败');
  } finally {
    submitting.value = false;
  }
}

// 集群变化 ⇒ 重载命名空间
watch(
  () => form.value.clusterId,
  async (uid) => {
    if (!initialized.value) return;
    await loadNamespaces(uid);
  },
);

// 仓库变化 ⇒ 重载 Chart
watch(
  () => form.value.repo,
  async () => {
    if (!initialized.value) return;
    form.value.chart = '';
    form.value.version = '';
    await loadCharts();
    await loadSchema();
  },
);

// Chart 变化 ⇒ 重载版本
watch(
  () => form.value.chart,
  async () => {
    if (!initialized.value) return;
    form.value.version = '';
    await loadVersions();
    await loadDefaultValues();
    await loadSchema();
  },
);

// 版本变化 ⇒ 重载默认值与 schema
watch(
  () => form.value.version,
  async () => {
    if (!initialized.value) return;
    await loadDefaultValues();
    await loadSchema();
  },
);

onMounted(async () => {
  // 从 Chart 详情页跳转过来时带上 repo / name / version / values（兼容旧 chart 参数）；
  // values 也可能在 sessionStorage['helm-prefill-values']（大 values ≥ 100KB）。
  const q = route.query;
  const prefill = parseHelmPrefillQuery(
    q,
    typeof sessionStorage === 'undefined' ? undefined : sessionStorage,
  );
  if (prefill.repo) form.value.repo = prefill.repo;
  if (prefill.chart) form.value.chart = prefill.chart;
  if (prefill.version) form.value.version = prefill.version;

  await loadClusters(q.clusterId, q.namespace);
  await loadRepos();
  if (form.value.repo) await loadCharts();
  if (form.value.chart) {
    await loadVersions();
    await loadDefaultValues();
  }
  // 预填 values 覆盖 chart 默认 values。
  if (prefill.values !== undefined) form.value.values = prefill.values;
  await loadSchema();
  initialized.value = true;
});
</script>

<template>
  <div class="page">
    <!--
      页头（原版 .kb-page__title-row.width-full.flx-justify-between）：
      左侧标题「安装 Helm Release」，右侧按钮组「安装」(primary) / 「取消」，
      再加一颗圆形返回钮（ElIconBack，data-testid=kb-page-back）。
      复刻此前把「安装 / 取消」放在表单**底部** ⇒ 入口位置与原版不一致，本批移到页头。
    -->
    <div class="kb-page__title-row width-full flx-justify-between">
      <div class="kb-page__title-left">
        <span class="kb-page__title">安装 Helm Release</span>
      </div>
      <div class="kb-page__pre-buttons"></div>
      <div class="kb-page__buttons">
        <div class="el-button-group kb-page__buttons">
          <el-button
            data-testid="install-submit-btn"
            :disabled="!initialized || loadingNamespaces || !form.clusterId"
            :loading="submitting"
            type="primary"
            @click="submit"
          >
            安装
          </el-button>
          <el-button @click="router.back()">取消</el-button>
        </div>
        <el-button circle data-testid="kb-page-back" @click="router.back()">
          <!-- ElIconBack 的两条 path（本仓未声明 @element-plus/icons-vue 依赖 ⇒ 自绘内联 svg） -->
          <el-icon>
            <svg viewBox="0 0 1024 1024" xmlns="http://www.w3.org/2000/svg">
              <path
                d="M224 480h640a32 32 0 1 1 0 64H224a32 32 0 0 1 0-64"
                fill="currentColor"
              />
              <path
                d="m237.248 512 265.408 265.344a32 32 0 0 1-45.312 45.312l-288-288a32 32 0 0 1 0-45.312l288-288a32 32 0 1 1 45.312 45.312z"
                fill="currentColor"
              />
            </svg>
          </el-icon>
        </el-button>
      </div>
    </div>

    <el-card shadow="never">
      <el-form :model="form" label-width="150px">
        <el-form-item label="集群">
          <el-select
            v-model="form.clusterId"
            :disabled="!initialized"
            class="w-full"
            placeholder="请选择集群"
            filterable
          >
            <el-option
              v-for="c in clusters"
              :key="c?.metadata?.uid"
              :label="c?.metadata?.name"
              :value="c?.metadata?.uid"
            />
          </el-select>
        </el-form-item>

        <el-form-item label="命名空间">
          <el-select
            v-model="form.namespace"
            :disabled="!initialized || loadingNamespaces || !form.clusterId"
            class="w-full"
            placeholder="请选择命名空间"
            filterable
            allow-create
            default-first-option
          >
            <el-option
              v-for="ns in namespaces"
              :key="ns"
              :label="ns"
              :value="ns"
            />
          </el-select>
        </el-form-item>

        <el-form-item label="Chart 来源">
          <el-select
            v-model="form.repo"
            class="w-full"
            placeholder="请选择仓库"
            filterable
          >
            <el-option
              v-for="r in repos"
              :key="r?.id"
              :label="r?.name"
              :value="r?.name"
            >
              <span>{{ r?.name }}</span>
              <span class="repo-url">{{ r?.url }}</span>
            </el-option>
          </el-select>
        </el-form-item>

        <el-form-item label="Chart 名称">
          <el-select
            v-model="form.chart"
            class="w-full"
            :loading="loadingCharts"
            placeholder="请选择 Chart"
            filterable
          >
            <el-option
              v-for="c in charts"
              :key="c?.name"
              :label="c?.name"
              :value="c?.name"
            >
              <span>{{ c?.name }}</span>
              <span class="repo-desc">{{ c?.description }}</span>
            </el-option>
          </el-select>
        </el-form-item>

        <el-form-item label="Chart 版本">
          <el-select
            v-model="form.version"
            class="w-full"
            :loading="loadingVersions"
            placeholder="请选择版本"
            filterable
            clearable
          >
            <el-option
              v-for="v in versions"
              :key="v?.version"
              :label="v?.version"
              :value="v?.version"
            />
          </el-select>
        </el-form-item>

        <el-form-item label="Release 名称">
          <el-input v-model="form.name" placeholder="小写字母/数字/中划线" />
        </el-form-item>

        <el-form-item label="超时 (秒)">
          <el-input-number v-model="form.timeout" :min="0" :step="30" />
        </el-form-item>

        <el-form-item label="选项">
          <el-checkbox v-model="form.createNamespace">
            自动创建命名空间
          </el-checkbox>
          <el-checkbox v-model="form.wait">等待就绪</el-checkbox>
          <el-checkbox v-model="form.dryRun">仅 Dry-Run</el-checkbox>
        </el-form-item>

        <el-form-item label="Values (YAML)">
          <div class="values-box">
            <!--
              「复制」：原版 HelmValuesEditor-DbR3dWB3.js 的 options2 槽里就有一颗
              「复制」小按钮（绑定全局 v-copy 指令复制 YAML 文本；值为空时指令直接返回、
              不给提示）。本页的 Values 是纯文本框，故照此补一颗。
            -->
            <div class="values-toolbar">
              <el-button size="small" @click="copyValues">复制</el-button>
            </div>
            <el-input
              v-model="form.values"
              :rows="12"
              type="textarea"
              placeholder="在此编辑 values 配置"
            />
          </div>
        </el-form-item>

        <el-form-item
          v-if="schemaFields.length > 0 || loadingSchema"
          label="配置表单"
        >
          <div class="schema-box">
            <div v-if="loadingSchema" class="schema-hint">
              正在加载 values.schema.json…
            </div>
            <template v-else>
              <div
                v-for="field in schemaFields"
                :key="field.path"
                class="schema-row"
              >
                <template v-if="field.type === 'object'">
                  <div class="schema-group">{{ field.title }}</div>
                </template>
                <template v-else>
                  <label class="schema-label">
                    {{ field.title }}
                    <span v-if="field.required" class="required">*</span>
                  </label>
                  <el-select
                    v-if="field.enum?.length"
                    v-model="schemaValues[field.path]"
                    class="w-full"
                  >
                    <el-option
                      v-for="option in field.enum"
                      :key="String(option)"
                      :label="String(option)"
                      :value="option"
                    />
                  </el-select>
                  <el-switch
                    v-else-if="field.type === 'boolean'"
                    v-model="schemaValues[field.path]"
                  />
                  <el-input-number
                    v-else-if="
                      field.type === 'integer' || field.type === 'number'
                    "
                    v-model="schemaValues[field.path]"
                  />
                  <el-input
                    v-else
                    v-model="schemaValues[field.path]"
                    :placeholder="field.description ?? ''"
                  />
                </template>
              </div>
              <div class="schema-actions">
                <el-button
                  size="small"
                  type="primary"
                  @click="applySchemaToValues"
                >
                  按表单生成 Values
                </el-button>
                <span class="schema-hint">
                  提交以 Values (YAML) 文本为准，生成后请确认内容
                </span>
              </div>
            </template>
          </div>
        </el-form-item>
      </el-form>
    </el-card>
  </div>
</template>

<style scoped>
/* 页头（原版 .kb-page__title-row）：左侧标题 + 右侧按钮组。 */
.kb-page__title-row {
  display: flex;
  align-items: center;
  padding: 12px 0;
}

.flx-justify-between {
  justify-content: space-between;
}

.kb-page__title-left {
  display: flex;
  gap: 6px;
  align-items: center;
}

.kb-page__title {
  font-size: 20px;
  font-weight: 600;
  color: var(--el-color-primary);
}

.kb-page__pre-buttons {
  display: flex;
  gap: 8px;
  align-items: center;
  margin-right: 12px;
  margin-left: auto;
}

.kb-page__buttons {
  display: flex;
  align-items: center;
}

.page {
  padding: 12px;
}

.w-full {
  width: 100%;
}

/* Values (YAML) 区：工具条 + 文本框（原版 YAML 编辑器工具条上的「复制」）。 */
.values-box {
  width: 100%;
}

.values-toolbar {
  display: flex;
  justify-content: flex-end;
  margin-bottom: 4px;
}

.repo-url {
  float: right;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.repo-desc {
  float: right;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.schema-box {
  width: 100%;
  padding: 12px;
  background: var(--el-fill-color-lighter);
  border-radius: 6px;
}

.schema-row {
  display: flex;
  gap: 12px;
  align-items: center;
  margin-bottom: 10px;
}

.schema-group {
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.schema-label {
  flex-shrink: 0;
  width: 160px;
  font-size: 13px;
  color: var(--el-text-color-regular);
}

.required {
  color: var(--el-color-danger);
}

.schema-actions {
  display: flex;
  gap: 10px;
  align-items: center;
  margin-top: 6px;
}

.schema-hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
