<script setup lang="ts">
import type { FieldSpec } from './fieldSpecs';

/**
 * 系统设置字段编辑器（按原版页签的字段规格表渲染）。
 *
 * 上游口径：PUT /api/config.kuboard.cn/v4/system-config/{uid} 是**整体替换 spec.data**
 * ⇒ 本组件「读出整份 → 改本块字段 → 整份写回」，不认识的字段原样带回。
 *
 * 标签 / 控件 / 占位来自 `fieldSpecs.ts`（逐项取自原版 chunk）；
 * 表中没有的字段（如配置增加的新后端字段）仍会以原始键名渲染，不丢数据。
 */
import { computed, onMounted, ref } from 'vue';

import { ElMessage } from '#/adapter/element-plus';
import { getSystemConfig, updateSystemConfig } from '#/api/core/system-config';

import { CONFIG_FIELD_SPECS, CONFIG_LABEL_WIDTH } from './fieldSpecs';

defineOptions({ name: 'ConfigFieldEditor' });

const props = withDefaults(
  defineProps<{
    /** 子块标题（一个分区可能含多个配置项）。 */
    label?: string;
    /** 配置项名（ConfigLogin / ConfigLogLevel …）——用于选字段规格表。 */
    name?: string;
    /** 配置项 uid。 */
    uid: string;
  }>(),
  { label: '', name: '' },
);

const loading = ref(false);
const saving = ref(false);
const data = ref<Record<string, any>>({});
/** 未识别的字段/结构原样保留。 */
let rawSpec: Record<string, any> = {};

type FieldKind = 'bool' | 'json' | 'number' | 'string';

function kindOf(value: any): FieldKind {
  if (typeof value === 'boolean') return 'bool';
  if (typeof value === 'number') return 'number';
  if (typeof value === 'string') return 'string';
  return 'json';
}

/** 按路径取值（支持 a.b 嵌套）。 */
function getPath(obj: any, path: string) {
  let cur = obj;
  for (const key of path.split('.')) {
    if (cur === null || cur === undefined) return cur;
    cur = cur[key];
  }
  return cur;
}

/** 按路径写值（支持 a.b 嵌套）。 */
function setPath(obj: any, path: string, value: any) {
  const parts = path.split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const k = parts[i] as string;
    if (typeof cur[k] !== 'object' || cur[k] === null) cur[k] = {};
    cur = cur[k];
  }
  cur[parts[parts.length - 1] as string] = value;
}

/** 原版规格表里的字段（按页签取）。 */
const specs = computed<FieldSpec[]>(() => CONFIG_FIELD_SPECS[props.name] ?? []);

/** 页签中已被规格表覆盖的顶层键（避免重复渲染。 */
const coveredKeys = computed(
  () => new Set(specs.value.map((s) => s.key.split('.', 1)[0])),
);

/** 规格表外的字段（后端新增字段）。 */
const extraFields = computed(() =>
  Object.keys(data.value)
    .filter((key) => !coveredKeys.value.has(key))
    .map((key) => ({ key, kind: kindOf(data.value[key]) })),
);

/** JSON 类字段的文本缓冲（避免每次输入都重建对象）。 */
const jsonText = ref<Record<string, string>>({});

/** string-list 类字段的文本缓冲（每行一个字符串，保存时写回 string[]）。 */
const listText = ref<Record<string, string>>({});

