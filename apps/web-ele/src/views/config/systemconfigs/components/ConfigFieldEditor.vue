<script setup lang="ts">
/**
 * 系统配置字段编辑器（按 spec.data 的字段类型生成控件）。
 *
 * 上游口径：PUT /api/config.kuboard.cn/v4/system-config/{uid} 是**整体替换 spec.data**
 * ⇒ 本组件「读出整份 → 改本块字段 → 整份写回」，不认识的字段原样带回。
 *
 * 为什么不做成表单组件逐一手写：ConfigClusterSync 有 40+ 字段、ConfigLogin 27 个，
 * 逐一手写既易漂移又无判据可守；这里按类型分派（bool→开关 / number→数字框 /
 * string→输入框 / array、object→JSON 文本框），字段名直接用后端字段名，
 * 不臆造中文文案。
 */
import { onMounted, ref } from 'vue';

import { ElMessage } from '#/adapter/element-plus';
import { getSystemConfig, updateSystemConfig } from '#/api/core/system-config';

defineOptions({ name: 'ConfigFieldEditor' });

const props = withDefaults(
  defineProps<{
    /** 子块标题（一个分区可能含多个配置项）。 */
    label?: string;
    /** 配置项 uid。 */
    uid: string;
  }>(),
  { label: '' },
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

const fields = ref<{ key: string; kind: FieldKind }[]>([]);
/** JSON 类字段的文本缓冲（避免每次输入都重建对象）。 */
const jsonText = ref<Record<string, string>>({});

async function load() {
  loading.value = true;
  try {
    const res: any = await getSystemConfig<Record<string, any>>(props.uid);
    rawSpec = (res?.spec ?? {}) as Record<string, any>;
    data.value = { ...res?.spec?.data };
    fields.value = Object.keys(data.value).map((key) => ({
      key,
      kind: kindOf(data.value[key]),
    }));
    const text: Record<string, string> = {};
    for (const f of fields.value) {
      if (f.kind === 'json')
        text[f.key] = JSON.stringify(data.value[f.key], null, 2);
    }
    jsonText.value = text;
  } catch {
    data.value = {};
    fields.value = [];
  } finally {
    loading.value = false;
  }
}

async function save() {
  saving.value = true;
  try {
    const payload: Record<string, any> = { ...data.value };
    for (const f of fields.value) {
      if (f.kind !== 'json') continue;
      try {
        payload[f.key] = JSON.parse(jsonText.value[f.key] || 'null');
      } catch {
        ElMessage.error(`字段 ${f.key} 不是合法 JSON`);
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
      el-form-item，20 环境实测系统设置页 formLabels 采到的就是
      authTimeSalt / jwtTokenPublicKey / jwtTokenPrivateKey 这样的 el-form-item 标签）。
      旧实现是 <label class="cfg-label">，指纹口径（只采 .el-form-item__label）会判成「缺标签」。
    -->
    <el-form class="cfg-form" label-width="300px" @submit.prevent>
      <el-form-item v-for="f in fields" :key="f.key" :label="f.key">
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

/* 标签宽度由 el-form 的 label-width=300px 承担（原版同款）。 */
.cfg-form :deep(.el-form-item__label) {
  font-family: monospace;
  font-size: 12px;
  word-break: break-all;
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
