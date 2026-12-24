<script setup lang="ts">
import type { RuleRow, Scope } from './auditRules';

/**
 * 审计策略（ConfigAudit，路由 /audit/policy）。
 *
 * 上游真相源：
 *   - cn/kuboard/systemconfig/config/ConfigAudit.java（spec.data 字段全集：
 *     enableDatabaseLogger / enableFileLogger / monthsToReserve /
 *     maxReqBodyLength / maxRespBodyLength / kuboardRules / clusterRules / namespaceRules）；
 *   - cn/kuboard/audit/*（规则按「作用域 + 顺序」匹配：第一条命中的规则生效）。
 *
 * 原版版式（实测正文 DOM，162 段）：说明块 → 三个作用域标题（各带 HTTP / MCP 页签）
 *   → 排序说明 → 当前作用域的规则卡片（No. / 删除 / apiGroup / resource / verbs /
 *   请求）→ 添加按钮 → 保存。
 *
 * ⚠️ GET/PUT 走整份 spec.data（PUT 是整体替换、无字段级 merge）⇒
 *    「读出完整对象 → 改本页字段 → 整份写回」，漏字段会回落默认值。
 */
import { computed, onMounted, ref } from 'vue';

import { ElMessage } from '#/adapter/element-plus';
import {
  CONFIG_AUDIT_UID,
  getSystemConfig,
  updateSystemConfig,
} from '#/api/core/system-config';

import { fromRows, rulesKey, toRows, validateRules } from './auditRules';

defineOptions({ name: 'AuditPolicy' });

type Mode = 'http' | 'mcp';

/** 规则里 verbs 的枚举与中文文案（顺序对齐原版：查看/列表/创建/修改/删除）。 */
const VERBS: { key: string; text: string }[] = [
  { key: 'get', text: '查看' },
  { key: 'list', text: '列表' },
  { key: 'create', text: '创建' },
  { key: 'update', text: '修改' },
  { key: 'delete', text: '删除' },
];

const SCOPES: { addText: string; key: Scope; title: string }[] = [
  {
    key: 'kuboard',
    title: 'KuBuddy 接口审计规则',
    addText: '添加 KuBuddy 接口审计规则',
  },
  {
    key: 'cluster',
    title: 'Cluster 接口审计规则',
    addText: '添加 Cluster 接口审计规则',
  },
  {
    key: 'namespace',
    title: 'Namespace 接口审计规则',
    addText: '添加 Namespace 接口审计规则',
  },
];

const loading = ref(false);
const saving = ref(false);
const activeScope = ref<Scope>('kuboard');
const mode = ref<Mode>('http');

/** 每条规则在页面上的可编辑形态（见 auditRules.ts：保留多值 lists 与 cluster/namespaces）。 */
const rules = ref<Record<Scope, RuleRow[]>>({
  cluster: [],
  kuboard: [],
  namespace: [],
});
const enableDatabaseLogger = ref(true);
const enableFileLogger = ref(false);
const monthsToReserve = ref(6);
/** 未在原版表单里暴露、但必须原样带回的字段。 */
let passthrough: Record<string, any> = {};

async function load() {
  loading.value = true;
  try {
    const res: any = await getSystemConfig<any>(CONFIG_AUDIT_UID);
    const data = res?.spec?.data ?? {};
    enableDatabaseLogger.value = data.enableDatabaseLogger !== false;
    enableFileLogger.value = data.enableFileLogger === true;
    monthsToReserve.value = Number(data.monthsToReserve ?? 6);
    for (const s of SCOPES) rules.value[s.key] = toRows(data[rulesKey(s.key)]);
    passthrough = { ...data };
  } catch {
    ElMessage.error('读取审计策略失败');
  } finally {
    loading.value = false;
  }
}

const activeRows = computed(() => rules.value[activeScope.value]);

/** apiGroup 候选：原版用可输入的下拉，候选取当前数据里出现过的值。 */
const apiGroupOptions = computed(() => {
  const set = new Set<string>(['*', 'api', 'mcp.kuboard.cn']);
  for (const s of SCOPES)
    for (const r of rules.value[s.key]) if (r.apiGroup) set.add(r.apiGroup);
  return [...set].toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0));
});