/** 文本行 ⇒ string[]（去空行、去首尾空白）。 */
function parseStringList(text: string | undefined): string[] {
  return String(text ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

/** 表单标签宽度（原版各页签不同）。 */
const labelWidth = computed(() => CONFIG_LABEL_WIDTH[props.name] ?? '180px');

async function load() {
  loading.value = true;
  try {
    const res: any = await getSystemConfig<Record<string, any>>(props.uid);
    rawSpec = (res?.spec ?? {}) as Record<string, any>;
    data.value = { ...res?.spec?.data };
    const text: Record<string, string> = {};
    for (const [key, value] of Object.entries(data.value)) {
      if (kindOf(value) === 'json') text[key] = JSON.stringify(value, null, 2);
    }
    jsonText.value = text;
    const lines: Record<string, string> = {};
    for (const f of specs.value) {
      if (f.kind !== 'string-list') continue;
      const value = getPath(data.value, f.key);
      lines[f.key] = Array.isArray(value)
        ? value.map((v: any) => String(v)).join('\n')
        : String(value ?? '');
    }
    listText.value = lines;
  } catch {
    data.value = {};
  } finally {
    loading.value = false;
  }
}

async function save() {
  saving.value = true;
  try {
    const payload: Record<string, any> = { ...data.value };
    // string-list 字段必须写回 string[]（不能是用户输入的裸文本）。
    for (const f of specs.value) {
      if (f.kind !== 'string-list') continue;
      if (!(f.key in listText.value)) continue;
      setPath(payload, f.key, parseStringList(listText.value[f.key]));
    }
    for (const [key, text] of Object.entries(jsonText.value)) {
      try {
        payload[key] = JSON.parse(text || 'null');
      } catch {
        ElMessage.error(`字段 ${key} 不是合法 JSON`);
        return;
      }
    }
    await updateSystemConfig(props.uid, {
      metadata: { uid: props.uid },
      spec: { ...rawSpec, data: payload },
    } as any);
    ElMessage.success('已保存');
    await load();
  } catch (error: any) {
    ElMessage.error(error?.message ?? '保存失败');
  } finally {
    saving.value = false;
  }
}

onMounted(load);

defineExpose({ reload: load });
</script>

<template>
  <div v-loading="loading" class="cfg-block">
    <div v-if="label" class="cfg-sub">{{ label }}</div>
    <!--
      字段标签用 Element Plus 的 el-form-item（原版每个配置组件都是 kb-form +
      el-form-item，现网采集到的就是 authTimeSalt / jwtTokenPublicKey / jwtTokenPrivateKey
      这样的 el-form-item 标签）。
      标签文案现在走 fieldSpecs.ts（原版中文标签），不再直接拿后端键名当标签。
    -->
    <el-form class="cfg-form" :label-width="labelWidth" @submit.prevent>
      <template v-for="(f, idx) in specs" :key="f.key">
        <div
          v-if="f.section && f.section !== specs[idx - 1]?.section"
          class="cfg-section"
        >
          {{ f.section }}
        </div>
        <el-form-item :label="f.label">
          <div class="cfg-control">
            <el-switch
              v-if="f.kind === 'bool'"
              :model-value="getPath(data, f.key)"
              @update:model-value="(v: any) => setPath(data, f.key, v)"
            />
            <el-input-number
              v-else-if="f.kind === 'number'"
              :controls="false"
              :model-value="getPath(data, f.key)"
              size="small"
              @update:model-value="(v: any) => setPath(data, f.key, v)"
            />
            <el-select
              v-else-if="f.kind === 'select'"
              :model-value="getPath(data, f.key)"
              size="small"
              @update:model-value="(v: any) => setPath(data, f.key, v)"
            >
              <el-option
                v-for="opt in f.options ?? []"
                :key="String(opt.value)"
                :label="opt.label"
                :value="opt.value"
              />
            </el-select>
            <el-input
              v-else-if="f.kind === 'string-list'"
              v-model="listText[f.key]"
              :placeholder="f.placeholder"
              :autosize="{ minRows: 2, maxRows: 8 }"
              size="small"
              type="textarea"
            />
            <el-input
              v-else
              :model-value="getPath(data, f.key)"
              :placeholder="f.placeholder"
              size="small"
              @update:model-value="(v: any) => setPath(data, f.key, v)"
            />
          </div>
        </el-form-item>
      </template>

      <!-- 规格表外的字段（后端新增）：仍用原键名当标签。 -->
      <el-form-item v-for="f in extraFields" :key="f.key" :label="f.key">
        <div class="cfg-control">
          <el-switch v-if="f.kind === 'bool'" v-model="data[f.key]" />
          <el-input-number
            v-else-if="f.kind === 'number'"
            v-model="data[f.key]"
            :controls="false"
            size="small"
          />
          <el-input
            v-else-if="f.kind === 'string'"
            v-model="data[f.key]"
            size="small"
            type="textarea"
            :autosize="{ minRows: 1, maxRows: 4 }"
          />
          <el-input
            v-else
            v-model="jsonText[f.key]"
            size="small"
            type="textarea"
            :autosize="{ minRows: 2, maxRows: 10 }"
            spellcheck="false"
          />
        </div>
      </el-form-item>
    </el-form>
    <div class="cfg-foot">
      <el-button size="small" type="primary" :loading="saving" @click="save">
        保存
      </el-button>
      <el-button size="small" @click="load">重新读取</el-button>
    </div>
  </div>
</template>

<style scoped>
.cfg-block {
  padding: 4px 0 12px;
}

.cfg-sub {
  margin: 6px 0;
  font-weight: 600;
}

/* 原版的分区块标题（各页签内的分组）。 */
.cfg-section {
  margin: 18px 0 10px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.cfg-form :deep(.el-form-item__label) {
  font-size: 12px;
}

.cfg-form :deep(.el-form-item) {
  margin-bottom: 8px;
}

.cfg-control {
  flex: 1;
  max-width: 640px;
}

.cfg-foot {
  display: flex;
  gap: 8px;
  padding-top: 8px;
}
</style>
