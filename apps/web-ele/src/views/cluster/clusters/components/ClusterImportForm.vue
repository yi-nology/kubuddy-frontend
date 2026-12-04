<script setup lang="ts">
/**
 * 集群导入表单（kubeconfig / Secret Token 两种导入方式），
 * 结构与文案对齐原版 v4.3.7.1 的「导入 Kubernetes 集群」/「编辑 Kubernetes 集群基本信息」。
 *
 * 字段口径（上游 KuboardClusterSpec）：
 *   description / importType / importSecretInfo / apiServerUrl /
 *   apiServerSkipVerifyHostname / proxyUrl / timeZone / serviceNodePortRange
 * kubeconfig 导入时 importSecretInfo 是 JSON 字符串（CA / client cert / client key 的 base64），
 * token 导入时 importSecretInfo 就是 token 原文。
 */
import type { Cluster } from '#/api/core/cluster';

import { computed, ref, watch } from 'vue';

import { parse as parseYaml } from 'yaml';

import { ElMessage } from '#/adapter/element-plus';

const props = withDefaults(
  defineProps<{
    initial?: Cluster | null;
    submitText?: string;
    submitting?: boolean;
  }>(),
  { initial: null, submitText: '导入集群', submitting: false },
);

const emit = defineEmits<{
  cancel: [];
  submit: [payload: any];
}>();

/** 集群名称（metadata.name）。 */
const name = ref('');
const description = ref('');
const timeZone = ref('Asia/Shanghai');
const serviceNodePortRange = ref('');
const importType = ref<'kubeconfig' | 'token'>('kubeconfig');
const proxyUrl = ref('');
const skipVerify = ref(true);
/** kubeconfig 导入方式下的字段。 */
const kubeConfig = ref('');
const kubeContexts = ref<string[]>([]);
const contextName = ref('');
const apiServerUrl = ref('');
/** token 导入方式下的字段。 */
const token = ref('');
/** 编辑器主题（原版 CodeMirror 主题，跟随界面主题时置灰）。 */
const followTheme = ref(true);
const editorTheme = ref('base16-light');

/** 原版的时区下拉（UTC 偏移 + 城市 → IANA 时区）。 */
const TIME_ZONES: { label: string; value: string }[] = [
  { label: 'UTC+08:00 上海', value: 'Asia/Shanghai' },
  { label: 'UTC+08:00 香港', value: 'Asia/Hong_Kong' },
  { label: 'UTC+08:00 台北', value: 'Asia/Taipei' },
  { label: 'UTC+08:00 新加坡', value: 'Asia/Singapore' },
  { label: 'UTC+09:00 东京', value: 'Asia/Tokyo' },
  { label: 'UTC+09:00 首尔', value: 'Asia/Seoul' },
  { label: 'UTC+07:00 曼谷', value: 'Asia/Bangkok' },
  { label: 'UTC+07:00 雅加达', value: 'Asia/Jakarta' },
  { label: 'UTC+06:00 达卡', value: 'Asia/Dhaka' },
  { label: 'UTC+05:30 新德里', value: 'Asia/Kolkata' },
  { label: 'UTC+05:00 卡拉奇', value: 'Asia/Karachi' },
  { label: 'UTC+04:00 迪拜', value: 'Asia/Dubai' },
  { label: 'UTC+03:30 德黑兰', value: 'Asia/Tehran' },
  { label: 'UTC+00:00 伦敦', value: 'Europe/London' },
  { label: 'UTC+00:00 都柏林', value: 'Europe/Dublin' },
  { label: 'UTC+01:00 巴黎', value: 'Europe/Paris' },
  { label: 'UTC+01:00 柏林', value: 'Europe/Berlin' },
  { label: 'UTC+01:00 罗马', value: 'Europe/Rome' },
  { label: 'UTC+02:00 赫尔辛基', value: 'Europe/Helsinki' },
  { label: 'UTC+02:00 雅典', value: 'Europe/Athens' },
  { label: 'UTC+03:00 莫斯科', value: 'Europe/Moscow' },
  { label: 'UTC-05:00 纽约', value: 'America/New_York' },
  { label: 'UTC-05:00 多伦多', value: 'America/Toronto' },
  { label: 'UTC-06:00 芝加哥', value: 'America/Chicago' },
  { label: 'UTC-07:00 丹佛', value: 'America/Denver' },
  { label: 'UTC-08:00 洛杉矶', value: 'America/Los_Angeles' },
  { label: 'UTC-09:00 安克雷奇', value: 'America/Anchorage' },
  { label: 'UTC-04:00 加拉加斯', value: 'America/Caracas' },
  {
    label: 'UTC-03:00 布宜诺斯艾利斯',
    value: 'America/Argentina/Buenos_Aires',
  },
  { label: 'UTC-03:00 圣保罗', value: 'America/Sao_Paulo' },
  { label: 'UTC+10:00 悉尼', value: 'Australia/Sydney' },
  { label: 'UTC+10:00 布里斯班', value: 'Australia/Brisbane' },
  { label: 'UTC+12:00 奥克兰', value: 'Pacific/Auckland' },
  { label: 'UTC+12:00 斐济', value: 'Pacific/Fiji' },
  { label: 'UTC-10:00 夏威夷', value: 'Pacific/Honolulu' },
  { label: 'UTC-11:00 中途岛', value: 'Pacific/Midway' },
  { label: 'UTC-01:00 亚速尔群岛', value: 'Atlantic/Azores' },
  { label: 'UTC-02:00 南乔治亚', value: 'Atlantic/South_Georgia' },
  { label: 'UTC+11:00 努美阿', value: 'Pacific/Noumea' },
];

