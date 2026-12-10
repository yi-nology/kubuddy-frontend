<script setup lang="ts">
import type { McpAgentId } from './mcp-config';

import type { KubuddyUserKeySecret } from '#/api/core/user-key-secret';

/**
 * 「复制 MCP 配置」对话框（对齐原版访问密钥页的同名弹窗）。
 *
 * 原版流程：访问密钥列表 → 「复制 MCP 配置」→ 选密钥 + 选 Agent → 生成片段 → 复制。
 * 三个必须做对的地方：
 *
 * 1. **端点同源**：MCP 端点是 `${当前站点 origin}/mcp`，不是某个固定域名 ——
 *    内网 IP 部署时写死域名等于给用户一段不能用的配置。
 * 2. **凭据是 AK.SK，不是 JWT**：`/mcp` 只认 `Authorization: Bearer <编号>.<密钥>`。
 *    密钥在 `spec.secret` 里是 Base64，必须解码后再拼（否则用户粘贴的是密文）。
 * 3. **写完提示「复制成功」**：走 `#/utils/clipboard` 的原版同款回落
 *    （http 内网部署没有 navigator.clipboard）。
 */
import { computed, ref, watch } from 'vue';

import { ElMessage } from '#/adapter/element-plus';
import {
  decodeKeySecret,
  getUserKeySecret,
  KEY_SECRET_STATUS_TEXT,
  listUserKeySecrets,
} from '#/api/core/user-key-secret';
import { copyText } from '#/utils/clipboard';

import { buildMcpConfig, groupedAgents, MCP_AGENTS } from './mcp-config';

defineOptions({ name: 'McpConfigDialog' });

const props = defineProps<{
  modelValue: boolean;
  /** 从「查看密钥」进来时，预选那把密钥。 */
  preselectUid?: string;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: boolean];
}>();

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
});

const groups = groupedAgents();

const loading = ref(false);
const keys = ref<KubuddyUserKeySecret[]>([]);
const selectedUid = ref('');
const agent = ref<McpAgentId>('claude-desktop');
/** uid → 明文密钥；只在需要时按需拉取（list 里的 secret 是 Base64，且未必最新）。 */
const secrets = ref<Record<string, string>>({});

const currentAgent = computed(() =>
  MCP_AGENTS.find((item) => item.id === agent.value),
);

/** MCP 端点与站点同源（后端固定 POST /mcp）。 */
const mcpUrl = computed(() => `${window.location.origin}/mcp`);

const accessKey = computed(() => {
  const uid = selectedUid.value;
  const secret = secrets.value[uid];
  return uid && secret ? `${uid}.${secret}` : '';
});

const configText = computed(() =>
  accessKey.value
    ? buildMcpConfig(agent.value, mcpUrl.value, accessKey.value)
    : '',
);

function keyLabel(row: KubuddyUserKeySecret): string {
  const uid = row?.spec?.key ?? row?.metadata?.uid ?? '';
  const desc = row?.spec?.description?.trim();
  const status =
    KEY_SECRET_STATUS_TEXT[
      (row?.status?.status ?? 'active') as keyof typeof KEY_SECRET_STATUS_TEXT
    ];
  return [uid, desc, status].filter(Boolean).join(' · ');
}

async function ensureSecret(uid: string) {
  if (!uid || secrets.value[uid]) {
    return;
  }
  try {
    const row = await getUserKeySecret(uid);
    const secret = decodeKeySecret(row?.spec?.secret ?? '');
    if (secret) {
      secrets.value = { ...secrets.value, [uid]: secret };
    }
  } catch (error: any) {
    ElMessage.error(error?.message ?? '读取访问密钥失败');
  }
}

