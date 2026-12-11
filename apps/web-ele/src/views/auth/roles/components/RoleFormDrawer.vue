<script setup lang="ts">
/**
 * 新增角色抽屉（对齐原版 auth/roles 的「新增角色」）。
 *
 * 原版实测（43 环境 v4.3.7.1，2026-12-08）：
 *   · 字段 = ID / 名称 / 描述 / 作用域类型（下拉，默认 Kuboard），底部「取消 / 确认」；
 *   · 提交体 `POST /api/auth.kuboard.cn/v4/role`：
 *     `{apiVersion, kind:"Role", metadata:{name, uid:""}, spec:{description, scopeType:"kuboard"}, status:{status:""}}`
 *     —— 同样 ID 不进请求体；
 *   · 响应 `{code:200, data:"<uid>"}`，前端跳到 /auth/roles/<uid>。
 *
 * 修的是 ISSUE-131：此前「新增角色」只弹一句「新增角色表单待接入」。
 */
import { computed, reactive, ref, watch } from 'vue';

import { ElMessage } from '#/adapter/element-plus';
import { createRole } from '#/api/core/auth';

defineOptions({ name: 'RoleFormDrawer' });

const props = defineProps<{ modelValue: boolean }>();
const emit = defineEmits<{
  saved: [uid: string];
  'update:modelValue': [value: boolean];
}>();

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
});

const submitting = ref(false);
const formRef = ref<any>();
const form = reactive<any>({
  metadata: { name: '', uid: '' },
  spec: { description: '', scopeType: 'kuboard' },
});

const rules = {
  'metadata.name': [{ message: '请填写角色名称', required: true }],
  'spec.scopeType': [{ message: '请选择作用域类型', required: true }],
};

watch(visible, (open) => {
  if (!open) {
    return;
  }
  form.metadata = { name: '', uid: '' };
  form.spec = { description: '', scopeType: 'kuboard' };
  formRef.value?.clearValidate?.();
});

async function submit() {
  const instance = formRef.value;
  if (!instance) {
    return;
  }
  try {
    await instance.validate();
  } catch {
    return;
  }
  submitting.value = true;
  try {
    const body = {
      apiVersion: 'auth.kuboard.cn/v4',
      kind: 'Role',
      metadata: { name: form.metadata.name, uid: '' },
      spec: {
        description: form.spec.description ?? '',
        scopeType: form.spec.scopeType,
      },
      status: { status: '' },
    };
    const uid: any = await createRole(body);
    ElMessage.success('新增角色成功！');
    visible.value = false;
    emit('saved', String(uid ?? ''));
  } catch (error: any) {
    ElMessage.error(error?.message ?? '保存失败');
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <el-drawer v-model="visible" destroy-on-close size="600px" title="新增角色">
    <template #footer>
      <el-button @click="visible = false">取 消</el-button>
      <el-button :loading="submitting" type="primary" @click="submit">
        确 定
      </el-button>
    </template>

    <el-form
      ref="formRef"
      label-suffix=" :"
      label-width="150px"
      :model="form"
      :rules="rules"
      @submit.prevent
    >
      <el-form-item label="编号">
        <el-input disabled placeholder="自动生成 UID" />
      </el-form-item>
      <el-form-item label="名称" prop="metadata.name">
        <el-input
          v-model="form.metadata.name"
          clearable
          placeholder="请填写角色名称"
        />
      </el-form-item>
      <el-form-item label="描述">
        <el-input
          v-model="form.spec.description"
          clearable
          placeholder="请填写描述"
          :rows="3"
          type="textarea"
        />
      </el-form-item>
      <el-form-item label="作用域类型" prop="spec.scopeType">
        <el-select v-model="form.spec.scopeType" style="width: 220px">
          <el-option label="KuBuddy" value="kuboard" />
          <el-option label="集群" value="cluster" />
        </el-select>
      </el-form-item>
    </el-form>
  </el-drawer>
</template>
