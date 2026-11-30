<script setup lang="ts">
/**
 * 升级 Helm Release（菜单路由 /helm/releases/:clusterId/:namespace/:name/upgrade）。
 *
 * 取数：
 *   · 详情    GET  /api/helm.kuboard.cn/v4/{clusterId}/namespaces/{ns}/releases/{name}
 *   · 当前值  GET  .../releases/{name}/revisions/{revision}/values
 *   · 仓库    GET  /api/helm.kuboard.cn/v4/chart-repos
 *   · Chart   GET  /api/helm.kuboard.cn/v4/charts?keyword=...
 *   · 版本    GET  /api/helm.kuboard.cn/v4/charts/{repo}/{name}/versions
 *   · Schema  GET  .../{clusterId}/namespaces/{ns}/charts/{repo}/{name}/values-schema
 *   · 升级    PUT  /api/helm.kuboard.cn/v4/{clusterId}/namespaces/{ns}/releases/{name}
 */
import { onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { ElMessage } from '#/adapter/element-plus';
import {
  flattenValuesSchema,
  getRelease,
  getReleaseValues,
  getValuesSchema,
  listChartRepos,
  listCharts,
  listChartVersions,
  schemaDefaultValues,
  toYaml,
  unflattenValues,
  upgradeRelease,
} from '#/api/core/helm';

defineOptions({ name: 'HelmReleaseUpgrade' });

const route = useRoute();
const router = useRouter();

const clusterId = String(route.params.clusterId ?? '');
const namespace = String(route.params.namespace ?? '');
const releaseName = String(route.params.name ?? '');

const detail = ref<any>({});
const repos = ref<any[]>([]);
const charts = ref<any[]>([]);
const versions = ref<any[]>([]);

const form = ref({
  chart: '',
  dryRun: false,
  repo: '',
  timeout: 300,
  values: '',
  version: '',
  wait: false,
});

const loading = ref(false);
const submitting = ref(false);
const loadingVersions = ref(false);
const loadingSchema = ref(false);

/** values.schema.json 展平后的字段。 */
const schemaFields = ref<any[]>([]);
const schemaValues = ref<Record<string, unknown>>({});
/** 初始化闸门：自动定位仓库/Chart 期间不触发 watch 的重置逻辑。 */
const initialized = ref(false);

async function loadRepos() {
  try {
    const list = await listChartRepos();
    repos.value = Array.isArray(list) ? list : [];
  } catch {
    repos.value = [];
  }
}

/** 依据当前 release 的 chart 名，在所有仓库里定位它属于哪个仓库。 */
async function detectRepo(chartName: string) {
  if (!chartName) return;
  try {
    const list = await listCharts({ keyword: chartName });
    const hit = (Array.isArray(list) ? list : []).find(
      (c: any) => c?.name === chartName,
    );
    if (hit?.repository) {
      form.value.repo = hit.repository;
      form.value.chart = chartName;
      await loadCharts();
      await loadVersions();
    }
  } catch {
    /* 定位失败时由用户手工选择仓库 */
  }
}

async function loadCharts() {
  charts.value = [];
  if (!form.value.repo) return;
  try {
    const list = await listCharts({ repoName: form.value.repo });
    charts.value = Array.isArray(list) ? list : [];
  } catch {
    charts.value = [];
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

/** 拉取 values.schema.json 并展平成表单字段。 */
async function loadSchema() {
  schemaFields.value = [];
  schemaValues.value = {};
  if (!clusterId || !namespace || !form.value.repo || !form.value.chart) {
    return;
  }
  loadingSchema.value = true;
  try {
    const text = await getValuesSchema(
      clusterId,
      namespace,
      form.value.repo,
      form.value.chart,
      form.value.version,
    );
    if (!text) return;
    schemaFields.value = flattenValuesSchema(JSON.parse(text));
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
  form.value.values = toYaml(unflattenValues(schemaValues.value));
  ElMessage.success('已按表单生成 Values');
}

async function loadDetail() {
  loading.value = true;
  try {
    detail.value = (await getRelease(clusterId, namespace, releaseName)) as any;
    const chartName = detail.value?.chartName ?? '';
    const revision = Number(detail.value?.revision ?? 0);
    form.value.version = detail.value?.chartVersion ?? '';
    // 预填当前 release 的 values
    if (revision > 0) {
      try {
        const text = await getReleaseValues(
          clusterId,
          namespace,
          releaseName,
          revision,
        );
        form.value.values = text ?? '';
      } catch {
        form.value.values = '';
      }
    }
    await detectRepo(chartName);
    await loadSchema();
  } catch (error: any) {
    ElMessage.error(error?.message ?? '加载 Release 详情失败');
  } finally {
    loading.value = false;
  }
}

async function submit() {
  if (!form.value.repo || !form.value.chart) {
    ElMessage.warning('请选择仓库与 Chart');
    return;
  }
  submitting.value = true;
  try {
    const res: any = await upgradeRelease(clusterId, namespace, releaseName, {
      chart: `${form.value.repo}/${form.value.chart}`,
      dryRun: form.value.dryRun,
      namespace,
      timeout: form.value.timeout,
      values: form.value.values,
      version: form.value.version,
      wait: form.value.wait,
    });
    ElMessage.success(
      `升级已提交${res?.sessionId ? `（会话 ${res.sessionId}）` : ''}`,
    );
    router.push(
      `/helm/releases/${encodeURIComponent(clusterId)}/${encodeURIComponent(namespace)}/${encodeURIComponent(releaseName)}/view`,
    );
  } catch (error: any) {
    ElMessage.error(error?.message ?? '升级失败');
  } finally {
    submitting.value = false;
  }
}

watch(
  () => form.value.repo,
  async () => {
    if (!initialized.value) return;
    form.value.chart = '';
    await loadCharts();
    await loadVersions();
    await loadSchema();
  },
);

watch(
  () => form.value.chart,
  async () => {
    if (!initialized.value) return;
    await loadVersions();
    await loadSchema();
  },
);

watch(
  () => form.value.version,
  async () => {
    if (!initialized.value) return;
    await loadSchema();
  },
);

onMounted(async () => {
  await loadRepos();
  await loadDetail();
  initialized.value = true;
});
</script>

<template>
  <div v-loading="loading" class="page">
    <div class="breadcrumb">
      <span>{{ clusterId }}</span>
      <span class="sep">/</span>
      <span>{{ namespace }}</span>
      <span class="sep">/</span>
      <span>{{ releaseName }}</span>
    </div>

    <el-card shadow="never">
      <el-form :model="form" label-width="150px">
        <el-form-item label="当前 Chart">
          <span>{{ detail?.chart ?? '-' }}</span>
        </el-form-item>
        <el-form-item label="当前修订号">
          <span>{{ detail?.revision ?? 0 }}</span>
        </el-form-item>

        <el-form-item label="Chart 仓库">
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

        <el-form-item label="Chart">
          <el-select
            v-model="form.chart"
            class="w-full"
            placeholder="请选择 Chart"
            filterable
          >
            <el-option
              v-for="c in charts"
              :key="c?.name"
              :label="c?.name"
              :value="c?.name"
            />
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

        <el-form-item label="选项">
          <el-checkbox v-model="form.wait">等待就绪</el-checkbox>
          <el-checkbox v-model="form.dryRun">Dry-Run 预览</el-checkbox>
          <span class="timeout">
            超时 (秒)
            <el-input-number v-model="form.timeout" :min="0" :step="30" />
          </span>
        </el-form-item>

        <el-form-item label="Values (YAML)">
          <el-input
            v-model="form.values"
            :rows="12"
            type="textarea"
            placeholder="在此编辑升级后的 values 配置"
          />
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

        <el-form-item>
          <el-button :loading="submitting" type="primary" @click="submit">
            升级
          </el-button>
          <el-button @click="router.back()">取消</el-button>
        </el-form-item>
      </el-form>
    </el-card>
  </div>
</template>

<style scoped>
.page {
  padding: 12px;
}

.breadcrumb {
  display: flex;
  gap: 6px;
  margin-bottom: 10px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.sep {
  margin: 0 4px;
}

.w-full {
  width: 100%;
}

.repo-url {
  float: right;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.timeout {
  margin-left: 16px;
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
