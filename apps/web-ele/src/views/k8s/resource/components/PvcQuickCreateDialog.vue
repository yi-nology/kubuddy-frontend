<script lang="ts" setup>
/**
 * 「新增存储卷声明」快捷对话框 —— 对齐原版数据卷编辑里 KbSelectPvc 的 quick-create。
 *
 * 表单：名称 / 存储类 / 访问模式 / 需求容量；创建后刷新 PVC 候选并回填当前数据卷。
 */
import type { PvcInput } from '../createForms';

import { ref, watch } from 'vue';

import { ElMessage } from '#/adapter/element-plus';
import { requestClient } from '#/api/request';

import { buildPvcObject, validatePvc } from '../createForms';

const props = defineProps<{
  clusterId: string;
  modelValue: boolean;
  namespace: string;
  storageClasses: string[];
}>();

const emit = defineEmits<{
  created: [name: string];
  'update:modelValue': [value: boolean];
}>();

const form = ref<PvcInput>({
  accessModes: ['ReadWriteOnce'],
  name: '',
  storage: '',
  storageClassName: '',
});
const saving = ref(false);

function close() {
  emit('update:modelValue', false);
}

watch(
  () => props.modelValue,
  (open) => {
    if (open) {
      form.value = {
        accessModes: ['ReadWriteOnce'],
        name: '',
        storage: '',
        storageClassName: props.storageClasses[0] ?? '',
      };
    }
  },
);

async function submit() {
  const error = validatePvc(form.value);
  if (error) {
    ElMessage.warning(error);
    return;
  }
  if (!props.clusterId || !props.namespace) {
    ElMessage.warning('缺少集群或名称空间');
    return;
  }
  saving.value = true;
  try {
    await requestClient.post<any>(
      `/k8s-api/${props.clusterId}/api/v1/namespaces/${props.namespace}/persistentvolumeclaims`,
      buildPvcObject(form.value, props.namespace),
    );
    ElMessage.success('创建成功');
    emit('created', form.value.name.trim());
    close();
  } catch (error_: any) {
    ElMessage.error(error_?.message ?? '创建失败');
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <el-dialog
    :model-value="modelValue"
    :close-on-click-modal="false"
    title="创建存储卷声明"
    width="560px"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <el-form label-position="left" label-width="96px">
      <el-form-item label="名称空间">
        <span class="wcf-mono">{{ namespace }}</span>
      </el-form-item>
      <el-form-item label="名称" required>
        <el-input
          v-model="form.name"
          class="wcf-mono-input"
          placeholder="存储卷声明名称"
        />
      </el-form-item>
      <el-form-item label="存储类">
        <el-select
          v-model="form.storageClassName"
          filterable
          placeholder="请选择存储类"
        >
          <el-option
            v-for="storageClass in storageClasses"
            :key="storageClass"
            :label="storageClass"
            :value="storageClass"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="访问模式" required>
        <el-select
          v-model="form.accessModes"
          multiple
          placeholder="请选择访问模式"
        >
          <el-option label="只能被单节点读写" value="ReadWriteOnce" />
          <el-option label="可被多节点只读" value="ReadOnlyMany" />
          <el-option label="可被多节点读写" value="ReadWriteMany" />
          <el-option label="被单个容器组读写" value="ReadWriteOncePod" />
        </el-select>
      </el-form-item>
      <el-form-item label="需求容量" required>
        <el-input
          v-model="form.storage"
          class="wcf-mono-input"
          placeholder="例如：2Gi、2000Mi"
        />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="close">取消</el-button>
      <el-button :loading="saving" type="primary" @click="submit">
        确认
      </el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.wcf-mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}

.wcf-mono-input :deep(input) {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
</style>