function addRule() {
  rules.value[activeScope.value].push({
    action: 'pass',
    apiGroup: mode.value === 'mcp' ? 'mcp.kuboard.cn' : '*',
    cluster: activeScope.value === 'namespace' ? '*' : '',
    clusters: [],
    namespaces: [],
    resources: [],
    verbs: ['get', 'list', 'create', 'update', 'delete'],
  });
}

/** 规则里已出现过的候选值（下拉 allow-create 的候选项）。 */
const clusterOptions = computed(() => {
  const set = new Set<string>(['*']);
  for (const r of rules.value.cluster)
    for (const c of r.clusters) if (c) set.add(c);
  for (const r of rules.value.namespace) if (r.cluster) set.add(r.cluster);
  return [...set];
});
const resourceOptions = computed(() => {
  const set = new Set<string>(['*']);
  for (const r of rules.value.kuboard)
    for (const x of r.resources) if (x) set.add(x);
  for (const r of rules.value.namespace)
    for (const x of r.resources) if (x) set.add(x);
  return [...set];
});
const namespaceOptions = computed(() => {
  const set = new Set<string>();
  for (const r of rules.value.namespace)
    for (const n of r.namespaces) if (n) set.add(n);
  return [...set];
});

function removeRule(index: number) {
  rules.value[activeScope.value].splice(index, 1);
}

function moveRule(index: number, delta: number) {
  const list = rules.value[activeScope.value];
  const next = index + delta;
  if (next < 0 || next >= list.length) return;
  const [item] = list.splice(index, 1);
  if (item === undefined) return;
  list.splice(next, 0, item);
}

async function save() {
  const invalid = validateRules(rules.value);
  if (invalid) {
    ElMessage.error(invalid);
    return;
  }
  saving.value = true;
  try {
    const data: Record<string, any> = {
      ...passthrough,
      enableDatabaseLogger: enableDatabaseLogger.value,
      enableFileLogger: enableFileLogger.value,
      monthsToReserve: monthsToReserve.value,
      kuboardRules: fromRows('kuboard', rules.value.kuboard),
      clusterRules: fromRows('cluster', rules.value.cluster),
      namespaceRules: fromRows('namespace', rules.value.namespace),
    };
    await updateSystemConfig(CONFIG_AUDIT_UID, {
      metadata: { uid: CONFIG_AUDIT_UID },
      spec: { data },
    } as any);
    ElMessage.success('审计策略已保存');
    await load();
  } catch (error: any) {
    ElMessage.error(error?.message ?? '保存失败');
  } finally {
    saving.value = false;
  }
}

/** 导出规则（只导出规则数组，不含日志开关）。 */
function exportRules() {
  const payload = {
    clusterRules: fromRows('cluster', rules.value.cluster),
    kuboardRules: fromRows('kuboard', rules.value.kuboard),
    namespaceRules: fromRows('namespace', rules.value.namespace),
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'audit-rules.json';
  a.click();
  URL.revokeObjectURL(url);
}

/** 导入规则（JSON，字段非法则整份拒绝）。 */
const fileInput = ref<HTMLInputElement>();

function pickFile() {
  fileInput.value?.click();
}

async function onFile(evt: Event) {
  const file = (evt.target as HTMLInputElement).files?.[0];
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    let touched = 0;
    for (const s of SCOPES) {
      const key = rulesKey(s.key);
      if (Array.isArray(parsed?.[key])) {
        rules.value[s.key] = toRows(parsed[key]);
        touched += 1;
      }
    }
    if (!touched)
      throw new Error(
        '文件里没有 clusterRules / kuboardRules / namespaceRules',
      );
    ElMessage.success('规则已导入，确认后点保存生效');
  } catch (error: any) {
    ElMessage.error(error?.message ?? '导入失败');
  } finally {
    (evt.target as HTMLInputElement).value = '';
  }
}

onMounted(load);
</script>

