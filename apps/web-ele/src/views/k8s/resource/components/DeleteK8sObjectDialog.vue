<script setup lang="ts">
/**
 * 删除 K8s 对象（对齐原版 HandleDeleteDialog）。
 *
 * 原版真相源（kuboard v4.3.7.1 bundle，index-BKoGh5c-.js）：
 *  · 标题「删除 K8S 对象」+ 提示「请确认是否删除这个 Kubernetes 对象」；
 *  · 身份块：Api Version / Resource / 所属集群ID / 所属集群名称 / 所属名称空间 / 对象名称；
 *  · 二次确认：输入对象名（为空提示「请输入要删除对象的名称」，不匹配提示「输入内容必须为 <name>」）；
 *  · GracePeriod（数字，min 0、step 30，>0 时后缀「秒」，否则 N/A；label 在 bundle 里是**硬编码英文** GracePeriod）；
 *  · 波及策略：可清空，占位「请选择波及策略，如不设置，则由 metadata.finalizer 确定」，取值 Background/Foreground/Orphan；
 *  · 提交把两个值放进 **query**（不是请求体）：`params = {...params, propagationPolicy, gracePeriodSeconds}`。
 */
import type { PropagationPolicy } from '../detailHelpers';

import { computed, ref, watch } from 'vue';

import { ElMessage } from '#/adapter/element-plus';
import { k8sDeleteObjectPath } from '#/api/core/k8s';

import { deleteOptionsQuery, PROPAGATION_POLICIES } from '../detailHelpers';

defineOptions({ name: 'DeleteK8sObjectDialog' });

const props = defineProps<{
  /** 对象自身的 apiVersion（core 组是纯版本号）。 */
  apiVersion: string;
  /** 所属集群 id。 */
  clusterId: string;
  /** 所属集群名称（展示用）。 */
  clusterName: string;
  /** 对象的 apiserver 路径（不含 /k8s-api 前缀）。 */
  objectPath: string;
  /** 对象名（二次确认要比对的名字）。 */
  objectName: string;
  /** 所属名称空间（集群级资源为空）。 */
  namespace: string;
  /** 复数 resource 名（展示用）。 */
  resource: string;
  modelValue: boolean;
}>();

const emit = defineEmits<{
  deleted: [];
  'update:modelValue': [boolean];
}>();

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
});

const submitting = ref(false);
const nameInput = ref('');
const gracePeriodSeconds = ref(0);
const propagationPolicy = ref<'' | PropagationPolicy>('');

watch(visible, (open) => {
  if (!open) return;
  nameInput.value = '';
  gracePeriodSeconds.value = 0;
  propagationPolicy.value = '';
});

/** 名称对不上就不让提交（与原版表单校验同口径）。 */
const nameMatched = computed(() => nameInput.value === props.objectName);

const policyPlaceholder =
  '请选择波及策略，如不设置，则由 metadata.finalizer 确定';

async function submit() {
  if (!nameMatched.value) {
    ElMessage.warning('输入内容必须为 ' + props.objectName);
    return;
  }
  if (!props.objectPath) {
    ElMessage.error('对象路径不完整，无法删除');
    return;
  }
  submitting.value = true;
  try {
    await k8sDeleteObjectPath(
      props.clusterId,
      props.objectPath,
      deleteOptionsQuery({
        gracePeriodSeconds: gracePeriodSeconds.value,
        propagationPolicy: propagationPolicy.value,
      }),
    );
    ElMessage.success('删除对象成功');
    visible.value = false;
    emit('deleted');
  } catch (error: any) {
    ElMessage.error(error?.message ?? '删除失败');
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <el-dialog v-model="visible" :title="'删除 K8S 对象'" width="640px">
    <el-alert
      :closable="false"
      show-icon
      title="请确认是否删除这个 Kubernetes 对象"
      type="warning"
    />
    <el-descriptions class="identity" :column="2" border>
      <el-descriptions-item label="Api Version">
        {{ apiVersion }}
      </el-descriptions-item>
      <el-descriptions-item label="Resource">{{
        resource
      }}</el-descriptions-item>
      <el-descriptions-item label="所属集群ID">
        {{ clusterId }}
      </el-descriptions-item>
      <el-descriptions-item label="所属集群名称">
        {{ clusterName }}
      </el-descriptions-item>
      <el-descriptions-item label="所属名称空间">
        {{ namespace || '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="对象名称">
        {{ objectName }}
      </el-descriptions-item>
    </el-descriptions>
    <el-form class="confirm" label-width="120px">
      <el-form-item label="请输入对象名称">
        <el-input
          v-model="nameInput"
          :placeholder="objectName"
          data-testid="delete-confirm-name"
        />
      </el-form-item>
      <el-form-item label="GracePeriod">
        <el-input-number v-model="gracePeriodSeconds" :min="0" :step="30" />
        <span v-if="gracePeriodSeconds > 0" class="unit">秒</span>
        <span v-else class="unit">N/A</span>
      </el-form-item>
      <el-form-item label="波及策略">
        <el-select
          v-model="propagationPolicy"
          clearable
          :placeholder="policyPlaceholder"
          style="width: 100%"
        >
          <el-option
            v-for="policy in PROPAGATION_POLICIES"
            :key="policy"
            :label="policy"
            :value="policy"
          />
        </el-select>
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="visible = false">取消</el-button>
      <el-button
        :disabled="!nameMatched || submitting"
        :loading="submitting"
        data-testid="delete-confirm"
        type="danger"
        @click="submit"
      >
        删除
      </el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.identity {
  margin-top: 12px;
}

.confirm {
  margin-top: 8px;
}

.unit {
  margin-left: 12px;
  color: var(--el-text-color-secondary);
}
</style>