/** 原版编辑器主题下拉。 */
const THEMES = [
  { label: '（深色）material-palenight', value: 'material-palenight' },
  { label: '（深色）nord', value: 'nord' },
  { label: '（深色）yonce', value: 'yonce' },
  { label: '（浅色）neo', value: 'neo' },
  { label: '（浅色）base16-light', value: 'base16-light' },
  { label: '（浅色）paraiso-light', value: 'paraiso-light' },
];

const DARK_THEMES = new Set(['material-palenight', 'nord', 'yonce']);

/** 编辑器实际配色（跟随界面主题时用浅色）。 */
const editorDark = computed(
  () => !followTheme.value && DARK_THEMES.has(editorTheme.value),
);

/** 取 Token 的命令（与原版逐字一致）。 */
const TOKEN_SCRIPT = [
  'cat << EOF > kuboard-create-token.yaml',
  '---',
  'apiVersion: v1',
  'kind: Namespace',
  'metadata:',
  '  name: kuboard',
  '',
  '---',
  'apiVersion: v1',
  'kind: ServiceAccount',
  'metadata:',
  '  name: kuboard-admin',
  '  namespace: kuboard',
  '',
  '---',
  'apiVersion: rbac.authorization.k8s.io/v1',
  'kind: ClusterRoleBinding',
  'metadata:',
  '  name: kuboard-admin-crb',
  'roleRef:',
  '  apiGroup: rbac.authorization.k8s.io',
  '  kind: ClusterRole',
  '  name: cluster-admin',
  'subjects:',
  '- kind: ServiceAccount',
  '  name: kuboard-admin',
  '  namespace: kuboard',
  '',
  '---',
  'apiVersion: v1',
  'kind: Secret',
  'type: kubernetes.io/service-account-token',
  'metadata:',
  '  annotations:',
  '    kubernetes.io/service-account.name: kuboard-admin',
  '  name: kuboard-admin-token',
  '  namespace: kuboard',
  'EOF',
  '',
  'kubectl apply -f kuboard-create-token.yaml',
  String.raw`echo -e "\033[1;34m将下面这一行红色输出结果填入到 Kuboard 界面的 Token 字段：\033[0m"`,
  String.raw`echo -e "\033[31m$(kubectl -n kuboard get secret $(kubectl -n kuboard get secret kuboard-admin-token | grep kuboard-admin-token | awk '{print $1}') -o go-template='{{.data.token}}' | base64 -d)\033[0m"`,
].join('\n');

/** 解析后的 kubeconfig（取 importSecretInfo 用）。 */
let parsedDoc: any = null;

/** 编辑器行号（空内容也有第 1 行）。 */
const lineCount = computed(() =>
  Math.max(1, kubeConfig.value.split('\n').length),
);

/** 从 kubeconfig 里取指定 context 对应的 cluster/user，回填 apiServer 与导入凭据。 */
function applyContext(ctxName: string) {
  const ctx = (parsedDoc?.contexts ?? []).find((c: any) => c?.name === ctxName);
  const clusterEntry = (parsedDoc?.clusters ?? []).find(
    (c: any) => c?.name === ctx?.context?.cluster,
  );
  const userEntry = (parsedDoc?.users ?? []).find(
    (u: any) => u?.name === ctx?.context?.user,
  );
  apiServerUrl.value = clusterEntry?.cluster?.server ?? '';
  importSecret.value = JSON.stringify({
    certificateAuthorityData:
      clusterEntry?.cluster?.['certificate-authority-data'] ?? '',
    clientCertificateData: userEntry?.user?.['client-certificate-data'] ?? '',
    clientKeyData: userEntry?.user?.['client-key-data'] ?? '',
  });
}

