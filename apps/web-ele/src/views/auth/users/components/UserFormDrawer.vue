<script setup lang="ts">
/**
 * 新增 / 编辑用户抽屉（移植上游 \`UserDrawer.vue_vue_type_script_setup_true_name_UserDrawer_lang-*.js\`）。
 *
 * ⚠️ **这是既有缺陷的修复**：复刻端用户详情页的「编辑」按钮此前**没有处理函数**
 * （死按钮）。上游点它会开这个抽屉，走 \`createUser\` / \`updateUser\`。
 *
 * 上游语义：
 *   - 抽屉 size 600px、destroy-on-close，标题「新增用户」/「编辑用户」；
 *   - label-width 150px；
 *   - 字段：编号（始终 disabled，占位「自动生成 UID」）/ 用户名（必填，正则
 *     \`/[a-zA-Z][a-zA-Z0-9-_.][a-zA-Z0-9]+$/\`，**编辑态禁用**）/ 姓名（必填）/
 *     邮箱（必填 + 邮箱格式）/ 失效日期（必填）/ 仅编辑态：用户状态开关 ＋
 *     最近登录时间、密码尝试时间、尝试次数、创建时间、更新时间；
 *   - 提交体就是整条 \`KuboardUser\`（生成式 SDK 的 \`{kuboardUser}\` 包装由 façade 拆掉）。
 *
 * 后端契约：
 *   - \`POST /users\` ⇒ 返回新 uid；\`spec.password\` 不传则用默认口令 \`Kuboard123\`；
 *   - \`PUT /users/{uid}\` ⇒ 必须带 \`metadata.resourceVersion\`（缺了 500「空版本号」），
 *     且只写非 null 字段 ⇒ 没带的列保持原值；
 *   - 系统内置用户（uid 以 \`000000\` 开头）不接受状态与有效期修改（后端会忽略）。
 */
import { computed, reactive, ref, watch } from 'vue';

import { ElMessage } from '#/adapter/element-plus';
import { createUser, getUser, updateUser } from '#/api/core/auth';
import {
  formatDisplayDateTime,
  formatJacksonDate,
  parseJacksonDate,
} from '#/utils/date-format';

defineOptions({ name: 'UserFormDrawer' });

const props = defineProps<{
  isAdd: boolean;
  modelValue: boolean;
  /** 编辑态的用户 uid（打开时按它拉最新记录，拿 resourceVersion）。 */
  uid?: string;
  /** 用户来源（dao / oidc / webhook），GET 单条时要带。 */
  userSource?: string;
}>();

const emit = defineEmits<{
  saved: [uid: string, isAdd: boolean];
  'update:modelValue': [value: boolean];
}>();

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
});

const USERNAME_PATTERN = /^[a-zA-Z][a-zA-Z0-9\-_.][a-zA-Z0-9]+$/;

const loading = ref(false);
const submitting = ref(false);
const formRef = ref<any>();

const form = reactive<any>({
  metadata: { name: '', uid: '' },
  spec: { email: '', fullName: '', userExpiryDate: '' as any },
  status: { status: 'enabled' },
});

const title = computed(() => (props.isAdd ? '新增用户' : '编辑用户'));
const isEdit = computed(() => !props.isAdd && Boolean(form.metadata?.uid));

const rules = {
  'metadata.name': [
    { message: '请填写用户登录名', required: true },
    {
      message: '必须以字母开头和结尾，可以包含字母数字.-_，长度不小于 3',
      pattern: USERNAME_PATTERN,
      trigger: ['blur'],
    },
  ],
  'spec.email': [
    { message: '请填写邮箱', required: true },
    { message: '邮箱地址格式不对', trigger: 'blur', type: 'email' },
  ],
  'spec.fullName': [{ message: '请填写用户姓名', required: true }],
  'spec.userExpiryDate': [{ message: '请选择用户有效日期', required: true }],
};

/** 打开时准备数据：编辑态拉最新单条，新增态给空白实体。 */
async function hydrate() {
  if (props.isAdd) {
    form.metadata = { name: '', uid: '' };
    // ⚠️ `spec.source` 必须带上：后端 `KuboardUserSpec` 的 4 个 @NotNull 是
    // fullName / email / **source** / userExpiryDate（`auth.go` 的
    // `authUserSpecNotNullFields`）⇒ 漏了 source 会被 400
    // ProblemDetail「Invalid request content.」（本轮 43 实测踩到）。
    // 新建的用户恒为内建用户库（dao）。
    form.spec = { email: '', fullName: '', source: 'dao', userExpiryDate: '' };
    form.status = { status: 'enabled' };
    formRef.value?.clearValidate?.();
    return;
  }
  loading.value = true;
  try {
    const record: any = await getUser(
      props.uid ?? '',
      props.userSource || 'dao',
    );
    form.metadata = { ...record?.metadata };
    form.spec = {
      ...record?.spec,
      userExpiryDate: parseJacksonDate(record?.spec?.userExpiryDate),
    };
    form.status = { ...record?.status };
    formRef.value?.clearValidate?.();
  } catch (error: any) {
    ElMessage.error(error?.message ?? '读取用户失败');
    visible.value = false;
  } finally {
    loading.value = false;
  }
}