<template>
  <div v-loading="loading" class="page">
    <el-card shadow="never">
      <template #header>审计策略</template>

      <div class="desc">
        <div class="desc-title">审计策略说明</div>
        <div>
          审计策略只在 KuBuddy 生效，对 kubectl 或其他 K8S 管理工具不生效；
        </div>
        <div>
          用户通过 KuBuddy 界面执行操作或调用 KuBuddy
          提供的接口时，将按顺序校验列表中的规则：
        </div>
        <ul>
          <li>
            当碰到第一个匹配的规则，将执行该规则对应的动作（{{ ' '
            }}<span>记录</span>{{ ' ' }}、{{ ' ' }}<span>不记录</span
            >{{ ' ' }}），并忽略后面所有的规则；
          </li>
          <li>
            如果没有找到匹配的规则，操作的请求和响应都将被<span>记录</span
            ><span>不记录</span>
          </li>
        </ul>
        <div>
          <span
            >当 block 规则命中时，整条审计事件（含用户 / 客户端 /
            资源信息）都会被丢弃，不会写入数据库或文件。</span
          >
        </div>
        <div>
          <span>MCP</span>
          <span
            >审计策略同时作用于 MCP 工具调用（如 list_k8s / get_k8s /
            apply_k8s，以及 mcp.kuboard.cn 下的 plan 审批事件），block
            规则会丢弃对应的审计记录</span
          >
        </div>
        <div>
          <span>HTTP/MCP</span>
          <span
            >上面的两个开关同时作用于浏览器 HTTP 路径与 MCP
            工具调用；当两者都关闭时，MCP 审计事件不会记录到数据库或文件。</span
          >
        </div>
      </div>

      <div class="switches">
        <span class="sw-label">将审计日志记录到数据库</span>
        <el-switch v-model="enableDatabaseLogger" />
        <span class="sw-label">审计日志保留时长</span>
        <el-input-number
          v-model="monthsToReserve"
          :min="1"
          :max="120"
          size="small"
        />
        <span>月</span>
        <span class="sw-label">将审计日志记录到文件</span>
        <el-switch v-model="enableFileLogger" />
        <span class="spacer"></span>
        <el-button size="small" @click="pickFile">导入规则</el-button>
        <el-button size="small" @click="exportRules">导出规则</el-button>
        <input
          ref="fileInput"
          type="file"
          accept=".json,application/json"
          hidden
          @change="onFile"
        />
      </div>

      <div class="scope-tabs">
        <div
          v-for="s in SCOPES"
          :key="s.key"
          class="scope-row"
          :class="{ active: activeScope === s.key }"
          @click="activeScope = s.key"
        >
          <span class="scope-title">{{ s.title }}</span>
          <span
            class="mode-tab"
            :class="{ on: mode === 'http' && activeScope === s.key }"
            @click.stop="
              activeScope = s.key;
              mode = 'http';
            "
            >HTTP</span
          >
          <span
            class="mode-tab"
            :class="{ on: mode === 'mcp' && activeScope === s.key }"
            @click.stop="
              activeScope = s.key;
              mode = 'mcp';
            "
            >MCP</span
          >
        </div>
      </div>

      <div class="order-hint">
        规则从上到下依次匹配，第一个命中的规则生效并忽略后续规则；可拖拽卡片或使用上下箭头调整顺序。
      </div>

      <div class="rule-list">
        <div v-for="(rule, index) in activeRows" :key="index" class="rule-card">
          <div class="rule-head">
            <span class="no">No.</span>
            <span class="idx">{{ index + 1 }}</span>
            <span class="spacer"></span>
            <button class="ic" title="上移" @click="moveRule(index, -1)">
              <svg
                viewBox="0 0 16 16"
                width="12"
                height="12"
                aria-hidden="true"
              >
                <path fill="currentColor" d="M8 3l5 6H3z" />
              </svg>
            </button>
            <button class="ic" title="下移" @click="moveRule(index, 1)">
              <svg
                viewBox="0 0 16 16"
                width="12"
                height="12"
                aria-hidden="true"
              >
                <path fill="currentColor" d="M8 13L3 7h10z" />
              </svg>
            </button>
            <el-button link size="small" @click="removeRule(index)">
              删除
            </el-button>
          </div>
          <div class="rule-body">
            <div class="field">
              <label>apiGroup</label>
              <el-select
                v-model="rule.apiGroup"
                allow-create
                filterable
                size="small"
                style="width: 180px"
              >
                <el-option
                  v-for="g in apiGroupOptions"
                  :key="g"
                  :label="g"
                  :value="g"
                />
              </el-select>
            </div>
            <div v-if="activeScope === 'cluster'" class="field">
              <label>clusters</label>
              <el-select
                v-model="rule.clusters"
                allow-create
                clearable
                filterable
                multiple
                placeholder="请选择或输入集群"
                size="small"
                style="width: 220px"
              >
                <el-option
                  v-for="c in clusterOptions"
                  :key="c"
                  :label="c"
                  :value="c"
                />
              </el-select>
            </div>
            <div v-else class="field">
              <label>resources</label>
              <el-select
                v-model="rule.resources"
                allow-create
                clearable
                filterable
                multiple
                placeholder="请选择或输入资源"
                size="small"
                style="width: 220px"
              >
                <el-option
                  v-for="r in resourceOptions"
                  :key="r"
                  :label="r"
                  :value="r"
                />
              </el-select>
            </div>
            <template v-if="activeScope === 'namespace'">
              <div class="field">
                <label>cluster</label>
                <el-select
                  v-model="rule.cluster"
                  allow-create
                  filterable
                  size="small"
                  style="width: 180px"
                >
                  <el-option
                    v-for="c in clusterOptions"
                    :key="c"
                    :label="c"
                    :value="c"
                  />
                </el-select>
              </div>
              <div class="field">
                <label>namespaces</label>
                <el-select
                  v-model="rule.namespaces"
                  allow-create
                  clearable
                  filterable
                  multiple
                  :disabled="rule.cluster === '*'"
                  placeholder="cluster 为 * 时通配"
                  size="small"
                  style="width: 220px"
                >
                  <el-option
                    v-for="n in namespaceOptions"
                    :key="n"
                    :label="n"
                    :value="n"
                  />
                </el-select>
              </div>
            </template>
            <div class="field">
              <label>verbs</label>
              <el-checkbox-group v-model="rule.verbs">
                <el-checkbox v-for="v in VERBS" :key="v.key" :value="v.key">
                  {{ v.text }}
                </el-checkbox>
              </el-checkbox-group>
            </div>
            <div class="field">
              <label>请求</label>
              <el-radio-group v-model="rule.action">
                <el-radio value="pass">记录</el-radio>
                <el-radio value="block">不记录</el-radio>
              </el-radio-group>
            </div>
          </div>
        </div>
      </div>

      <div class="foot">
        <el-button @click="addRule">
          {{ SCOPES.find((s) => s.key === activeScope)?.addText }}
        </el-button>
        <el-button type="primary" :loading="saving" @click="save">
          保存
        </el-button>
      </div>
    </el-card>
  </div>