/** kubeconfig 导入方式下要提交的 importSecretInfo。 */
const importSecret = ref('');

/** kubeconfig 文本变化 ⇒ 重新解析出 context 列表。 */
function onKubeConfigInput(text: string) {
  kubeConfig.value = text;
  kubeContexts.value = [];
  contextName.value = '';
  apiServerUrl.value = '';
  importSecret.value = '';
  parsedDoc = null;
  if (!text.trim()) return;
  try {
    parsedDoc = parseYaml(text);
  } catch {
    return;
  }
  kubeContexts.value = (parsedDoc?.contexts ?? [])
    .map((c: any) => c?.name)
    .filter(Boolean);
  const current = parsedDoc?.['current-context'];
  if (current && kubeContexts.value.includes(current)) {
    contextName.value = current;
    applyContext(current);
  }
}

function onContextChange(ctxName: string) {
  applyContext(ctxName);
}

/** 切导入方式：kubeconfig 与 token 的凭据互斥。 */
watch(importType, (v) => {
  if (v === 'token')
    apiServerUrl.value =
      apiServerUrl.value || props.initial?.spec?.apiServerUrl || '';
});

/** 原版 NodePort 范围右侧显示的生效值。 */
const effectiveNodePortRange = computed(
  () => serviceNodePortRange.value.trim() || '30000-32767',
);

/** 回填初始值（编辑页用）。 */
function fillFromInitial(cluster: Cluster | null) {
  if (!cluster) return;
  name.value = cluster.metadata?.name ?? '';
  description.value = cluster.spec?.description ?? '';
  timeZone.value = cluster.spec?.timeZone || 'Asia/Shanghai';
  skipVerify.value = cluster.spec?.apiServerSkipVerifyHostname ?? true;
  proxyUrl.value = cluster.spec?.proxyUrl ?? '';
  importType.value =
    cluster.spec?.importType === 'token' ? 'token' : 'kubeconfig';
  apiServerUrl.value = cluster.spec?.apiServerUrl ?? '';
  serviceNodePortRange.value =
    (cluster.spec as any)?.serviceNodePortRange ?? '';
}

watch(() => props.initial, fillFromInitial, { immediate: true });

async function copyTokenScript() {
  try {
    await navigator.clipboard.writeText(TOKEN_SCRIPT);
    ElMessage.success('已复制');
  } catch {
    ElMessage.error('复制失败，请手动选中命令复制');
  }
}

/** 编辑态：已有集群（凭据可以不重填）。 */
const editing = computed(() => Boolean(props.initial?.metadata?.uid));

function submit() {
  if (!name.value.trim()) {
    ElMessage.warning('请填写集群名称');
    return;
  }
  const secret =
    importType.value === 'token' ? token.value.trim() : importSecret.value;
  if (!editing.value) {
    if (importType.value === 'kubeconfig') {
      if (!contextName.value) {
        ElMessage.warning('请先粘贴 kubeconfig 并选择 context');
        return;
      }
    } else if (!secret) {
      ElMessage.warning('请粘贴 Token');
      return;
    }
  }
  if (!apiServerUrl.value.trim()) {
    ElMessage.warning('缺少 apiServer 地址');
    return;
  }
  const spec: Record<string, any> = {
    apiServerSkipVerifyHostname: skipVerify.value,
    apiServerUrl: apiServerUrl.value.trim(),
    description: description.value,
    importType: importType.value,
    proxyUrl: proxyUrl.value.trim(),
    serviceNodePortRange: serviceNodePortRange.value.trim(),
    timeZone: timeZone.value,
  };
  // 编辑态没重填凭据时不带 importSecretInfo，避免把已有凭据覆盖成空串。
  if (secret) spec.importSecretInfo = secret;
  emit('submit', {
    metadata: {
      uid: props.initial?.metadata?.uid ?? '',
      name: name.value.trim(),
    },
    spec,
  });
}
</script>

