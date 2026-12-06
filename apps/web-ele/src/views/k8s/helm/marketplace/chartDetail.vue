<script setup lang="ts">
/**
 * Chart 详情（原版 dist `chartDetail-gYrJHZhP.js`）。
 *
 * ⚠️ 原版这是 **el-drawer 对话框组件**（props: visible / chart / clusterId），
 *    挂成菜单路由 `/helm/marketplace/view` 只是让路由存在 —— 单独访问时 visible
 *    恒为 false ⇒ 页面渲染为空（原版实测 main.innerText === ''）。复刻此前做成了
 *    独立表格页，属结构性偏差，这里按原版恢复。
 *
 * 结构（逐层照原版渲染函数）：
 *   el-drawer(title = chart?.name, size 75vw)
 *   ├─ footer > .drawer-actions（el-button[primary] 安装此 Chart + 取消）
 *   └─ body (v-loading)
 *      ├─ .chart-header（img.chart-icon + div > h2 名称 + small「v{ver} · App v{appVer}」）
 *      ├─ el-card.meta-card  表头 Chart.yaml  > .meta-fields > .meta-field × 6
 *      │      类型: / 版本: / 应用版本: / 主页: / 关键词: / Kube 版本:
 *      ├─ el-card.detail-card 维护者（.maintainer-list > .maintainer-item）  [可选]
 *      ├─ el-card.detail-card 源码（ul.source-list）                          [可选]
 *      ├─ el-card.detail-card 依赖（el-collapse / el-collapse-item）          [可选]
 *      ├─ el-card.detail-card 完整描述（p.full-description）                  [可选]
 *      ├─ .version-selector（.version-label 版本: + select.chart-version-select + .version-count）
 *      ├─ .section-title README + .readme-content.markdown-body（或 el-empty 暂无 README）
 *      ├─ .section-title 默认 Values + .values-preview > pre.values-yaml
 *
 * 取数：listVersions / getReadme / getValues / getChartInfo
 */
import { computed, ref, watch } from 'vue';
import { useRouter } from 'vue-router';

import {
  getChartInfo,
  getChartReadme,
  getChartValues,
  listChartVersions,
} from '#/api/core/helm';
import { createLogger } from '#/utils/logger';

defineOptions({ name: 'HelmMarketplaceView' });

const props = withDefaults(
  defineProps<{
    chart?: any;
    clusterId?: string;
    visible?: boolean;
  }>(),
  { chart: null, clusterId: '', visible: false },
);

const emit = defineEmits<{ 'update:visible': [boolean] }>();

const log = createLogger('view.helm.chart-detail');

const router = useRouter();

const loading = ref(false);
const versions = ref<any[]>([]);
const readme = ref('');
const values = ref('');
const currentVersion = ref('');
const info = ref<any>(null);

const drawerVisible = computed({
  get: () => props.visible,
  set: (v: boolean) => emit('update:visible', v),
});

const kubeVersion = computed(
  () =>
    versions.value.find((v) => v.version === currentVersion.value)
      ?.kubeVersion ?? null,
);

/** chart.name 可能是 `repository/name`，也可能把仓库放在 chart.repository。 */
function repoNames(): { chartName: string; repoName: string } {
  const full = String(props.chart?.name ?? '');
  const idx = full.indexOf('/');
  const repoName =
    props.chart?.repository || (idx === -1 ? '' : full.slice(0, idx));
  const chartName = idx === -1 ? full : full.slice(idx + 1);
  return { chartName, repoName };
}

function escapeHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function safeUrl(url: string): string {
  return /^(?:https?:|mailto:|ftp:|tel:)/i.test(url) ? url : '#';
}

/**
 * 极简 Markdown → HTML（只覆盖 README 常见语法）。
 *
 * ⚠️ 原版用 markdown-it + DOMPurify；本项目没有这两个依赖。这里**先转义 HTML**
 *    再生成标签，等价于「白名单渲染」：不可能注入用户 HTML，代价是表格/脚注等
 *    少数语法退化为纯文本。已知差异，记录在对比报告里。
 */
