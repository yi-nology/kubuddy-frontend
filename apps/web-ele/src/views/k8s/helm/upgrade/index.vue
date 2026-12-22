<script setup lang="ts">
/**
 * 升级 Helm Release（路由 /helm/releases/:clusterId/:namespace/:name/upgrade）。
 *
 * 版式对齐原版 v4.3.7.1（结构证据：/tmp/segs_helm.json 131 段 + /tmp/helm_upload_form.html）：
 *   标题行「升级 Release: <名字>」+ 按钮组（升级 / 取消）+ 圆形返回
 *   el-card → el-form（label-right，label 宽 140px）
 *     · Chart 来源（radio-button：来自仓库 / 上传 .tgz 包）
 *     · Chart 版本（仅「来自仓库」；必填，宽 300px，placeholder 例如: 16.0.0）
 *     · 上传 .tgz 包（仅「上传」分支；拖拽区两行说明文案）
 *     · 选项（等待就绪 / Dry-Run 预览）
 *     · 超时 (秒)（30–3600，步长 30，默认 300）
 *     · Values (YAML)：工具条（跟随界面主题 / 编辑器主题 / 复制）+ 高亮编辑器
 *
 * ★ 原版升级页**没有**仓库/Chart 选择器：Chart 引用由当前 release 的 chart 名反查
 *   仓库得到（本页静默完成，不产生界面文案）。选择器是本仓旧实现多出来的东西，已删。
 *
 * 取数：
 *   · 详情    GET  /api/helm.kubuddy.cn/v4/{clusterId}/namespaces/{ns}/releases/{name}
 *   · 当前值  GET  .../releases/{name}/revisions/{revision}/values
 *   · 仓库定位 GET  /api/helm.kubuddy.cn/v4/charts?keyword=<chartName>
 *   · 上传包  POST .../releases/chart-upload（multipart，part 名 file）
 *   · 升级    PUT  /api/helm.kubuddy.cn/v4/{clusterId}/namespaces/{ns}/releases/{name}
 */
import type { UploadFile } from 'element-plus';

import type { HelmReleaseActionPayload } from '#/api/core/helm';

import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { ElMessage } from '#/adapter/element-plus';
import {
  getRelease,
  getReleaseValues,
  listCharts,
  upgradeRelease,
  uploadChart,
} from '#/api/core/helm';
import { copyText } from '#/utils/clipboard';
import {
  EDITOR_THEMES,
  editorPalette,
  tokenizeYaml,
} from '#/utils/yaml-highlight';

import { releaseSessionRoute } from '../releaseSession';

defineOptions({ name: 'HelmReleaseUpgrade' });

const route = useRoute();
const router = useRouter();

const clusterId = String(route.params.clusterId ?? '');
const namespace = String(route.params.namespace ?? '');
const releaseName = String(route.params.name ?? '');

/** 原版 Values 文本里的段落头（显示用，提交前剥离，见 stripValuesHeader）。 */
const VALUES_HEADER = 'USER-SUPPLIED VALUES:';

const loading = ref(false);
const submitting = ref(false);
const uploading = ref(false);
const detail = ref<any>({});

/** Chart 来源：来自仓库 / 上传 .tgz 包。 */
const source = ref<'repo' | 'upload'>('repo');
/** Chart 版本（原版是手填输入框，不预填）。 */
const version = ref('');
/** 等待就绪（原版默认勾选）。 */
const wait = ref(true);
/** Dry-Run 预览。 */
const dryRun = ref(false);
/** 超时秒数（原版 min=30 max=3600 step=30 value=300）。 */
const timeout = ref(300);
/** Values YAML 原文（提交以它为准）。 */
const valuesText = ref('');

/** 编辑器：跟随界面主题 / 指定主题。 */
const followTheme = ref(true);
const editorTheme = ref('base16-light');

/** Chart 引用（repo/chart），原版界面上不展示，升级时静默带上。 */
const chartRef = ref('');
/** 上传得到的 chart 包标识。 */
const uploadId = ref('');

/** 编辑器滚动偏移（高亮层与输入层同步）。 */
const scrollTop = ref(0);
const scrollLeft = ref(0);

/** 当前生效主题（跟随界面主题时固定 base16-light）。 */
const activeTheme = computed(() =>
  followTheme.value ? 'base16-light' : editorTheme.value,
);

