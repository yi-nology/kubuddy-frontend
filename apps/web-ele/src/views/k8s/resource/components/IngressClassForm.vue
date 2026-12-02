<script setup lang="ts">
/**
 * IngressClass 表单（对齐上游 `IngressClassForm-BgDzmuDd.js`）。
 *
 * 上游字段与规则（逐字）：
 *   - 默认对象：`{apiVersion:'networking.k8s.io/v1', kind:'IngressClass',
 *      metadata:{name:'', annotations:{}}, spec:{controller:'', parameters:''}}`
 *   - metadata.name 必填 + DNS-1123 子域名：
 *     `/^[a-z0-9]([-a-z0-9]*[a-z0-9])?(\.[a-z0-9]([-a-z0-9]*[a-z0-9])?)*$/`
 *   - spec.controller 必填，用 `IngressClassControllerSelect`
 *     （el-select filterable + allow-create + default-first-option，
 *      选项来自 list-ingress-controllers）+ `IngressControllerInstallHint`
 *   - spec.parameters 可选，**JSON 对象**文本域（解析失败 ⇒ 校验报错）
 *   - 「设为默认 IngressClass」开关 ⇒ 写注解
 *     `ingressclass.kubernetes.io/is-default-class = "true"`；
 *     关掉时删该注解，注解为空则整块删掉（上游同款）
 *   - 挂载时取 preferredVersion（上游 `getPreferedApiGroupVersion(clusterId,'networking.k8s.io')`）
 *
 * 与上游的差异（实现细节，非语义）：上游用 `v-model` 双向同步对象；
 * 复刻端只用 expose 的 `getObject()/validate()`（父页提交时取），
 * 避免「父改子 / 子改父」的抖动。
 */
import { computed, onMounted, ref } from 'vue';

import { listIngressControllers } from '#/api/core/cluster-cache-ext';

import { fullApiVersion, resolveKindInfo } from '../helpers';
import IngressControllerInstallHint from './IngressControllerInstallHint.vue';

defineOptions({ name: 'IngressClassForm' });

const props = defineProps<{
  /** 集群 uid（取 preferredVersion 与控制器清单要用）。 */
  clusterId: string;
  /** 只读（编辑态的既有对象展示）。 */
  readOnly?: boolean;
}>();

/** 默认类注解键（上游 `C`）。 */
const DEFAULT_CLASS_ANNOTATION = 'ingressclass.kubernetes.io/is-default-class';

/** DNS-1123 子域名（上游同名正则）。 */
const DNS1123_SUBDOMAIN =
  /^[a-z0-9]([-a-z0-9]*[a-z0-9])?(\.[a-z0-9]([-a-z0-9]*[a-z0-9])?)*$/;

/** 表单模型（parameters 存 JSON **文本**，提交时再解析）。 */
const form = ref({
  apiVersion: 'networking.k8s.io/v1',
  kind: 'IngressClass',
  metadata: { annotations: {} as Record<string, string>, name: '' },
  spec: { controller: '', parameters: '' },
});

const formRef = ref();
const controllersLoading = ref(false);
const controllerOptions = ref<{ label: string; value: string }[]>([]);

/** 默认类开关（读写注解）。 */
const isDefaultClass = computed({
  get: () =>
    form.value.metadata.annotations?.[DEFAULT_CLASS_ANNOTATION] === 'true',
  set: (value: boolean) => {
    if (!form.value.metadata.annotations) {
      form.value.metadata.annotations = {};
    }
    if (value) {
      form.value.metadata.annotations[DEFAULT_CLASS_ANNOTATION] = 'true';
      return;
    }
    delete form.value.metadata.annotations[DEFAULT_CLASS_ANNOTATION];
    if (Object.keys(form.value.metadata.annotations).length === 0) {
      form.value.metadata.annotations = {};
    }
  },
});

/** 校验规则（对齐上游）。 */
const rules = {
  'metadata.name': [
    { message: '名称为必填项', required: true, trigger: 'blur' },
    {
      message: '必须符合 DNS-1123 子域名格式（例如 my-ingress-class）',
      pattern: DNS1123_SUBDOMAIN,
      trigger: 'blur',
    },
  ],
  'spec.controller': [
    { message: '控制器为必填项', required: true, trigger: 'blur' },
  ],
  'spec.parameters': [
    {
      trigger: 'blur',
      validator: (
        _rule: unknown,
        value: string,
        callback: (e?: Error) => void,
      ) => {
        if (!value || value.trim() === '') {
          callback();
          return;
        }
        try {
          const parsed = JSON.parse(value);
          if (
            typeof parsed !== 'object' ||
            parsed === null ||
            Array.isArray(parsed)
          ) {
            callback(new Error('必须是一个合法的 JSON 对象'));
            return;
          }
          callback();
        } catch {
          callback(new Error('必须是一个合法的 JSON 对象'));
        }
      },
    },
  ],
};

