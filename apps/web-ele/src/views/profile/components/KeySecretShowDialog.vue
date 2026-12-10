<script setup lang="ts">
import type { McpAgentId } from './mcp-config';

import type {
  KeySecretStatus,
  KubuddyUserKeySecret,
} from '#/api/core/user-key-secret';

/**
 * 查看访问密钥对话框（逐字移植上游 \`ShowSecret-C1JnM0pe.js\`）。
 *
 * 上游版式：width 50%、top 15vh，两列 descriptions：
 * 创建时间 / 更新时间 / 截止日期 / 状态 / 说明（整行）/ 访问密钥编号 /
 * 访问密钥（Base64 解码后的明文）/ Kb-Access-Key（\`编号.密钥\` + 复制按钮）。
 *
 * 说明文案逐字：
 *   「请在 HTTP 请求头中添加 Kb-Access-Key，其取值为 <访问密钥编号>.<访问密钥>，如下所示：」
 * 并给出一条示例 curl。
 *
 * ⚠️ 后端 \`spec.secret\` 是 Base64（\`uksecOut\` 里 \`base64Std\`）⇒ 必须解码后展示，
 * 否则用户拿到的是不可用的密文。
 */
import { computed, ref, watch } from 'vue';

import { ElMessage } from '#/adapter/element-plus';
import {
  decodeKeySecret,
  KEY_SECRET_STATUS_TAG,
  KEY_SECRET_STATUS_TEXT,
} from '#/api/core/user-key-secret';

import { buildMcpConfig, MCP_AGENTS } from './mcp-config';

defineOptions({ name: 'KeySecretShowDialog' });

const props = defineProps<{
  modelValue: boolean;
  record?: KubuddyUserKeySecret | null;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: boolean];
}>();

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
});

const copied = ref(false);

const key = computed(
  () => props.record?.spec?.key ?? props.record?.metadata?.uid ?? '',
);
const secret = computed(() =>
  decodeKeySecret(props.record?.spec?.secret ?? ''),
);
const accessKey = computed(() =>
  key.value && secret.value ? `${key.value}.${secret.value}` : '',
);
const status = computed<KeySecretStatus>(
  () => (props.record?.status?.status ?? 'active') as KeySecretStatus,
);

/** 示例 curl（上游用当前 host 拼；这里用浏览器的 origin）。 */
const sampleCurl = computed(
  () =>
    `curl -X GET -H "content-type: application/json" -H "Kb-Access-Key: ${accessKey.value}" ` +
    `${window.location.origin}/api/login.kubuddy.cn/v4/login-get-profile`,
);

/**
 * MCP 配置片段（补齐上游「复制 MCP 配置」能力）。
 *
 * 上游做法：访问密钥列表 → 「复制 MCP 配置」→ 选 Agent → 生成可直接粘贴的片段。
 * 本仓按常见客户端给出四份等价配置，认证统一用 `Authorization: Bearer <编号>.<密钥>`
 * （MCP 端点只认这种 AK 形式，不认 JWT）。
 */
const mcpClient = ref<McpAgentId>('opencode');
const mcpCopied = ref(false);

/** MCP 端点与站点同源（后端固定 POST /mcp）。 */
const mcpUrl = computed(() => `${window.location.origin}/mcp`);

const mcpConfigText = computed(() =>
  buildMcpConfig(mcpClient.value, mcpUrl.value, accessKey.value),
);

watch(visible, (open) => {
  if (open) {
    copied.value = false;
    mcpCopied.value = false;
  }
});

