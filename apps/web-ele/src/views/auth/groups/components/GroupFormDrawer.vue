<script setup lang="ts">
/**
 * 新增用户组抽屉（对齐原版 auth/groups 的「新增用户组」）。
 *
 * 原版实测（43 环境 v4.3.7.1，2026-12-08）：
 *   · 弹层是 el-drawer，标题「新增用户组」，字段 = ID / 名称 / 描述，底部「取消 / 确认」；
 *   · 提交体 `POST /api/auth.kuboard.cn/v4/group`：
 *     `{apiVersion, kind:"KuboardGroup", metadata:{name, uid:""}, spec:{description}, status:{status:"enabled"}}`
 *     —— 界面上的 **ID 不进请求体**（服务端 authNextUid() 生成），名称→metadata.name，描述→spec.description；
 *   · 响应 `{code:200, data:"<uid>"}`，前端随即跳到 /auth/groups/<uid> 详情页。
 *
 * 修的是 ISSUE-131：此前「新增用户组」只弹一句「新增用户组表单待接入」。
 */
import { computed, reactive, ref, watch } from 'vue';

import { ElMessage } from '#/adapter/element-plus';
import { createUserGroup } from '#/api/core/auth';

defineOptions({ name: 'GroupFormDrawer' });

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
  spec: { description: '' },
});

const rules = {
  'metadata.name': [{ message: '请填写用户组名称', required: true }],
};

watch(visible, (open) => {
  if (!open) {
    return;
  }
  form.metadata = { name: '', uid: '' };
  form.spec = { description: '' };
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
      kind: 'KuboardGroup',
      metadata: { name: form.metadata.name, uid: '' },
      spec: { description: form.spec.description ?? '' },
      status: { status: 'enabled' },
    };
    // createUserGroup 的类型标的是列表实体，实际响应是 `{code:200, data:"<uid>"}`
    // （facade 已拆信封）⇒ 这里按原版取 uid 字符串。
    const uid: any = await createUserGroup(body);
    ElMessage.success('新增用户组成功！');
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
  <el-drawer v-model="visible" destroy-on-close size="600px" title="新增用户组">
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
          placeholder="请填写用户组名称"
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
    </el-form>
  </el-drawer>
</template>