watch(visible, (open) => {
  if (open) {
    hydrate();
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
    const expiry = form.spec.userExpiryDate;
    const body: any = {
      apiVersion: 'auth.kuboard.cn/v4',
      kind: 'User',
      metadata: { ...form.metadata },
      spec: {
        ...form.spec,
        userExpiryDate:
          expiry instanceof Date
            ? formatJacksonDate(expiry)
            : expiry || undefined,
      },
      status: { ...form.status },
    };
    if (props.isAdd) {
      const uid = await createUser(body);
      ElMessage.success(`${title.value}成功！`);
      visible.value = false;
      emit('saved', String(uid ?? ''), true);
    } else {
      await updateUser(String(form.metadata.uid), body);
      ElMessage.success(`${title.value}成功！`);
      visible.value = false;
      emit('saved', String(form.metadata.uid), false);
    }
  } catch (error: any) {
    ElMessage.error(error?.message ?? '保存失败');
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <el-drawer v-model="visible" destroy-on-close :title="title" size="600px">
    <template #footer>
      <el-button @click="visible = false">取消</el-button>
      <el-button :loading="submitting" type="primary" @click="submit">
        确认
      </el-button>
    </template>

    <el-form
      ref="formRef"
      v-loading="loading"
      label-width="150px"
      :model="form"
      :rules="rules"
      @submit.prevent
    >
      <el-form-item label="编号" prop="metadata.uid">
        <el-input
          v-model="form.metadata.uid"
          disabled
          placeholder="自动生成 UID"
        />
      </el-form-item>
      <el-form-item label="用户名" prop="metadata.name">
        <el-input
          v-model="form.metadata.name"
          clearable
          :disabled="isEdit"
          placeholder="请填写用户登录名"
        />
      </el-form-item>
      <el-form-item label="姓名" prop="spec.fullName">
        <el-input
          v-model="form.spec.fullName"
          clearable
          placeholder="请填写用户姓名"
        />
      </el-form-item>
      <el-form-item label="邮箱" prop="spec.email">
        <el-input
          v-model="form.spec.email"
          clearable
          placeholder="请填写邮箱"
        />
      </el-form-item>
      <el-form-item label="失效日期" prop="spec.userExpiryDate">
        <!-- 原版是**日期**控件（活体实测：输入框只显示 2099-12-31，不带时分秒）⇒ 对齐 -->
        <el-date-picker
          v-model="form.spec.userExpiryDate"
          format="YYYY-MM-DD"
          placeholder="请选择用户有效日期"
          type="date"
        />
      </el-form-item>

      <template v-if="isEdit">
        <el-form-item label="用户状态" prop="status.status">
          <el-switch
            v-model="form.status.status"
            active-value="enabled"
            inactive-value="disabled"
          />
        </el-form-item>
        <el-form-item label="最近登录时间">
          <span class="ro">{{
            formatDisplayDateTime(form.status.lastLoginTime)
          }}</span>
        </el-form-item>
        <el-form-item label="密码尝试时间">
          <span class="ro">{{
            formatDisplayDateTime(form.status.passwordTryTime)
          }}</span>
        </el-form-item>
        <el-form-item label="尝试次数">
          <span class="ro">{{ form.status.passwordTryCount ?? '' }}</span>
        </el-form-item>
        <!-- 原版这一行确实重复出现（上游 UserDrawer 模板里 lastLoginTime 渲染两次）：
             用户状态块一次、只读信息块一次 ⇒ 1:1 复刻保留。 -->
        <el-form-item label="最近登录时间">
          <span class="ro">{{
            formatDisplayDateTime(form.status.lastLoginTime)
          }}</span>
        </el-form-item>
        <el-form-item label="创建时间">
          <span class="ro">{{
            formatDisplayDateTime(form.metadata.createTime)
          }}</span>
        </el-form-item>
        <el-form-item label="更新时间">
          <span class="ro">{{
            formatDisplayDateTime(form.metadata.updateTime)
          }}</span>
        </el-form-item>
      </template>
    </el-form>
  </el-drawer>
</template>

<style scoped lang="scss">
.ro {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
</style>