/** 编辑器配色变量。 */
const editorStyle = computed(() => {
  const p = editorPalette(activeTheme.value);
  return {
    '--cm-atom': p.atom,
    '--cm-bg': p.bg,
    '--cm-comment': p.comment,
    '--cm-cursor': p.cursor,
    '--cm-fg': p.fg,
    '--cm-gutter-bg': p.gutterBg,
    '--cm-gutter-fg': p.gutterFg,
    '--cm-keyword': p.keyword,
    '--cm-meta': p.meta,
    '--cm-number': p.number,
    '--cm-string': p.string,
  } as Record<string, string>;
});

/** 高亮分词结果（每行一组 token）。 */
const valueLines = computed(() => tokenizeYaml(valuesText.value));

/** 行号条（空内容也算 1 行，与原版一致）。 */
const lineCount = computed(() =>
  Math.max(1, valuesText.value.split('\n').length),
);

/** 高亮层位移（与 textarea 滚动同步）。 */
const highlightStyle = computed(() => ({
  transform: `translate(${-scrollLeft.value}px, ${-scrollTop.value}px)`,
}));

/** 行号条位移（只跟纵向滚动）。 */
const gutterStyle = computed(() => ({
  transform: `translateY(${-scrollTop.value}px)`,
}));

/** 依 chart 名反查所属仓库，拼出 helm 的 chart 引用。 */
async function resolveChartRef(chartName: string) {
  if (!chartName) return;
  chartRef.value = chartName;
  try {
    const list = await listCharts({ keyword: chartName });
    const hit = (Array.isArray(list) ? list : []).find(
      (c: any) => c?.name === chartName,
    );
    if (hit?.repository) chartRef.value = `${hit.repository}/${chartName}`;
  } catch {
    /* 反查失败时退化成裸 chart 名，由后端 helm 解析 */
  }
}

async function loadDetail() {
  loading.value = true;
  try {
    const data: any = await getRelease(clusterId, namespace, releaseName);
    detail.value = data ?? {};
    const revision = Number(data?.revision ?? 0);
    await resolveChartRef(String(data?.chartName ?? ''));
    if (revision > 0) {
      try {
        valuesText.value =
          (await getReleaseValues(
            clusterId,
            namespace,
            releaseName,
            revision,
          )) ?? '';
      } catch {
        valuesText.value = '';
      }
    }
  } catch (error: any) {
    ElMessage.error(error?.message ?? '加载 Release 详情失败');
  } finally {
    loading.value = false;
  }
}

/**
 * 去掉原版 values 文本开头的 `USER-SUPPLIED VALUES:` 段落头。
 *
 * 这一行在原版后端返回的文本里（实测 `GET .../revisions/7/values` 的 data 首行），
 * 是 helm 展示 user-supplied / computed 两段时的分隔标签，作为 YAML 会被当成一个
 * 顶层键写进 release values ⇒ 提交前剥掉。复刻后端目前不返回该头，此函数幂等。
 */
function stripValuesHeader(text: string) {
  const lines = text.split('\n');
  if (lines[0]?.trim() === VALUES_HEADER) lines.shift();
  return lines.join('\n');
}

/** 上传 Chart 包（走「上传 .tgz 包」来源时）。 */
async function onFilePicked(file: UploadFile) {
  const raw = file?.raw;
  if (!raw) return;
  uploading.value = true;
  uploadId.value = '';
  try {
    const res = await uploadChart(clusterId, namespace, raw);
    uploadId.value = res?.chartUploadId ?? '';
    ElMessage.success(
      `已上传 Chart 包：${res?.chartName ?? ''} ${res?.chartVersion ?? ''}`.trim(),
    );
  } catch (error: any) {
    ElMessage.error(error?.message ?? '上传 Chart 包失败');
  } finally {
    uploading.value = false;
  }
}

function copyValues() {
  // 原版同款：安全上下文用 clipboard，内网 http 回落 execCommand；
  // 成功「复制成功」、失败只 console.error（copyText 内已按此实现）。
  return copyText(valuesText.value);
}

function onScroll(event: Event) {
  const el = event.target as HTMLTextAreaElement;
  scrollTop.value = el.scrollTop;
  scrollLeft.value = el.scrollLeft;
}