/** 取控制器清单（上游 IngressClassControllerSelect 的挂载逻辑）。 */
async function loadControllers() {
  controllersLoading.value = true;
  try {
    const res = await listIngressControllers();
    const list = Array.isArray(res?.controllers) ? res.controllers : [];
    controllerOptions.value = list.map((item) => ({
      label: item.displayName || item.controllerName,
      value: item.controllerName,
    }));
  } catch {
    // 上游：console.warn 后留空，允许手输
    controllerOptions.value = [];
  } finally {
    controllersLoading.value = false;
  }
}

/** 取该集群 IngressClass 的首选 apiVersion（上游挂载逻辑）。 */
async function loadPreferredApiVersion() {
  if (!props.clusterId) return;
  const info = await resolveKindInfo(
    props.clusterId,
    'networking.k8s.io',
    'ingressclasses',
  );
  if (!info?.apiVersion) return;
  form.value.apiVersion = fullApiVersion(info, 'networking.k8s.io', 'v1');
}

/**
 * 组装对象（提交用）。
 *
 * 语义对齐上游「同步到 modelValue」那段：annotations 为空不出现、
 * parameters 为空不出现、parameters 用 JSON.parse 的结果。
 */
function getObject(): Record<string, any> {
  const annotations = Object.fromEntries(
    Object.entries(form.value.metadata.annotations ?? {}).filter(
      ([, value]) => value !== undefined && value !== null && value !== '',
    ),
  );
  const object: Record<string, any> = {
    apiVersion: form.value.apiVersion,
    kind: form.value.kind,
    metadata: {
      name: form.value.metadata.name.trim(),
      ...(Object.keys(annotations).length > 0 ? { annotations } : {}),
    },
    spec: { controller: form.value.spec.controller },
  };
  const parameters = form.value.spec.parameters?.trim() ?? '';
  if (parameters !== '') {
    object.spec.parameters = JSON.parse(parameters);
  }
  return object;
}

/** 校验（父页提交前调用）。 */
async function validate(): Promise<boolean> {
  if (!formRef.value) return false;
  try {
    await formRef.value.validate();
    return true;
  } catch {
    return false;
  }
}

onMounted(() => {
  loadControllers();
  loadPreferredApiVersion();
});

defineExpose({ getObject, validate });
</script>

<template>
  <el-form
    ref="formRef"
    class="ingress-class-form"
    :model="form"
    label-position="left"
    label-width="140px"
    :rules="rules"
  >
    <el-form-item label="名称" prop="metadata.name" required>
      <el-input
        v-model="form.metadata.name"
        :disabled="readOnly"
        placeholder="名称"
      />
    </el-form-item>
    <el-form-item label="控制器" prop="spec.controller" required>
      <div class="controller-field">
        <el-select
          v-model="form.spec.controller"
          allow-create
          class="controller-select"
          default-first-option
          :disabled="readOnly"
          filterable
          :loading="controllersLoading"
          placeholder="选择或输入控制器名称"
        >
          <el-option
            v-for="item in controllerOptions"
            :key="item.value"
            :label="item.label"
            :value="item.value"
          />
        </el-select>
        <div class="controller-hint">
          从可用的 Ingress Controller 中选择，也可以输入自定义的控制器名称
        </div>
        <IngressControllerInstallHint
          :cluster-id="clusterId"
          :controller-name="form.spec.controller"
        />
      </div>
    </el-form-item>
    <el-form-item label="参数 (JSON)" prop="spec.parameters">
      <el-input
        v-model="form.spec.parameters"
        class="mono"
        :disabled="readOnly"
        placeholder="可选 JSON 对象"
        :rows="3"
        type="textarea"
      />
    </el-form-item>
    <el-form-item label="设为默认 IngressClass">
      <el-switch v-model="isDefaultClass" :disabled="readOnly" />
      <div class="default-class-hint">
        启用后，将向此 IngressClass 添加注解 “{{
          DEFAULT_CLASS_ANNOTATION
        }}=true”。未指定 className 的 Ingress 将默认使用此类。
      </div>
    </el-form-item>
  </el-form>
</template>

<style scoped>
.ingress-class-form {
  max-width: 860px;
}

.controller-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  width: 100%;
}

.controller-select {
  width: 100%;
  font-family: monospace;
}

.controller-hint,
.default-class-hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.mono {
  font-family: monospace;
}
</style>
