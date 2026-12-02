<script setup lang="ts">
/**
 * 编辑「用户-用户组绑定」（对应 \`PUT /api/auth.kuboard.cn/v4/user-group/{uid}\`）。
 *
 * 这是 ISSUE-122 第 ⑨ 组里的 \`auth/user-group/{uid} PUT\`：
 * 后端有、原版前端会调（用户详情/用户组详情的绑定表「编辑」）、复刻端此前**零入口**。
 *
 * ⚠️ body 形状很容易写错：后端 \`authCheckUserGroupBody\`（\`auth.go:878+\`）要求的是
 * **扁平的 KuboardUserGroup 绑定对象**，12 个 @NotNull 字段全在前端行对象上：
 * \`id / kbUserSource / kbUserId / kbGroupId / status / createTime / updateTime /
 *   expiryDate / username / groupName / userStatus / groupStatus\`
 * ⇒ 必须**整条回写**（只发 status/expiryDate 会被 Bean 校验打成 400）。
 *
 * 另外它用 \`resourceVersion\` 做乐观锁（\`authVersionedUpdate\`），列表行里带的就是
 * 最新值 ⇒ 直接从行对象里取。
 */
import { computed, reactive, ref, watch } from 'vue';

import { ElMessage } from '#/adapter/element-plus';
import { updateUserGroupBinding } from '#/api/core/auth';
import { formatJacksonDate, parseJacksonDate } from '#/utils/date-format';

defineOptions({ name: 'UserGroupBindingDialog' });

const props = defineProps<{
  modelValue: boolean;
  /** 绑定行（来自 listUserGroupBindings 的 list 元素）。 */
  row?: any;
}>();

const emit = defineEmits<{
  saved: [];
  'update:modelValue': [value: boolean];
}>();

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
});

const submitting = ref(false);
const form = reactive<{ expiryDate: Date | null; status: string }>({
  expiryDate: null,
  status: 'enabled',
});

watch(visible, (open) => {
  if (!open) {
    return;
  }
  form.status = props.row?.status === 'disabled' ? 'disabled' : 'enabled';
  form.expiryDate = parseJacksonDate(props.row?.expiryDate);
});

async function submit() {
  const row = props.row;
  if (!row?.id) {
    ElMessage.warning('缺少绑定 id，无法保存');
    return;
  }
  submitting.value = true;
  try {
    const body = {
      ...row,
      expiryDate: form.expiryDate
        ? formatJacksonDate(form.expiryDate)
        : row?.expiryDate,
      status: form.status,
    };
    // 绑定表专用端点（/user-group/{uid}），不是用户组 CRUD 的 /group/{uid}
    await updateUserGroupBinding(String(row.id), body);
    ElMessage.success('保存成功');
    visible.value = false;
    emit('saved');
  } catch (error: any) {
    ElMessage.error(error?.message ?? '保存失败');
  } finally {
    submitting.value = false;
  }
}

function dash(v: unknown): string {
  return v === undefined || v === null || v === '' ? '--' : String(v);
}
</script>

<template>
  <el-dialog
    v-model="visible"
    :close-on-click-modal="false"
    title="编辑用户-用户组绑定"
    width="520px"
  >
    <template #footer>
      <el-button @click="visible = false">取 消</el-button>
      <el-button :loading="submitting" type="primary" @click="submit">
        确 定
      </el-button>
    </template>

    <el-descriptions :column="1" border size="small">
      <el-descriptions-item label="编号">
        {{ dash(row?.id) }}
      </el-descriptions-item>
      <el-descriptions-item label="用户组">
        {{ dash(row?.groupName || row?.kbGroupId) }}
      </el-descriptions-item>
      <el-descriptions-item label="用户">
        {{ dash(row?.username || row?.kbUserId) }}
      </el-descriptions-item>
    </el-descriptions>

    <el-form class="form" label-width="100px" :model="form" @submit.prevent>
      <el-form-item label="状态">
        <el-switch
          v-model="form.status"
          active-value="enabled"
          inactive-value="disabled"
        />
      </el-form-item>
      <el-form-item label="有效期">
        <el-date-picker
          v-model="form.expiryDate"
          format="YYYY-MM-DD HH:mm:ss"
          placeholder="请选择有效期"
          type="datetime"
        />
      </el-form-item>
    </el-form>
  </el-dialog>
</template>

<style scoped lang="scss">
.form {
  margin-top: 12px;
}
</style>