<template>
  <el-form
    class="kb-form"
    label-position="right"
    label-width="180px"
    :model="{}"
  >
    <el-form-item label="集群名称" required>
      <el-input v-model="name" class="mono" placeholder="请输入集群名称" />
    </el-form-item>
    <el-form-item label="集群描述">
      <el-input
        v-model="description"
        class="mono"
        placeholder="请输入集群描述"
        :rows="1"
        type="textarea"
      />
    </el-form-item>
    <el-form-item label="所在时区">
      <el-select v-model="timeZone" class="mr10 w-calc" filterable>
        <el-option
          v-for="tz in TIME_ZONES"
          :key="tz.value"
          :label="tz.label"
          :value="tz.value"
        />
      </el-select>
      <div class="mono eff-val">{{ timeZone }}</div>
    </el-form-item>
    <el-form-item label="NodePort 端口范围">
      <el-input
        v-model="serviceNodePortRange"
        class="mono mr10 w-calc"
        placeholder="如 30000-32767，留空使用默认"
      />
      <div class="mono eff-val">{{ effectiveNodePortRange }}</div>
    </el-form-item>
    <el-form-item label="导入方式">
      <el-radio-group v-model="importType" class="mono">
        <el-radio-button value="kubeconfig">
          kubeconfig 文件导入
        </el-radio-button>
        <el-radio-button value="token">Secret Token 导入</el-radio-button>
      </el-radio-group>
    </el-form-item>

    <!-- kubeconfig 文件导入 -->
    <template v-if="importType === 'kubeconfig'">
      <el-form-item label="kubeconfig">
        <div class="editor-box">
          <div class="editor-toolbar">
            <div class="theme-selector">
              <span class="ts-label">跟随界面主题</span>
              <el-switch v-model="followTheme" size="small" />
              <span class="ts-label ts-label--theme">编辑器主题</span>
              <el-select
                v-model="editorTheme"
                class="ts-select"
                :disabled="followTheme"
                size="small"
              >
                <el-option
                  v-for="t in THEMES"
                  :key="t.value"
                  :label="t.label"
                  :value="t.value"
                />
              </el-select>
            </div>
          </div>
          <div class="editor-body" :class="{ 'is-dark': editorDark }">
            <div class="editor-gutter mono">
              <div v-for="n in lineCount" :key="n" class="ln">{{ n }}</div>
            </div>
            <div class="editor-main">
              <pre v-if="!kubeConfig" class="editor-placeholder mono">
请将您的 "/etc/kubernetes/admin.conf" 文件粘贴到此处，仅支持使用 kubeadm 安装集群时生成的 kubeconfig 文件（TKE、kubespray 等工具安装的集群也使用 kubeadm）。

  您可以在集群控制节点上执行此命令获得 kubeconfig 文件的内容：
      cat /etc/kubernetes/admin.conf</pre
              >
              <textarea
                class="editor-input mono"
                spellcheck="false"
                :value="kubeConfig"
                @input="
                  onKubeConfigInput(
                    ($event.target as HTMLTextAreaElement).value,
                  )
                "
              ></textarea>
            </div>
          </div>
        </div>
      </el-form-item>
      <el-form-item label="context" required>
        <el-select
          v-model="contextName"
          class="mono width-full"
          :disabled="kubeContexts.length === 0"
          :placeholder="
            kubeContexts.length === 0
              ? '请先在上面的代码区粘贴 &quot;/etc/kubernetes/admin.conf&quot; 文件的内容'
              : '请选择 context'
          "
          @change="onContextChange"
        >
          <el-option v-for="c in kubeContexts" :key="c" :label="c" :value="c" />
        </el-select>
      </el-form-item>
      <el-form-item label="apiServer" required>
        <el-input
          v-model="apiServerUrl"
          class="mono"
          disabled
          placeholder="请输入 apiServerUrl"
        />
      </el-form-item>
    </template>

    <!-- Secret Token 导入 -->
    <template v-else>
      <el-form-item label="获取 Token">
        <div class="width-full">
          <div class="text-secondary">
            在 Kubernetes 集群的 control-plane 节点执行如下命令，可获得对应的
            TOKEN：
            <el-button text type="primary" @click="copyTokenScript">
              复制
            </el-button>
          </div>
          <div class="shell-code mono">{{ TOKEN_SCRIPT }}</div>
        </div>
      </el-form-item>
      <el-form-item label="token" required>
        <el-input
          v-model="token"
          class="mono"
          placeholder="执行完上面的命令后，您将得到一串红色的文本，请将其复制到此处"
          :rows="2"
          type="textarea"
        />
      </el-form-item>
      <el-form-item label="apiServer" required>
        <el-input
          v-model="apiServerUrl"
          class="mono"
          placeholder="请输入 apiServerUrl"
        />
      </el-form-item>
    </template>

    <el-form-item label="跳过主机名校验">
      <el-switch v-model="skipVerify" class="mr10" />
      <el-tooltip content="自签证书的集群通常需要跳过主机名校验">
        <svg class="hint-icon" viewBox="0 0 1024 1024" aria-hidden="true">
          <path
            fill="currentColor"
            d="M512 64a448 448 0 1 0 0 896 448 448 0 0 0 0-896m0 816a368 368 0 1 1 0-736 368 368 0 0 1 0 736m0-136a48 48 0 1 1 0-96 48 48 0 0 1 0 96m16-160h-32a16 16 0 0 1-16-16v-32a16 16 0 0 1 16-16h16c44 0 80-36 80-80s-36-80-80-80-80 36-80 80a16 16 0 0 1-16 16h-32a16 16 0 0 1-16-16c0-79 65-144 144-144s144 65 144 144c0 60-37 112-88 133v15a16 16 0 0 1-16 16z"
          />
        </svg>
      </el-tooltip>
    </el-form-item>
    <el-form-item label="proxyUrl">
      <el-input
        v-model="proxyUrl"
        class="mono"
        placeholder="如果 Kuboard 所在服务器需要通过代理服务才能访问到 apiServer，请填写代理服务 URL"
      />
    </el-form-item>

    <div class="form-actions">
      <el-button @click="emit('cancel')">取消</el-button>
      <el-button type="primary" :loading="submitting" @click="submit">
        {{ submitText }}
      </el-button>
    </div>
  </el-form>