async function submit() {
  if (source.value === 'repo') {
    if (!version.value.trim()) {
      ElMessage.warning('请填写 Chart 版本');
      return;
    }
  } else if (!uploadId.value) {
    ElMessage.warning('请先上传 Chart 包');
    return;
  }

  const payload: HelmReleaseActionPayload = {
    chart: '',
    // 原版请求体固定带 createNamespace:false（升级不建命名空间），这里对齐契约
    createNamespace: false,
    dryRun: dryRun.value,
    namespace,
    timeout: timeout.value,
    values: stripValuesHeader(valuesText.value),
    wait: wait.value,
  };
  if (source.value === 'repo') {
    payload.chart = chartRef.value;
    payload.version = version.value.trim();
  } else {
    // 上传分支：后端只认 chartUploadId，chart 必须为空（两者同时给会 400）
    payload.chartUploadId = uploadId.value;
  }

  submitting.value = true;
  try {
    const res = await upgradeRelease(
      clusterId,
      namespace,
      releaseName,
      payload,
    );
    if (payload.dryRun) {
      ElMessage.success('升级校验通过，未执行变更');
      return;
    }
    ElMessage.info('升级已提交');
    await router.push(
      releaseSessionRoute(clusterId, namespace, releaseName, 'upgrade', res),
    );
  } catch (error: any) {
    ElMessage.error(error?.message ?? '升级失败');
  } finally {
    submitting.value = false;
  }
}

onMounted(loadDetail);
</script>

<template>
  <div v-loading="loading" class="kb-page">
    <div class="kb-page__title-row">
      <span>升级 Release: {{ releaseName }}</span>
      <div class="kb-page__buttons">
        <el-button-group class="kb-page__buttons">
          <el-button
            :loading="submitting"
            data-testid="upgrade-submit-btn"
            type="primary"
            @click="submit"
          >
            升级
          </el-button>
          <el-button @click="router.back()">取消</el-button>
        </el-button-group>
        <el-button circle data-testid="kb-page-back" @click="router.back()">
          <svg
            aria-hidden="true"
            viewBox="0 0 1024 1024"
            width="16"
            height="16"
          >
            <path
              d="M224 480h640a32 32 0 1 1 0 64H224a32 32 0 0 1 0-64"
              fill="currentColor"
            />
            <path
              d="m237.248 512 265.408 265.344a32 32 0 0 1-45.312 45.312l-288-288a32 32 0 0 1 0-45.312l288-288a32 32 0 1 1 45.312 45.312z"
              fill="currentColor"
            />
          </svg>
        </el-button>
      </div>
    </div>

    <div class="kb-page__content">
      <el-card class="kb-page__card" shadow="never">
        <el-form
          class="kb-form"
          label-position="right"
          label-width="140px"
          :model="{}"
        >
          <el-form-item label="Chart 来源">
            <el-radio-group v-model="source" data-testid="chart-source-radio">
              <el-radio-button value="repo">来自仓库</el-radio-button>
              <el-radio-button value="upload">上传 .tgz 包</el-radio-button>
            </el-radio-group>
          </el-form-item>

          <el-form-item v-if="source === 'repo'" label="Chart 版本" required>
            <el-input
              v-model="version"
              data-testid="chart-version-input"
              placeholder="例如: 16.0.0"
              style="width: 300px"
            />
          </el-form-item>

          <el-form-item v-else class="kb-form-item--stretch">
            <el-upload
              accept=".tgz,.tar.gz"
              class="chart-upload"
              drag
              :auto-upload="false"
              :on-change="onFilePicked"
            >
              <div class="upload-hint">
                点击或拖拽 .tgz / .tar.gz 文件到此处（最大 50MB）
              </div>
              <div class="upload-note">
                上传的 Chart 包存储在服务器临时目录，升级完成后会自动清理
              </div>
            </el-upload>
          </el-form-item>

          <el-form-item role="group">
            <template #label>
              <div>选项</div>
            </template>
            <el-checkbox v-model="wait">等待就绪</el-checkbox>
            <el-checkbox
              v-model="dryRun"
              data-testid="dryrun-checkbox"
              style="margin-left: 16px"
            >
              Dry-Run 预览
            </el-checkbox>
          </el-form-item>

          <el-form-item label="超时 (秒)">
            <el-input-number
              v-model="timeout"
              :max="3600"
              :min="30"
              :step="30"
            />
          </el-form-item>

          <el-form-item
            class="kb-form-item--stretch"
            role="group"
            style="overflow: hidden"
          >
            <template #label>
              <div>Values (YAML)</div>
            </template>
            <div
              class="helm-values-editor"
              data-testid="values-editor"
              :style="editorStyle"
            >
              <div class="values-toolbar">
                <div></div>
                <div class="values-toolbar__right">
                  <div class="theme-selector">
                    <span class="theme-selector__label">跟随界面主题</span>
                    <el-switch v-model="followTheme" size="small" />
                    <span
                      class="theme-selector__label theme-selector__label--theme"
                    >
                      编辑器主题
                    </span>
                    <el-select
                      v-model="editorTheme"
                      class="theme-selector__select"
                      :disabled="followTheme"
                      size="small"
                    >
                      <el-option
                        v-for="theme in EDITOR_THEMES"
                        :key="theme.value"
                        :label="theme.label"
                        :value="theme.value"
                      />
                    </el-select>
                  </div>
                  <el-button size="small" @click="copyValues">复制</el-button>
                </div>
              </div>

              <div class="kb-code-editor">
                <div class="cm-gutter">
                  <div class="cm-gutter__inner" :style="gutterStyle">
                    <div v-for="n in lineCount" :key="n" class="cm-linenumber">
                      {{ n }}
                    </div>
                  </div>
                </div>
                <div class="cm-scroll">
                  <div class="cm-highlight" :style="highlightStyle">
                    <div
                      v-for="(line, index) in valueLines"
                      :key="index"
                      class="cm-line"
                    >
                      <span
                        v-for="(token, ti) in line"
                        :key="ti"
                        :class="token.cls"
                        >{{ token.text }}</span
                      >
                    </div>
                  </div>
                  <textarea
                    v-model="valuesText"
                    class="cm-input"
                    spellcheck="false"
                    @scroll="onScroll"
                  ></textarea>
                </div>
              </div>
            </div>
          </el-form-item>
        </el-form>
      </el-card>
    </div>
  </div>