</template>

<style scoped>
.page {
  padding: 12px;
}

.desc {
  padding-bottom: 8px;
  margin-bottom: 12px;
  line-height: 1.8;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.desc-title {
  font-weight: 600;
}

.switches {
  display: flex;
  gap: 8px;
  align-items: center;
  margin-bottom: 12px;
}

.sw-label {
  margin-left: 8px;
}

.spacer {
  flex: 1;
}

.scope-row {
  display: flex;
  gap: 12px;
  align-items: center;
  padding: 8px 10px;
  cursor: pointer;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.scope-row.active {
  background: var(--el-fill-color-light);
}

.scope-title {
  flex: 1;
  font-weight: 600;
}

.mode-tab {
  padding: 2px 10px;
  color: var(--el-text-color-secondary);
  border-radius: 3px;
}

.mode-tab.on {
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}

.order-hint {
  padding: 10px 0;
  color: var(--el-text-color-secondary);
}

.rule-card {
  margin-bottom: 10px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 4px;
}

.rule-head {
  display: flex;
  gap: 8px;
  align-items: center;
  padding: 6px 10px;
  background: var(--el-fill-color-lighter);
}

.rule-head .no {
  color: var(--el-text-color-secondary);
}

.ic {
  padding: 2px 4px;
  color: var(--el-text-color-secondary);
  cursor: pointer;
  background: none;
  border: 0;
}

.ic:hover {
  color: var(--el-color-primary);
}

.rule-body {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  padding: 10px;
}

.field {
  display: flex;
  gap: 6px;
  align-items: center;
}

.field > label {
  color: var(--el-text-color-secondary);
}

.foot {
  display: flex;
  gap: 8px;
  padding-top: 8px;
}
</style>
