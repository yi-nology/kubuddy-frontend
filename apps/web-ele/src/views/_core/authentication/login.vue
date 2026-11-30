<script lang="ts" setup>
/**
 * KuBuddy 登录页（**自绘卡片**，对齐原版 Java v4.3.3.0 登录页）。
 *
 * 为什么不用 vben 的 AuthenticationLogin：
 *  1. vben 那套是**模板形态**（左侧 108KB slogan 插画 + 「开箱即用的大型中后台管理系统」
 *     「工程化、高性能、跨组件库的前端模版」等**模板广告语**）——原版根本没有；
 *  2. 它把登录表单挂在 vben 的表单引擎（use-vben-form 195KB）上；
 *  3. 它恒定显示 sub-title ⇒ 我们把「MFA 提示」当 sub-title 传进去，
 *     结果**每次登录都显示「该账号已开启多因素认证，请输入验证码」**（原版没有）——真缺陷。
 *
 * 原版形态（19080 实测 DOM/截图）：
 *   居中白色卡片：KuBuddy 蓝色 K logo + 「KuBuddy」+「Kubernetes 多集群管理」
 *   → 用户名（占位符「用户名：」）/ 密码（占位符「请输入密码」）
 *   → 「重置」+「登录」两个圆角按钮
 *   → 底部有一个指向官网的链接（原版指向 kuboard.cn；
 *     KuBuddy 侧已切本站，见下方 SITE_URL）
 */
import type { FormInstance, FormRules } from 'element-plus';

import { reactive, ref } from 'vue';

import { Lock, User } from '@kubuddy/icons';

import { ElMessage } from '#/adapter/element-plus';
import logoUrl from '#/assets/kubuddy-logo.svg';
import { SITE_URL } from '#/constants/site';
import { useAuthStore } from '#/store';

defineOptions({ name: 'Login' });

const authStore = useAuthStore();
const formRef = ref<FormInstance>();

/** 官网地址（单一真相源，见 #/constants/site）。 */
const siteUrl = SITE_URL;

/** 后端返回 mfaRequired 时才追加 TOTP 输入框（后端挑战，不需要预检）。 */
const mfaRequired = ref(false);

const form = reactive({
  password: '',
  totpCode: '',
  username: '',
});

const rules: FormRules = {
  password: [{ message: '请输入密码', required: true, trigger: 'blur' }],
  username: [{ message: '请输入用户名', required: true, trigger: 'blur' }],
};

async function handleSubmit() {
  const formInstance = formRef.value;
  if (!formInstance) {
    return;
  }
  const valid = await formInstance.validate().catch(() => false);
  if (!valid) {
    return;
  }
  try {
    const result = await authStore.authLogin({ ...form });
    if (result?.mfaRequired) {
      mfaRequired.value = true;
    }
  } catch (error: any) {
    ElMessage.error(error?.message ?? '登录失败');
  }
}

function handleReset() {
  form.username = '';
  form.password = '';
  form.totpCode = '';
  formRef.value?.clearValidate();
}
</script>

<template>
  <div class="kb-login">
    <div class="kb-login__brand">
      <div class="kb-login__brand-row">
        <img :src="logoUrl" alt="KuBuddy" class="kb-login__logo" />
        <h1 class="kb-login__title">KuBuddy</h1>
      </div>
      <p class="kb-login__subtitle">Kubernetes 多集群管理</p>
    </div>

    <el-form
      ref="formRef"
      :model="form"
      :rules="rules"
      class="kb-login__form"
      label-position="top"
      @keyup.enter="handleSubmit"
      @submit.prevent
    >
      <el-form-item prop="username">
        <el-input
          v-model="form.username"
          autocomplete="username"
          placeholder="用户名："
          size="large"
          :prefix-icon="User"
        />
      </el-form-item>

      <el-form-item prop="password">
        <el-input
          v-model="form.password"
          autocomplete="current-password"
          placeholder="请输入密码"
          show-password
          size="large"
          type="password"
          :prefix-icon="Lock"
        />
      </el-form-item>

      <el-form-item v-if="mfaRequired" prop="totpCode">
        <el-input
          v-model="form.totpCode"
          autocomplete="one-time-code"
          placeholder="MFA 验证码"
          size="large"
        />
      </el-form-item>

      <div class="kb-login__actions">
        <el-button round size="large" @click="handleReset"> 重置 </el-button>
        <el-button
          :loading="authStore.loginLoading"
          round
          size="large"
          type="primary"
          @click="handleSubmit"
        >
          登录
        </el-button>
      </div>
    </el-form>

    <a class="kb-login__site" :href="siteUrl" rel="noreferrer" target="_blank">
      {{ siteUrl }}
    </a>
  </div>
</template>

<style scoped>
.kb-login {
  width: 440px;
  padding: 32px 40px 28px;
  background: #fff;
  border-radius: 12px;
  box-shadow: 0 18px 48px rgb(6 16 48 / 35%);
}

.kb-login__brand {
  display: flex;
  flex-direction: column;
  align-items: center;
  margin-bottom: 24px;
}

.kb-login__brand-row {
  display: flex;
  gap: 12px;
  align-items: center;
}

.kb-login__logo {
  width: 48px;
  height: 48px;
  object-fit: contain;
}

.kb-login__title {
  margin: 0;
  font-size: 28px;
  font-weight: 700;
  line-height: 1.2;
  color: #1f5eff;
}

.kb-login__subtitle {
  margin: 6px 0 0;
  font-size: 13px;
  color: #8a94a6;
}

.kb-login__form :deep(.el-form-item) {
  margin-bottom: 18px;
}

.kb-login__form :deep(.el-input__wrapper) {
  border-radius: 4px;
}

.kb-login__actions {
  display: flex;
  gap: 10px;
  justify-content: flex-end;
  margin-top: 4px;
}

.kb-login__site {
  display: block;
  margin-top: 18px;
  font-size: 12px;
  color: #8a94a6;
  text-align: center;
  text-decoration: none;
}

.kb-login__site:hover {
  color: #1f5eff;
}
</style>