async function loadKeys() {
  loading.value = true;
  try {
    // pageSize 上限 100（后端 authParsePaging 校验，超了直接 400）。
    const res = await listUserKeySecrets({ pageNum: 1, pageSize: 100 });
    const list = (res?.list ?? []).filter((row) => row?.metadata?.uid);
    keys.value = list;
    const prefer =
      props.preselectUid &&
      list.some((row) => row.metadata?.uid === props.preselectUid)
        ? props.preselectUid
        : (list.find((row) => (row.status?.status ?? 'active') === 'active')
            ?.metadata?.uid ??
          list[0]?.metadata?.uid ??
          '');
    selectedUid.value = prefer;
    // 重开弹窗时 secrets 已被清空，而 selectedUid 可能还是上一次的值 ——
    // 赋同值不会触发 watch(selectedUid)，必须在这里显式补一次拉取。
    if (prefer) {
      ensureSecret(prefer);
    } else {
      ElMessage.warning('还没有可用的访问密钥，请先新增一个');
    }
  } catch (error: any) {
    keys.value = [];
    selectedUid.value = '';
    ElMessage.error(error?.message ?? '查询访问密钥失败');
  } finally {
    loading.value = false;
  }
}

watch(visible, (open) => {
  if (open) {
    secrets.value = {};
    loadKeys();
  }
});

watch(selectedUid, (uid) => {
  if (uid) {
    ensureSecret(uid);
  }
});

async function onCopy() {
  const text = configText.value;
  if (!text) {
    return;
  }
  await copyText(text);
}
</script>

<template>
  <el-dialog
    v-model="visible"
    :close-on-click-modal="false"
    title="MCP Server 配置"
    top="8vh"
    width="62%"
  >
    <template #footer>
      <el-button :disabled="!configText" type="primary" @click="onCopy">
        复制
      </el-button>
      <el-button @click="visible = false">关 闭</el-button>
    </template>

    <div class="mcp-config">
      <div class="row">
        <span class="label">MCP Server 地址</span>
        <code class="url">{{ mcpUrl }}</code>
      </div>

      <div class="row">
        <span class="label">选择访问密钥</span>
        <el-select
          v-model="selectedUid"
          :loading="loading"
          filterable
          placeholder="请选择访问密钥"
          size="small"
          style="width: 360px"
        >
          <el-option
            v-for="row in keys"
            :key="row.metadata?.uid ?? ''"
            :label="keyLabel(row)"
            :value="row.metadata?.uid ?? ''"
          />
        </el-select>
      </div>

      <div class="row">
        <span class="label">选择 Agent</span>
        <el-select v-model="agent" size="small" style="width: 360px">
          <el-option-group
            v-for="group in groups"
            :key="group.group"
            :label="group.label"
          >
            <el-option
              v-for="item in group.items"
              :key="item.id"
              :label="item.label"
              :value="item.id"
            />
          </el-option-group>
        </el-select>
        <el-link
          v-if="currentAgent?.docUrl"
          :href="currentAgent.docUrl"
          rel="noopener"
          target="_blank"
          type="primary"
        >
          官方文档
        </el-link>
      </div>

      <div class="path-hint">{{ currentAgent?.path }}</div>

      <el-alert
        :closable="false"
        show-icon
        title="请勿将此配置提交到代码仓库！"
        type="warning"
      />

      <pre class="output" data-testid="mcp-config-output">{{ configText }}</pre>
    </div>
  </el-dialog>
</template>

<style scoped lang="scss">
.mcp-config {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.row {
  display: flex;
  gap: 10px;
  align-items: center;
}

.label {
  flex: 0 0 auto;
  min-width: 112px;
  font-size: 13px;
  color: var(--el-text-color-regular);
  white-space: nowrap;
}

.url {
  padding: 2px 8px;
  font-family: var(--el-font-family-mono, monospace);
  font-size: 13px;
  background: var(--el-fill-color-light);
  border-radius: 4px;
}

.path-hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.output {
  max-height: 42vh;
  padding: 12px;
  margin: 0;
  overflow: auto;
  font-family: var(--el-font-family-mono, monospace);
  font-size: 12px;
  line-height: 1.6;
  word-break: break-all;
  white-space: pre-wrap;
  background: var(--el-fill-color-darker);
  border-radius: 4px;
}
</style>
