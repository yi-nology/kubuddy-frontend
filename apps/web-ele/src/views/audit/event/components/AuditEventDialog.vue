<script setup lang="ts">
/**
 * 审计事件详情（逐字复刻上游 AuditEventView，v4.3.7.1）。
 *
 * 上游证据（/tmp/kb_audit/AuditEventView-D8vdVs0M.pretty.js）：
 *   - 三栏字段顺序：左 userName/userId/remoteIp/userAgent；中 scopeType/cluster/
 *     名称空间/apiGroup/resource/instance/（UID 仅非空时）；右 requestId/action/
 *     Http Method/status/reqTime/duration；
 *   - apiGroup === '' ⇒ 用 placeholder 色显示 `api`（核心 API 组）；
 *   - status 色阶：<200 primary、200–299 success、300–399 warning、其余 danger；
 *   - clientKind === 'mcp' 时追加「客户端类型」行 + 非空条件渲染的客户端字段；
 *   - request/response 格式化：raw 原样；yaml/json 仅当 trim() 后形如 {...} 才解析，
 *     yaml 用 yaml.stringify、json 用 JSON.stringify(x, null, 2)，解析失败原样返回。
 *
 * ⚠️ 与上游的实现差异（唯一一处）：上游用 CodeMirror 只读编辑器承载两块报文，
 *    本仓没有 codemirror 依赖且**不允许新增依赖** ⇒ 用只读 textarea 等价承载
 *    （同样等宽、可滚动、可选中复制，只是没有语法高亮）。见 docs/ISSUES.md 记账。
 */
import type { AuditEvent } from '#/api/core/audit';

import { computed, ref } from 'vue';

import dayjs from 'dayjs';
import { stringify } from 'yaml';

import { ElMessage } from '#/adapter/element-plus';
import { getAuditEvent } from '#/api/core/audit';

defineOptions({ name: 'AuditEventDialog' });

const visible = ref(false);
const loading = ref(false);
const event = ref<AuditEvent>();

/** 报文格式：原始内容 / YAML / JSON（对应上游 reqRespFormatMode）。 */
const formatMode = ref<'json' | 'raw' | 'yaml'>('raw');

/** 详情请求序号：快速连开两条时丢弃过期响应，避免串数据。 */
let seq = 0;

/** 上游 verb 的中文枚举（上游用 KbTag + VerbsEnumWrapper 渲染同一套文案）。 */
const VERB_TEXT: Record<string, string> = {
  create: '创建',
  delete: '删除',
  get: '查看',
  list: '列表',
  update: '修改',
};

const statusType = computed<
  'danger' | 'info' | 'primary' | 'success' | 'warning'
>(() => {
  const code = event.value?.status?.status;
  if (code === undefined || code === null) return 'info';
  if (code < 200) return 'primary';
  if (code < 300) return 'success';
  if (code < 400) return 'warning';
  return 'danger';
});

const clientKindType = computed<'info' | 'success' | 'warning'>(() => {
  switch (event.value?.spec?.clientKind) {
    case 'internal': {
      return 'warning';
    }
    case 'mcp': {
      return 'success';
    }
    default: {
      return 'info';
    }
  }
});

const isMcp = computed(() => event.value?.spec?.clientKind === 'mcp');

const verbText = computed(() => {
  const verb = event.value?.spec?.verb ?? '';
  return VERB_TEXT[verb] ?? verb;
});

const reqTimeText = computed(() => {
  const value = event.value?.spec?.reqTime;
  return value ? dayjs(value).format('YYYY-MM-DD HH:mm:ss.SSS') : '';
});

/** 上游 duration 渲染为 `<n>ms `（尾部带空格）。 */
const durationText = computed(() => {
  const value = event.value?.spec?.duration;
  return value === undefined || value === null ? '' : `${value}ms `;
});

/** 上游 T(c)：raw 原样；yaml/json 仅在 {...} 形态下解析，失败原样。 */
function formatText(value = ''): string {
  if (formatMode.value === 'raw') return value;
  const trimmed = value.trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return value;
  try {
    const parsed = JSON.parse(trimmed);
    return formatMode.value === 'yaml'
      ? stringify(parsed)
      : JSON.stringify(parsed, null, 2);
  } catch {
    return value;
  }
}

const requestText = computed(() => formatText(event.value?.status?.request));
const responseText = computed(() => formatText(event.value?.status?.response));

/** 打开详情（列表 / 修订历史行调用）。requestTime 直接用 spec.reqTime。 */
async function show(uid: string, requestTime: string) {
  const current = ++seq;
  visible.value = true;
  event.value = undefined;
  loading.value = true;
  try {
    const res = await getAuditEvent({ requestTime, uid });
    if (current === seq) event.value = res;
  } catch (error: any) {
    if (current === seq) {
      ElMessage.error(error?.message ?? '加载审计事件详情失败');
    }
  } finally {
    if (current === seq) loading.value = false;
  }
}

defineExpose({ show });
</script>

