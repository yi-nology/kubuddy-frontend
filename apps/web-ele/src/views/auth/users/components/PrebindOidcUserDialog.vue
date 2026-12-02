<script lang="ts" setup>
/**
 * 预创建 OIDC 用户对话框（逐字移植上游 PrebindOidcUserDialog）。
 *
 * 上游真相源：原版 bundle `index-BKoGh5c-.js` 的 `xMe` 组件
 * （文案取自上游 zh 语言包 Qz）。
 *
 * 流程（上游逐字）：
 *   1. 提交前先查重：`GET /api/auth.kuboard.cn/v4/users?source=oidc&name=<email>&pageSize=5`
 *      ⇒ 客户端再按 `spec.email.toLowerCase() === email` 收窄；
 *      命中 ⇒ 弹「已存在占位用户，是否继续并复用？」⇒ 复用（emit created）后关闭；
 *   2. 没命中 ⇒ `POST /api/auth.kuboard.cn/v4/users/prebind-oidc`；
 *   3. 409 且 message 含 USER_EMAIL_EXISTS ⇒ 从消息里正则解析 uid= / source=
 *      ⇒ 弹「Email 被占用」，确认后跳原用户详情页；
 *   4. 其它失败 ⇒ 提示「预创建失败：{message}」。
 *
 * ⚠️ **请求体是扁平的 `{email, fullName}`**（上游生成式 SDK 发的是包裹式
 * `{kuboardOidcPrebindRequest:{...}}`，但上游后端 `@RequestBody` 是扁平绑定
 * ⇒ 包裹式直接 400「Invalid request content.」⇒ 上游那个按钮在原版上是坏的）。
 */
import type { FormInstance, FormRules } from 'element-plus';

import { computed, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';

import { ElMessage, ElMessageBox } from '#/adapter/element-plus';
import { findOidcUserByEmail, prebindOidcUser } from '#/api/core/oidc';
import {
  fillOidcTemplate,
  OIDC_PREBIND_DUPLICATE_TITLE,
  OIDC_PREBIND_DUPLICATE_WARNING,
  OIDC_PREBIND_EMAIL_EXISTS,
  OIDC_PREBIND_EMAIL_EXISTS_TITLE,
  OIDC_PREBIND_EMAIL_INVALID,
  OIDC_PREBIND_EMAIL_LABEL,
  OIDC_PREBIND_EMAIL_PLACEHOLDER,
  OIDC_PREBIND_EMAIL_REQUIRED,
  OIDC_PREBIND_EMAIL_WARNING,
  OIDC_PREBIND_FAILED,
  OIDC_PREBIND_FULLNAME_LABEL,
  OIDC_PREBIND_FULLNAME_PLACEHOLDER,
  OIDC_PREBIND_GO_TO_USER,
  OIDC_PREBIND_SUBMIT,
  OIDC_PREBIND_SUCCESS,
  OIDC_PREBIND_TITLE,
} from '#/constants/oidc';

defineOptions({ name: 'PrebindOidcUserDialog' });

const props = defineProps<{
  /** 是否显示（v-model）。 */
  modelValue: boolean;
}>();

const emit = defineEmits<{
  /** 创建/复用成功：带上 uid 与 email。 */
  created: [uid: string, email: string];
  /** 关闭。 */
  'update:modelValue': [value: boolean];
}>();

const router = useRouter();

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
});

const state = reactive({
  form: { email: '', fullName: '' },
  loading: false,
});

const formRef = ref<FormInstance>();

const rules: FormRules = {
  email: [
    { message: OIDC_PREBIND_EMAIL_REQUIRED, required: true, trigger: 'blur' },
    { message: OIDC_PREBIND_EMAIL_INVALID, type: 'email', trigger: 'blur' },
  ],
};

function resetForm() {
  state.form.email = '';
  state.form.fullName = '';
  formRef.value?.clearValidate();
}

// 关闭时清空表单（上游 close 时同样把 form 重置为空对象）。
watch(visible, (value) => {
  if (!value) {
    resetForm();
  }
});

/**
 * 查重：命中同 email 的 OIDC 用户 ⇒ 询问是否复用。
 *
 * 返回 true 表示「已经有占位行，流程结束」（无论用户是确认复用还是取消）。
 */