</template>

<style scoped>
.kb-form {
  --kb-mono: ui-monospace, sfmono-regular, menlo, consolas, monospace;
}

.mono :deep(input),
.mono :deep(textarea) {
  font-family: var(--kb-mono);
}

.mono {
  font-family: var(--kb-mono);
}

.mr10 {
  margin-right: 10px;
}

.w-calc {
  width: calc(100% - 300px);
}

.eff-val {
  flex-grow: 1;
  padding: 0 10px;
  font-size: 13px;
  line-height: 30px;
  text-align: center;
  background-color: var(--el-fill-color);
  border-radius: var(--el-border-radius-small);
}

.width-full {
  width: 100%;
}

.text-secondary {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.shell-code {
  padding: 10px 12px;
  margin-top: 8px;
  overflow-x: auto;
  font-size: 12px;
  line-height: 1.5;
  color: var(--el-text-color-primary);
  white-space: pre-wrap;
  background: var(--el-fill-color-light);
  border-radius: 6px;
}

.editor-box {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: calc(100vh - 650px);
  min-height: 270px;
  overflow: hidden;
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
}

.editor-toolbar {
  display: flex;
  justify-content: flex-end;
  height: 38px;
  padding-right: 10px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  background-color: var(--el-fill-color);
}

.theme-selector {
  display: flex;
  gap: 12px;
  align-items: center;
}

.ts-label {
  white-space: nowrap;
}

.ts-select {
  width: 190px;
}

.editor-body {
  display: flex;
  flex: 1;
  overflow: hidden;
  color: #333;
  background: #f8f8f8;
}

.editor-body.is-dark {
  color: #ddd;
  background: #23262e;
}

.editor-gutter {
  padding: 8px 6px;
  font-size: 12px;
  line-height: 19.5px;
  color: var(--el-text-color-placeholder);
  text-align: right;
  user-select: none;
  background: var(--el-fill-color-lighter);
}

.editor-main {
  position: relative;
  flex: 1;
  overflow: auto;
}

.editor-placeholder {
  padding: 8px 10px;
  margin: 0;
  font-size: 13px;
  line-height: 19.5px;
  color: var(--el-text-color-placeholder);
  white-space: pre-wrap;
  pointer-events: none;
}

.editor-input {
  position: absolute;
  inset: 0;
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  padding: 8px 10px;
  font-size: 13px;
  line-height: 19.5px;
  color: inherit;
  resize: none;
  outline: none;
  background: transparent;
  border: 0;
}

.hint-icon {
  width: 16px;
  height: 16px;
  color: var(--el-text-color-secondary);
  cursor: help;
}

.form-actions {
  display: flex;
  gap: 8px;
  justify-content: flex-end;
}
</style>