</template>

<style scoped>
.kb-page {
  display: flex;
  flex-direction: column;
  gap: 12px;
  height: 100%;
  padding: 12px;
}

.kb-page__title-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  font-size: 16px;
  font-weight: 500;
  color: var(--el-text-color-primary);
}

.kb-page__buttons {
  display: flex;
  gap: 8px;
  align-items: center;
}

.kb-page__content {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
}

.kb-page__card {
  height: 100%;
}

.kb-page__card :deep(.el-card__body) {
  height: 100%;
  padding: 20px;
}

.kb-form {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.kb-form-item--stretch {
  height: stretch;
  margin-bottom: 18px;
}

.kb-form-item--stretch :deep(.el-form-item__content) {
  display: flex;
  flex: 1;
  min-height: 0;
}

.chart-upload {
  width: 100%;
}

.upload-hint {
  font-size: 14px;
  color: var(--el-text-color-regular);
}

.upload-note {
  margin-top: 6px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.helm-values-editor {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 240px;
  overflow: hidden;
}

.values-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 38px;
  padding: 0 10px 0 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  background-color: var(--el-fill-color);
}

.values-toolbar__right {
  display: flex;
  gap: 12px;
  align-items: center;
}

.theme-selector {
  display: flex;
  gap: 12px;
  align-items: center;
}

.theme-selector__label {
  white-space: nowrap;
}

.theme-selector__select {
  width: 190px;
}

.kb-code-editor {
  --cm-mono:
    ui-monospace, sfmono-regular, 'SF Mono', 'JetBrains Mono', menlo, consolas,
    monospace;

  display: flex;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  font-family: var(--cm-mono);
  font-size: 13px;
  line-height: 19.5px;
  color: var(--cm-fg);
  background: var(--cm-bg);
}

.cm-gutter {
  flex: none;
  overflow: hidden;
  user-select: none;
  background: var(--cm-gutter-bg);
}

.cm-gutter__inner {
  padding-top: 4px;
}

.cm-linenumber {
  height: 19.5px;
  padding: 0 5px 0 3px;
  font-size: 13px;
  line-height: 19.5px;
  color: var(--cm-gutter-fg);
  text-align: right;
}

.cm-scroll {
  position: relative;
  flex: 1;
  min-width: 0;
  overflow: hidden;
}

.cm-highlight {
  position: absolute;
  top: 0;
  left: 0;
  padding: 4px 0;
  white-space: pre;
  pointer-events: none;
}

.cm-line {
  height: 19.5px;
  padding: 0 4px;
  white-space: pre;
}

.cm-input {
  position: absolute;
  inset: 0;
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  padding: 4px;
  overflow: auto;
  font-family: inherit;
  font-size: inherit;
  line-height: inherit;
  color: transparent;
  white-space: pre;
  caret-color: var(--cm-cursor);
  resize: none;
  outline: none;
  background: transparent;
  border: 0;
}

.cm-atom {
  color: var(--cm-atom);
}

.cm-meta {
  color: var(--cm-meta);
}

.cm-keyword {
  color: var(--cm-keyword);
}

.cm-number {
  color: var(--cm-number);
}

.cm-string {
  color: var(--cm-string);
}

.cm-comment {
  font-style: italic;
  color: var(--cm-comment);
}
</style>