/** 写剪贴板；被禁用（非 https / 无权限）时退回 execCommand。 */
async function writeClipboard(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.append(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
}

async function copyAccessKey() {
  const text = accessKey.value;
  if (!text) {
    return;
  }
  await writeClipboard(text);
  copied.value = true;
  ElMessage.success('已复制到剪贴板');
  setTimeout(() => {
    copied.value = false;
  }, 2000);
}

async function copyMcpConfig() {
  const text = mcpConfigText.value;
  if (!text) {
    return;
  }
  await writeClipboard(text);
  mcpCopied.value = true;
  ElMessage.success('已复制 MCP 配置');
  setTimeout(() => {
    mcpCopied.value = false;
  }, 2000);
}

function dash(v: unknown): string {
  return v === undefined || v === null || v === '' ? '--' : String(v);
}
</script>

<template>
  <el-dialog
    v-model="visible"
    :close-on-click-modal="false"
    title="查看访问密钥"
    top="15vh"
    width="50%"
  >
    <template #footer>
      <el-button type="primary" @click="visible = false">关 闭</el-button>
    </template>

    <el-descriptions border :column="2" size="small">
      <el-descriptions-item label="创建时间">
        {{ dash(record?.metadata?.createTime) }}
      </el-descriptions-item>
      <el-descriptions-item label="更新时间">
        {{ dash(record?.metadata?.updateTime) }}
      </el-descriptions-item>
      <el-descriptions-item label="截止日期">
        {{ dash(record?.spec?.expiryDate) }}
      </el-descriptions-item>
      <el-descriptions-item label="状态">
        <el-tag size="small" :type="KEY_SECRET_STATUS_TAG[status] ?? 'info'">
          {{ KEY_SECRET_STATUS_TEXT[status] ?? status }}
        </el-tag>
      </el-descriptions-item>
      <el-descriptions-item label="说明" :span="2">
        {{ dash(record?.spec?.description) }}
      </el-descriptions-item>
      <el-descriptions-item label="访问密钥编号" :span="2">
        <span class="mono">{{ dash(key) }}</span>
      </el-descriptions-item>
      <el-descriptions-item label="访问密钥" :span="2">
        <span class="mono secret">{{ dash(secret) }}</span>
      </el-descriptions-item>
      <el-descriptions-item label="Kb-Access-Key" :span="2">
        <div class="access-key">
          <span class="mono secret">{{ dash(accessKey) }}</span>
          <el-button link size="small" type="primary" @click="copyAccessKey">
            {{ copied ? '已复制' : '复制' }}
          </el-button>
        </div>
      </el-descriptions-item>
      <el-descriptions-item label="MCP 配置" :span="2">
        <div class="mcp-config">
          <div class="mcp-toolbar">
            <el-select v-model="mcpClient" size="small" style="width: 200px">
              <el-option
                v-for="item in MCP_AGENTS"
                :key="item.id"
                :label="item.label"
                :value="item.id"
              />
            </el-select>
            <el-button size="small" type="primary" @click="copyMcpConfig">
              {{ mcpCopied ? '已复制' : '复制 MCP 配置' }}
            </el-button>
          </div>
          <pre class="sample mcp-json">{{ mcpConfigText }}</pre>
          <p class="mcp-hint">
            先在「系统配置 → MCP
            Server」打开总开关（默认关闭）；写操作默认需在「Agent
            变更审批」中批准后执行。
          </p>
        </div>
      </el-descriptions-item>
    </el-descriptions>

    <p class="tip">
      请在 HTTP 请求头中添加 Kb-Access-Key，其取值为
      <code>&lt;访问密钥编号&gt;.&lt;访问密钥&gt;</code>，如下所示：
    </p>
    <pre class="sample">{{ sampleCurl }}</pre>
  </el-dialog>
</template>

<style scoped lang="scss">
.mono {
  font-family: var(--el-font-family-mono, monospace);
}

.secret {
  font-size: 12px;
  word-break: break-all;
}

.access-key {
  display: flex;
  gap: 8px;
  align-items: center;
}

.tip {
  margin: 12px 0 6px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.sample {
  padding: 10px;
  margin: 0;
  overflow-x: auto;
  font-family: var(--el-font-family-mono, monospace);
  font-size: 12px;
  background: var(--el-fill-color-light);
  border-radius: 4px;
}

.mcp-config {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.mcp-toolbar {
  display: flex;
  gap: 8px;
  align-items: center;
}

.mcp-json {
  max-height: 220px;
  overflow-y: auto;
}

.mcp-hint {
  margin: 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
