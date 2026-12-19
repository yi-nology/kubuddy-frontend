<script setup lang="ts">
/**
 * 新增 / 编辑角色抽屉（对齐原版 auth/roles）。
 *
 * 原版实测（官方镜像 v4.3.7.2 活体 + v4.3.7.1 产物）：
 *   · 新增态字段 = ID / 名称 / 描述 / 作用域类型，底部「取消 / 确认」；
 *   · **编辑态是抽屉**（行内「编辑」打开抽屉，URL 不变）——
 *     复刻此前点「编辑」直接跳详情页 ⇒ 交互形态不同，本批对齐；
 *   · 编辑态字段 = ID(=uid) / 名称 / 描述 / 作用域类型 / 创建时间 / updateTime；
 *     最后一行标签在原版产物里就是**未翻译的 updateTime**（1:1 保留）。
 *   · 提交体：新增 POST /v4/role，编辑 PUT /v4/role/{uid}。
 */
import { computed, reactive, ref, watch } from 'vue';

import { ElMessage } from '#/adapter/element-plus';
import { createRole, getRole, updateRole } from '#/api/core/auth';
import { formatDisplayDateTime } from '#/utils/date-format';

defineOptions({ name: 'RoleFormDrawer' });

const props = defineProps<{
  modelValue: boolean;
  /** 编辑态的角色 uid（给了就是编辑态）。 */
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
  spec: { description: '', scopeType: 'kuboard' },
  meta: { createTime: '', updateTime: '' },
});

const isEdit = computed(() => Boolean(props.uid));
const title = computed(() => (isEdit.value ? '编辑角色' : '新增角色'));

const rules = {
  'metadata.name': [{ message: '请填写角色名称', required: true }],
  'spec.description': [{ message: '请填写描述', required: true }],
  'spec.scopeType': [{ message: '请选择作用域类型', required: true }],
};

watch(visible, async (open) => {
  if (!open) {
    return;
  }
  formRef.value?.clearValidate?.();
  if (!props.uid) {
    form.metadata = { name: '', uid: '' };
    form.spec = { description: '', scopeType: 'kuboard' };
    form.meta = { createTime: '', updateTime: '' };
    return;
  }
  loading.value = true;
  try {
    const detail: any = await getRole(props.uid);
    form.metadata = {
      ...detail?.metadata,
      name: detail?.metadata?.name ?? '',
      uid: detail?.metadata?.uid ?? props.uid,
    };
    form.spec = {
      description: detail?.spec?.description ?? '',
      scopeType: detail?.spec?.scopeType ?? 'kuboard',
    };
    form.meta = {
      createTime: detail?.metadata?.createTime ?? '',
      updateTime: detail?.metadata?.updateTime ?? '',
    };
  } catch (error: any) {
    ElMessage.error(error?.message ?? '读取角色失败');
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
      kind: 'Role',
      metadata: { ...form.metadata },
      spec: {
        description: form.spec.description ?? '',
        scopeType: form.spec.scopeType,
      },
      status: { status: '' },
    };
    if (isEdit.value) {
      await updateRole(String(form.metadata.uid || props.uid), body);
      ElMessage.success('修改角色成功！');
      visible.value = false;
      emit('saved', String(form.metadata.uid || props.uid));
      return;
    }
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
          placeholder="请填写角色名称"
        />
      </el-form-item>
      <!--
        原版 30895 实测：角色抽屉里「描述」是**必填**，且是**单行 input**
        （el-form-item is-required；占位 `Please descripe the Role`）。
        复刻此前是选填多行 textarea ⇒ 对齐为必填单行。
      -->
      <el-form-item label="描述" prop="spec.description">
        <el-input
          v-model="form.spec.description"
          clearable
          placeholder="请填写描述"
        />
      </el-form-item>
      <el-form-item label="作用域类型" prop="spec.scopeType">
        <el-select v-model="form.spec.scopeType" style="width: 220px">
          <el-option label="KuBuddy" value="kuboard" />
          <el-option label="集群" value="cluster" />
        </el-select>
      </el-form-item>
      <template v-if="isEdit">
        <el-form-item label="创建时间">
          <span class="ro">{{
            formatDisplayDateTime(form.meta.createTime)
          }}</span>
        </el-form-item>
        <!-- 原版产物里这一行的标签就是未翻译的 updateTime（实测：编辑角色弹窗末行）⇒ 1:1 保留 -->
        <el-form-item label="updateTime">
          <span class="ro">{{
            formatDisplayDateTime(form.meta.updateTime)
          }}</span>
        </el-form-item>
      </template>
    </el-form>
  </el-drawer>
</template>