<template>
  <el-dialog
    v-model="visible"
    class="audit-event-dialog"
    top="5vh"
    width="90vw"
  >
    <template #header>
      <div class="audit-event-title">
        <span>审计日志</span>
        <span class="text-mono request-id">{{ event?.spec?.requestId }}</span>
        <div class="buttons">
          <el-radio-group v-model="formatMode" size="default">
            <el-radio-button value="raw">原始内容</el-radio-button>
            <el-radio-button value="yaml">YAML 格式</el-radio-button>
            <el-radio-button value="json">JSON 格式</el-radio-button>
          </el-radio-group>
        </div>
      </div>
    </template>

    <div v-loading="loading" class="audit-event-details">
      <el-form label-width="90px" size="small" class="top">
        <div class="cols">
          <!-- 左栏 -->
          <div class="col left">
            <el-form-item label="用户名">
              {{ event?.spec?.userName }}
            </el-form-item>
            <el-form-item label="用户 ID">
              {{ event?.spec?.userId }}
            </el-form-item>
            <el-form-item label="客户端 IP">
              {{ event?.spec?.remoteIp }}
            </el-form-item>
            <el-form-item label="User Agent">
              <div class="user-agent">{{ event?.status?.userAgent }}</div>
            </el-form-item>
          </div>

          <!-- 中栏 -->
          <div class="col middle">
            <el-form-item label="作用域">
              {{ event?.spec?.scopeType }}
            </el-form-item>
            <el-form-item label="集群">
              {{ event?.spec?.clusterId }}
            </el-form-item>
            <el-form-item label="名称空间">
              {{ event?.spec?.namespace }}
            </el-form-item>
            <el-form-item label="资源分组">
              <span
                v-if="event?.spec?.apiGroup === ''"
                class="text-placeholder"
              >
                api
              </span>
              <span v-else>{{ event?.spec?.apiGroup }}</span>
            </el-form-item>
            <el-form-item label="资源类型">
              {{ event?.spec?.resource }}
            </el-form-item>
            <el-form-item label="ID/名称">
              {{ event?.spec?.instance }}
            </el-form-item>
            <el-form-item v-if="event?.spec?.uid" label="UID">
              {{ event.spec.uid }}
            </el-form-item>
          </div>

          <!-- 右栏 -->
          <div class="col right">
            <el-form-item label="请求编号">
              {{ event?.spec?.requestId }}
            </el-form-item>
            <el-form-item label="操作">
              {{ verbText }}
            </el-form-item>
            <el-form-item label="Http Method">
              {{ event?.spec?.method }}
            </el-form-item>
            <el-form-item label="状态码">
              <el-tag
                v-if="event"
                :type="statusType"
                effect="dark"
                round
                size="small"
              >
                {{ event.status?.status }}
              </el-tag>
            </el-form-item>
            <el-form-item label="发起时间">
              {{ reqTimeText }}
            </el-form-item>
            <el-form-item label="耗时">
              {{ durationText }}
            </el-form-item>
          </div>
        </div>

        <!-- 客户端字段整行：仅 MCP 客户端（上游 clientKind === 'mcp'）出现 -->
        <div v-if="isMcp" class="bottom-row">
          <el-form-item label="客户端类型">
            <el-tag :type="clientKindType" effect="dark" round size="small">
              {{ event?.spec?.clientKind }}
            </el-tag>
          </el-form-item>
          <el-form-item v-if="event?.spec?.clientName" label="客户端">
            {{ event.spec.clientName }}
          </el-form-item>
          <el-form-item v-if="event?.spec?.clientVersion" label="客户端版本">
            {{ event.spec.clientVersion }}
          </el-form-item>
          <el-form-item v-if="event?.spec?.sessionId" label="会话 ID">
            {{ event.spec.sessionId }}
          </el-form-item>
          <el-form-item
            v-if="event?.spec?.sessionIdOrigin"
            label="会话 ID（原始）"
          >
            {{ event.spec.sessionIdOrigin }}
          </el-form-item>
          <el-form-item v-if="event?.spec?.accessKeyId" label="访问密钥 ID">
            {{ event.spec.accessKeyId }}
          </el-form-item>
          <el-form-item v-if="event?.spec?.planId" label="关联 Plan">
            {{ event.spec.planId }}
          </el-form-item>
          <el-form-item v-if="event?.spec?.planStepId" label="Plan 步骤 ID">
            {{ event.spec.planStepId }}
          </el-form-item>
        </div>
      </el-form>

      <div class="uri text-mono">{{ event?.status?.url }}</div>

      <div class="bottom">
        <div class="left">
          <textarea
            class="reqresp text-mono"
            readonly
            spellcheck="false"
            :value="requestText"
          ></textarea>
        </div>
        <div class="right">
          <textarea
            class="reqresp text-mono"
            readonly
            spellcheck="false"
            :value="responseText"
          ></textarea>
        </div>
      </div>

      <div class="buttons">
        <el-button size="small" text type="primary" @click="visible = false">
          关闭
        </el-button>
      </div>
    </div>
  </el-dialog>
</template>

<style scoped>
.audit-event-title {
  display: flex;
  gap: 8px;
  align-items: center;
}

.audit-event-title .request-id {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.audit-event-title .buttons {
  margin-left: auto;
}

.audit-event-details {
  min-height: 200px;
}

.cols {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0 24px;
}

.col.middle,
.col.right {
  padding-left: 16px;
  border-left: 1px solid var(--el-border-color-lighter);
}

.user-agent {
  line-height: 20px;
  word-break: break-all;
}

.text-placeholder {
  color: var(--el-text-color-placeholder);
}

.bottom-row {
  display: flex;
  flex-wrap: wrap;
  gap: 0 24px;
  padding-top: 8px;
  margin-top: 4px;
  border-top: 1px solid var(--el-border-color-lighter);
}

.uri {
  padding: 8px 0;
  font-size: 12px;
  word-break: break-all;
  border-top: 1px solid var(--el-border-color-lighter);
}

.bottom {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  margin-top: 8px;
}

.reqresp {
  box-sizing: border-box;
  width: 100%;
  height: 26vh;
  padding: 8px;
  font-size: 12px;
  line-height: 18px;
  resize: vertical;
  outline: none;
  background: var(--el-fill-color-lighter);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 4px;
}

.buttons {
  display: flex;
  justify-content: flex-end;
  margin-top: 8px;
}

.text-mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
</style>
