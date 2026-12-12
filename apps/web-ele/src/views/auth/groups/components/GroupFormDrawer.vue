<script setup lang="ts">
/**
 * 新增 / 编辑用户组抽屉（对齐原版 auth/groups）。
 *
 * 原版实测（官方镜像 v4.3.7.2 活体 + v4.3.7.1 产物）：
 *   · 新增态字段 = ID / 名称 / 描述，底部「取消 / 确认」；
 *   · **编辑态是抽屉**（行内「编辑」打开抽屉，URL 不变）——
 *     复刻此前点「编辑」直接跳详情页 ⇒ 交互形态不同，本批对齐；
 *   · 编辑态字段 = ID(=uid) / 名称 / 描述 / 状态(开关) / 创建时间 / 更新时间；
 *   · 提交体：新增 POST /v4/group，编辑 PUT /v4/group/{uid}。
 */
import { computed, reactive, ref, watch } from 'vue';

import { ElMessage } from '#/adapter/element-plus';
import {
  createUserGroup,
  getUserGroup,
  updateUserGroup,
} from '#/api/core/auth';
import { formatDisplayDateTime } from '#/utils/date-format';

defineOptions({ name: 'GroupFormDrawer' });

const props = defineProps<{
  modelValue: boolean;
  /** 编辑态的用户组 uid（给了就是编辑态）。 */
  uid?: string;
}>();

const emit = defineEmits<{
  saved: [uid: string];
  'update:modelValue': [value: boolean];
}>();

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
});

const submitting = ref(false);
const loading = ref(false);
const formRef = ref<any>();

const form = reactive<any>({
  metadata: { name: '', uid: '' },
  spec: { description: '' },
  status: { status: 'enabled' },
  meta: { createTime: '', updateTime: '' },
});

const isEdit = computed(() => Boolean(props.uid));
const title = computed(() => (isEdit.value ? '编辑用户组' : '新增用户组'));

const rules = {
  'metadata.name': [{ message: '请填写用户组名称', required: true }],
};

watch(visible, async (open) => {
  if (!open) {
    return;
  }
  formRef.value?.clearValidate?.();
  if (!props.uid) {
    form.metadata = { name: '', uid: '' };
    form.spec = { description: '' };
    form.status = { status: 'enabled' };
    form.meta = { createTime: '', updateTime: '' };
    return;
  }
  loading.value = true;
  try {
    const detail: any = await getUserGroup(props.uid);
    form.metadata = {
      ...detail?.metadata,
      name: detail?.metadata?.name ?? '',
      uid: detail?.metadata?.uid ?? props.uid,
    };
    form.spec = { description: detail?.spec?.description ?? '' };
    form.status = { status: detail?.status?.status ?? 'enabled' };
    form.meta = {
      createTime: detail?.metadata?.createTime ?? '',
      updateTime: detail?.metadata?.updateTime ?? '',
    };
  } catch (error: any) {
    ElMessage.error(error?.message ?? '读取用户组失败');
    visible.value = false;
  } finally {
    loading.value = false;
  }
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
      metadata: { ...form.metadata },
      spec: { description: form.spec.description ?? '' },
      status: { status: form.status.status },
    };
    if (isEdit.value) {
      await updateUserGroup(String(form.metadata.uid || props.uid), body);
      ElMessage.success('修改用户组成功！');
      visible.value = false;
      emit('saved', String(form.metadata.uid || props.uid));
      return;
    }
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
  <el-drawer v-model="visible" destroy-on-close size="600px" :title="title">
    <template #footer>
      <el-button @click="visible = false">取消</el-button>
      <el-button :loading="submitting" type="primary" @click="submit">
        确认
      </el-button>
    </template>

    <el-form
      ref="formRef"
      label-width="150px"
      :model="form"
      :rules="rules"
      @submit.prevent
    >
      <el-form-item label="ID">
        <el-input
          v-model="form.metadata.uid"
          disabled
          :placeholder="isEdit ? '' : '自动生成 UID'"
        />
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
      <template v-if="isEdit">
        <el-form-item label="状态">
          <el-switch
            v-model="form.status.status"
            active-value="enabled"
            inactive-value="disabled"
          />
        </el-form-item>
        <el-form-item label="创建时间">
          <span class="ro">{{
            formatDisplayDateTime(form.meta.createTime)
          }}</span>
        </el-form-item>
        <el-form-item label="更新时间">
          <span class="ro">{{
            formatDisplayDateTime(form.meta.updateTime)
          }}</span>
        </el-form-item>
      </template>
    </el-form>
  </el-drawer>
</template>