function renderMarkdown(md: string): string {
  if (!md) return '';
  const blocks: string[] = [];
  let src = escapeHtml(md).replaceAll('\r\n', '\n');

  // 围栏代码块先抽出来占位，避免内部被当作 markdown
  src = src.replaceAll(
    /```([a-zA-Z0-9]*)\n([\s\S]*?)```/g,
    (_m, _lang, code) => {
      blocks.push(`<pre><code>${code.replace(/\n$/, '')}</code></pre>`);
      return `\u0000BLOCK${blocks.length - 1}\u0000`;
    },
  );

  const inline = (t: string): string =>
    t
      .replaceAll(
        /!\[([^\]]*)\]\(([^)\s]+)\)/g,
        (_m, alt, url) => `<img alt="${alt}" src="${safeUrl(url)}" />`,
      )
      .replaceAll(
        /\[([^\]]+)\]\(([^)\s]+)\)/g,
        (_m, text, url) =>
          `<a href="${safeUrl(url)}" target="_blank" rel="noopener noreferrer">${text}</a>`,
      )
      .replaceAll(/`([^`]+)`/g, '<code>$1</code>')
      .replaceAll(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replaceAll(/\*([^*]+)\*/g, '<em>$1</em>');

  const lines = src.split('\n');
  const out: string[] = [];
  let listType: '' | 'ol' | 'ul' = '';
  const closeList = () => {
    if (listType) {
      out.push(`</${listType}>`);
      listType = '';
    }
  };

  for (const raw of lines) {
    const line = raw.trimEnd();
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    const ordered = /^\s*\d+\.\s+(.*)$/.exec(line);
    const bullet = /^\s*[-*+]\s+(.*)$/.exec(line);
    if (heading) {
      closeList();
      const level = (heading[1] ?? '1').length;
      out.push(`<h${level}>${inline(heading[2] ?? '')}</h${level}>`);
    } else if (ordered) {
      if (listType !== 'ol') {
        closeList();
        out.push('<ol>');
        listType = 'ol';
      }
      out.push(`<li>${inline(ordered[1] ?? '')}</li>`);
    } else if (bullet) {
      if (listType !== 'ul') {
        closeList();
        out.push('<ul>');
        listType = 'ul';
      }
      out.push(`<li>${inline(bullet[1] ?? '')}</li>`);
    } else if (/^\s*(---|\*\*\*)\s*$/.test(line)) {
      closeList();
      out.push('<hr />');
    } else if (/^\s*>\s?(.*)$/.test(line)) {
      closeList();
      out.push(
        `<blockquote>${inline(line.replace(/^\s*>\s?/, ''))}</blockquote>`,
      );
    } else if (line.trim() === '') {
      closeList();
    } else {
      closeList();
      out.push(`<p>${inline(line)}</p>`);
    }
  }
  closeList();

  const html = out.join('\n');
  return html.replaceAll(
    // eslint-disable-next-line no-control-regex -- 哨兵用 \u0000 是刻意选的控制字符（与下方写入点同一约定）
    /\u0000BLOCK(\d+)\u0000/g,
    (_m, i) => blocks[Number(i)] ?? '',
  );
}

const readmeHtml = computed(() => renderMarkdown(readme.value));

async function loadDetail(version?: string) {
  if (!props.chart) return;
  const { chartName, repoName } = repoNames();
  loading.value = true;
  try {
    const [v, r, val, i] = await Promise.all([
      listChartVersions(repoName, chartName),
      getChartReadme(repoName, chartName, version || undefined),
      getChartValues(repoName, chartName, version || undefined),
      getChartInfo(repoName, chartName, version || undefined),
    ]);
    versions.value = Array.isArray(v) ? v : [];
    readme.value = r || '';
    values.value = val || '';
    info.value = i ?? null;
    if (versions.value.length > 0 && !version) {
      currentVersion.value = versions.value[0].version;
    }
  } catch (error: any) {
    log.error('加载 Chart 详情失败', error);
  } finally {
    loading.value = false;
  }
}

async function onVersionChange(e: Event) {
  const version = (e.target as HTMLSelectElement).value;
  if (!props.chart || !version) return;
  const { chartName, repoName } = repoNames();
  try {
    const [r, val, i] = await Promise.all([
      getChartReadme(repoName, chartName, version),
      getChartValues(repoName, chartName, version),
      getChartInfo(repoName, chartName, version),
    ]);
    readme.value = r || '';
    values.value = val || '';
    info.value = i ?? null;
  } catch (error: any) {
    log.error('加载 Chart 版本详情失败', error);
  }
}

/** 安装：带 chart / version / clusterId，values 大于 100KB 时走 sessionStorage。 */
function onInstall() {
  if (!props.chart) return;
  const query: Record<string, any> = {
    chart: props.chart.name,
    version: currentVersion.value || props.chart.version,
  };
  if (props.clusterId) query.clusterId = props.clusterId;
  if (values.value) {
    if (values.value.length > 100_000) {
      sessionStorage.setItem('helm-prefill-values', values.value);
    } else {
      query.values = btoa(unescape(encodeURIComponent(values.value)));
    }
  }
  router.push({ path: '/helm/releases/install', query });
  emit('update:visible', false);
}

watch(
  () => props.visible,
  (v) => {
    if (v) {
      currentVersion.value = '';
      readme.value = '';
      values.value = '';
      info.value = null;
      versions.value = [];
      loadDetail();
    }
  },
  { immediate: true },
);
</script>

<template>
  <el-drawer v-model="drawerVisible" :title="chart?.name || ''" size="75vw">
    <div v-loading="loading" class="drawer-content">
      <div class="chart-header">
        <img v-if="info?.icon" :src="info.icon" alt="" class="chart-icon" />
        <div>
          <h2>{{ info?.name || chart?.name }}</h2>
          <small v-if="info">
            v{{ info.version }} · App v{{ info.appVersion }}
          </small>
        </div>
      </div>

      <el-card class="meta-card" shadow="never">
        <template #header>
          <span>Chart.yaml</span>
        </template>
        <div class="meta-fields">
          <div class="meta-field">
            <span class="meta-label">类型:</span>
            <span class="meta-value">{{ info?.type || '-' }}</span>
          </div>
          <div class="meta-field">
            <span class="meta-label">版本:</span>
            <span class="meta-value">{{
              info?.version || chart?.version || '-'
            }}</span>
          </div>
          <div class="meta-field">
            <span class="meta-label">应用版本:</span>
            <span class="meta-value">{{
              info?.appVersion || chart?.appVersion || '-'
            }}</span>
          </div>
          <div class="meta-field">
            <span class="meta-label">主页:</span>
            <span class="meta-value">
              <a
                v-if="info?.home || chart?.home"
                :href="info?.home || chart?.home"
                target="_blank"
              >
                {{ info?.home || chart?.home }}
              </a>
              <span v-else>-</span>
            </span>
          </div>
          <div class="meta-field">
            <span class="meta-label">关键词:</span>
            <span class="meta-value">
              {{
                info?.keywords?.join(', ') || chart?.keywords?.join(', ') || '-'
              }}
            </span>
          </div>
          <div class="meta-field">
            <span class="meta-label">Kube 版本:</span>
            <span class="meta-value">{{ kubeVersion || '-' }}</span>
          </div>
        </div>
      </el-card>

      <el-card
        v-if="info?.maintainers?.length"
        class="detail-card"
        shadow="never"
      >
        <template #header>
          <span>维护者</span>
        </template>
        <div class="maintainer-list">
          <div
            v-for="m in info.maintainers"
            :key="m.name"
            class="maintainer-item"
          >
            <span class="maintainer-name">{{ m.name }}</span>
            <a
              v-if="m.email"
              :href="`mailto:${m.email}`"
              class="maintainer-email"
            >
              {{ m.email }}
            </a>
            <a
              v-if="m.url"
              :href="m.url"
              class="maintainer-url"
              target="_blank"
            >
              {{ m.url }}
            </a>
          </div>
        </div>
      </el-card>

      <el-card v-if="info?.sources?.length" class="detail-card" shadow="never">
        <template #header>
          <span>源码</span>
        </template>
        <ul class="source-list">
          <li v-for="s in info.sources" :key="s">
            <a :href="s" rel="noopener noreferrer" target="_blank">{{ s }}</a>
          </li>
        </ul>
      </el-card>

      <el-card
        v-if="info?.dependencies?.length"
        class="detail-card"
        shadow="never"
      >
        <template #header>
          <span>依赖</span>
        </template>
        <el-collapse>
          <el-collapse-item
            v-for="d in info.dependencies"
            :key="d.name"
            :title="d.name"
          >
            <p>Version: {{ d.version }}</p>
            <p v-if="d.repository">Repository: {{ d.repository }}</p>
            <p v-if="d.condition">Condition: {{ d.condition }}</p>
            <p v-if="d.enabled !== undefined">Enabled: {{ d.enabled }}</p>
          </el-collapse-item>
        </el-collapse>
      </el-card>

      <el-card v-if="info?.description" class="detail-card" shadow="never">
        <template #header>
          <span>完整描述</span>
        </template>
        <p class="full-description">{{ info.description }}</p>
      </el-card>

      <div class="version-selector">
        <span class="version-label">版本:</span>
        <select
          v-model="currentVersion"
          class="chart-version-select"
          data-testid="chart-version-select"
          @change="onVersionChange"
        >
          <option v-for="v in versions" :key="v.version" :value="v.version">
            {{ v.version }}
          </option>
        </select>
        <span v-if="versions.length > 1" class="version-count">
          (其他 {{ versions.length - 1 }} 个版本)
        </span>
      </div>

      <div class="section-title">README</div>
      <!-- eslint-disable-next-line vue/no-v-html -- 内容由 renderMarkdown 白名单生成（先转义再生成标签） -->
      <div
        v-if="readme"
        class="readme-content markdown-body"
        data-testid="readme-content"
        v-html="readmeHtml"
      ></div>
      <el-empty v-else description="暂无 README" />

      <div class="section-title">默认 Values</div>
      <div class="values-preview">
        <pre class="values-yaml">{{ values || '暂无默认 Values' }}</pre>
      </div>
    </div>

    <template #footer>
      <div class="drawer-actions">
        <el-button
          data-testid="install-chart-btn"
          type="primary"
          @click="onInstall"
        >
          安装此 Chart
        </el-button>
        <el-button @click="emit('update:visible', false)">取消</el-button>
      </div>
    </template>
  </el-drawer>
</template>

<style scoped>
.drawer-loading {
  padding: 16px;
}

.drawer-content {
  min-height: 200px;
}

.chart-header {
  display: flex;
  gap: 16px;
  align-items: center;
  margin-bottom: 20px;
}

.chart-icon {
  flex-shrink: 0;
  width: 64px;
  height: 64px;
  object-fit: contain;
}

.chart-header h2 {
  margin: 0 0 4px;
  font-size: var(--kb-font-size-2xl);
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.chart-header small {
  font-size: var(--kb-font-size-sm);
  color: var(--el-text-color-secondary);
}

.meta-card {
  margin-bottom: 16px;
}

.meta-fields {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.meta-field {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  font-size: var(--kb-font-size-sm);
}

.meta-label {
  flex-shrink: 0;
  min-width: 100px;
  color: var(--el-text-color-secondary);
}

.meta-value {
  color: var(--el-text-color-primary);
  word-break: break-all;
}

.detail-card {
  margin-bottom: 16px;
}

.maintainer-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.maintainer-item {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  font-size: var(--kb-font-size-sm);
}

.maintainer-name {
  font-weight: 500;
  color: var(--el-text-color-primary);
}

.maintainer-email,
.maintainer-url {
  color: var(--kb-color-primary-text);
  text-decoration: none;
}

.maintainer-email:hover,
.maintainer-url:hover {
  text-decoration: underline;
}

.source-list {
  padding-left: 16px;
  margin: 0;
  font-size: var(--kb-font-size-sm);
}

.source-list li {
  margin-bottom: 4px;
}

.source-list a {
  color: var(--kb-color-primary-text);
  word-break: break-all;
  text-decoration: none;
}

.source-list a:hover {
  text-decoration: underline;
}

.full-description {
  margin: 0;
  font-size: var(--kb-font-size-sm);
  line-height: 1.7;
  color: var(--el-text-color-primary);
  white-space: pre-line;
}

.version-selector {
  display: flex;
  gap: 8px;
  align-items: center;
  margin-bottom: 16px;
}

.version-label {
  font-size: var(--kb-font-size-base);
  font-weight: 500;
  color: var(--el-text-color-primary);
}

.version-count {
  font-size: var(--kb-font-size-xs);
  color: var(--el-text-color-secondary);
}

.chart-version-select {
  width: 200px;
  height: 32px;
  padding: 4px 8px;
  font-size: var(--kb-font-size-base);
  color: var(--el-text-color-primary);
  cursor: pointer;
  outline: none;
  background: var(--el-fill-color-blank);
  border: 1px solid var(--el-border-color);
  border-radius: var(--kb-radius-sm);
}

.chart-version-select:focus {
  border-color: var(--el-color-primary);
}

.section-title {
  padding-bottom: 4px;
  margin-bottom: 8px;
  font-size: var(--kb-font-size-md);
  font-weight: 600;
  color: var(--el-text-color-primary);
  border-bottom: 1px solid var(--el-border-color-light);
}

.readme-content {
  min-height: 100px;
  padding: 12px;
  margin-bottom: 16px;
  overflow-x: auto;
  background: var(--el-fill-color-light);
  border-radius: var(--kb-radius-sm);
}

.readme-content :deep(img) {
  max-width: 100%;
}

.values-preview {
  margin-bottom: 16px;
}

.values-yaml {
  max-height: 300px;
  padding: 12px;
  margin: 0;
  overflow-y: auto;
  font-family: 'Courier New', monospace;
  font-size: var(--kb-font-size-xs);
  word-break: break-all;
  white-space: pre-wrap;
  background: var(--el-fill-color-light);
  border-radius: var(--kb-radius-sm);
}

.drawer-actions {
  display: flex;
  gap: 8px;
  justify-content: flex-end;
  padding-top: 16px;
}
</style>