async function checkDuplicate(email: string): Promise<boolean> {
  try {
    const hit = await findOidcUserByEmail(email);
    if (!hit) {
      return false;
    }
    const uid = hit?.metadata?.uid ?? '';
    try {
      await ElMessageBox.confirm(
        fillOidcTemplate(OIDC_PREBIND_DUPLICATE_WARNING, { email, uid }),
        OIDC_PREBIND_DUPLICATE_TITLE,
        { confirmButtonText: OIDC_PREBIND_SUBMIT, type: 'warning' },
      );
      emit('created', uid, email);
      return true;
    } catch {
      // 取消 ⇒ 也算处理完了（上游同款：catch 里 return true）
      return true;
    }
  } catch {
    return false;
  }
}

async function handleSubmit() {
  const instance = formRef.value;
  if (!instance) {
    return;
  }
  await instance.validate();
  const email = state.form.email.trim().toLowerCase();

  if (await checkDuplicate(email)) {
    visible.value = false;
    resetForm();
    return;
  }

  state.loading = true;
  try {
    const created = await prebindOidcUser({
      email,
      fullName: state.form.fullName || '',
    });
    const uid = created?.metadata?.uid;
    if (uid) {
      ElMessage.success(OIDC_PREBIND_SUCCESS);
      emit('created', uid, email);
      visible.value = false;
      resetForm();
    }
  } catch (error: any) {
    // ⚠️ 错误形状：本仓 requestClient 把 HTTP 失败归一成 KubuddyHttpError
    // （status / code / message / data，见 api/request.ts 的 KubuddyHttpError）；
    // 上游是裸 axios ⇒ 用的是 m?.response?.status / m?.response?.data?.message。
    // 两种形状都兼容取，避免再被客户端形态坑一次。
    const status = error?.status ?? error?.code ?? error?.response?.status;
    const message = error?.message ?? error?.response?.data?.message ?? '';
    if (status === 409 && message.includes('USER_EMAIL_EXISTS')) {
      // 上游逐字：b.match(/uid=([^\s）)]+)/) 与 b.match(/source=(\w+)/)
      // （消息形如「USER_EMAIL_EXISTS: email【x】已被 source=dao 的用户占用（uid=yyy）」）。
      const uid = message.match(/uid=([^\s）)]+)/)?.[1];
      const source = message.match(/source=(\w+)/)?.[1] ?? '?';
      try {
        await ElMessageBox.alert(
          fillOidcTemplate(OIDC_PREBIND_EMAIL_EXISTS, {
            email,
            source,
            uid: uid ?? '?',
          }),
          OIDC_PREBIND_EMAIL_EXISTS_TITLE,
          {
            callback: () => {
              if (uid) {
                router.push(`/auth/users/${uid}`);
              }
            },
            confirmButtonText: uid ? OIDC_PREBIND_GO_TO_USER : '确定',
            type: 'error',
          },
        );
      } catch {
        // 用户关闭弹窗 ⇒ 忽略
      }
    } else {
      ElMessage.error(
        fillOidcTemplate(OIDC_PREBIND_FAILED, {
          message: error?.message ?? String(error),
        }),
      );
    }
  } finally {
    state.loading = false;
  }
}
</script>

<template>
  <el-dialog
    v-model="visible"
    :close-on-click-modal="false"
    :title="OIDC_PREBIND_TITLE"
    width="520"
  >
    <template #footer>
      <el-button @click="visible = false">取消</el-button>
      <el-button :loading="state.loading" type="primary" @click="handleSubmit">
        {{ OIDC_PREBIND_SUBMIT }}
      </el-button>
    </template>
    <el-form
      ref="formRef"
      label-width="100px"
      :model="state.form"
      :rules="rules"
      @submit.prevent
    >
      <el-form-item :label="OIDC_PREBIND_EMAIL_LABEL" prop="email">
        <el-input
          v-model="state.form.email"
          clearable
          :placeholder="OIDC_PREBIND_EMAIL_PLACEHOLDER"
        />
      </el-form-item>
      <el-form-item :label="OIDC_PREBIND_FULLNAME_LABEL" prop="fullName">
        <el-input
          v-model="state.form.fullName"
          clearable
          :placeholder="OIDC_PREBIND_FULLNAME_PLACEHOLDER"
        />
      </el-form-item>
      <el-alert
        :closable="false"
        :title="OIDC_PREBIND_EMAIL_WARNING"
        type="warning"
      />
    </el-form>
  </el-dialog>
</template>
