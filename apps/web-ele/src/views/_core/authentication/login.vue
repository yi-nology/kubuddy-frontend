<script lang="ts" setup>
import type { FormInstance, FormRules } from 'element-plus';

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
import type { UserInfo } from '@kubuddy/types';

import type { LoginConfig } from '#/api/core/oidc';
import type { UserSource } from '#/constants/oidc';

import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { preferences } from '@kubuddy/preferences';

import { getLoginConfig, oidcLoginStartUrl } from '#/api/core/oidc';
import {
  EpCircleClose,
  EpLock,
  EpUserFilled,
  EpUserOutline,
} from '#/components/epIcons';
import {
  OIDC_LAST_LOGIN_SOURCE_KEY,
  OIDC_LOGIN_BTN_LABEL,
  OIDC_REDIRECT_STORAGE_KEY,
  oidcErrorMessage,
  USER_SOURCE_LABEL,
  USER_SOURCE_LABELS,
} from '#/constants/oidc';
import { SITE_URL } from '#/constants/site';
import { navigateAfterLogin } from '#/router/access';
import { useAuthStore, useBrandingStore } from '#/store';
import { sanitizeRedirect } from '#/utils/oidc';

import { classifyLoginFailure } from './loginError';
import { loginTexts, normalizeLoginLocale } from './loginI18n';

defineOptions({ name: 'Login' });

const authStore = useAuthStore();
const brandingStore = useBrandingStore();
const formRef = ref<FormInstance>();
const route = useRoute();
const router = useRouter();

/** 官网地址（单一真相源，见 #/constants/site）。 */
const siteUrl = SITE_URL;

/**
 * 品牌区三件（logo / 标题 / 副标题）。
 *
 * 上游登录页逐字（index-DN8SFgvP.js @9774）：
 *   img.login-brand-logo :src = branding?.favicon
 *   h1                        = branding?.title
 *   p (仅 productName 有值才渲染) = branding?.productName
 * ⇒ 复刻端取数于品牌 store（store/branding.ts，缺省值兜底）。
 * ⚠️ 有意偏差：副标题**总是**渲染（缺省「Kubernetes 多集群管理」），
 *    上游在 productName 为空时整段不渲染 —— 复刻端后端始终给默认值，
 *    保持原样可避免未配置部署出现「只有标题没有副标题」的残缺感。
 */
const brandLogo = computed(() => brandingStore.logoUrl);
const brandTitle = computed(() => brandingStore.title);
const brandProductName = computed(() => brandingStore.productName);

/** 后端返回 mfaRequired 时才追加 TOTP 输入框（后端挑战，不需要预检）。 */
const mfaRequired = ref(false);

/**
 * 登录失败的内联提示（对齐原版 `div.login-error-message[data-testid=login-error-message]`）。
 *
 * 原版：**不是 toast**，而是表单内最后一行的一段红字（12px / 居中 / 8px 上外边距），
 * 且文案按响应分级（401 ⇒「用户名或密码错误，请重试」等，见 loginError.ts）。
 * 复刻此前用 ElMessage.error(后端原文) ⇒ 形态与文案两侧都不同。
 */
const loginError = ref('');

/** 登录配置（OIDC 入口、来源开关等；对应上游 anonymous/login-config）。 */
const loginConfig = ref<LoginConfig>({});

/** 当前登录方式（dao / webhook / oidc）。 */
const userSource = ref<UserSource>('dao');

/** OIDC 失败错误码（上游出错时 302 到 /login?oidcError=<code>）。 */
const oidcError = ref('');

/** OIDC 失败文案（逐字取自上游 zh 语言包）。 */
const oidcErrorText = computed(() =>
  oidcError.value ? oidcErrorMessage(oidcError.value) : '',
);

/**
 * 表单末尾那一行红字的最终文案。
 *
 * 原版只有一个槽位 `p.value`：`?oidcError=<code>` 的文案与登录失败的分级文案
 * **写同一个变量**（`LoginForm-DMY80-QI.js`：`p.value=e(o)` 于 oidcError 监听里，
 * `p.value=Ve(v,e)` 于 catch 里；重置按钮 `se` 把 `p.value=""`）。所以这里合并：
 * 后写入的 loginError 优先（用户重新提交时先清空）。
 */
const loginErrorText = computed(() => loginError.value || oidcErrorText.value);

/** 是否展示「用户来源」单选组（上游：两个来源开关至少开一个才渲染）。 */
const showSourceSelector = computed(
  () =>
    Boolean(loginConfig.value.enableOidc) ||
    Boolean(loginConfig.value.enableUserRepositoryWebhook),
);

/** 是否展示用户名/口令输入框（OIDC 来源不展示）。 */
const showPasswordForm = computed(() => userSource.value !== 'oidc');

/** OIDC 主按钮文案（上游 oidcLoginBtnWithName = 「使用 {name} 登录」）。 */
const oidcButtonText = computed(() =>
  OIDC_LOGIN_BTN_LABEL.replace(
    '{name}',
    () => loginConfig.value.oidcDisplayName || 'OIDC',
  ),
);

const form = reactive({
  password: '',
  totpCode: '',
  username: '',
});

const rules: FormRules = {
  password: [{ message: '请输入密码', required: true, trigger: 'blur' }],
  username: [{ message: '请输入用户名', required: true, trigger: 'blur' }],
};

watch(userSource, () => {
  form.totpCode = '';
  mfaRequired.value = false;
  loginError.value = '';
});

async function handleSubmit() {
  if (authStore.loginLoading) return;
  const source = userSource.value;
  if (source === 'oidc') {
    startOidcLogin();
    return;
  }
  const formInstance = formRef.value;
  if (!formInstance) {
    return;
  }
  loginError.value = '';
  const valid = await formInstance.validate().catch(() => false);
  if (!valid || source !== userSource.value || authStore.loginLoading) {
    return;
  }
  try {
    const result = await authStore.authLogin(
      { ...form, userSource: source },
      async (userInfo: UserInfo, options) => {
        try {
          localStorage.setItem(OIDC_LAST_LOGIN_SOURCE_KEY, source);
        } catch {
          // 禁用存储时仍继续登录。
        }
        // 登录成功响应里的 mfaBindRequired（强制绑定 MFA 策略）：
        // 不执行原目标回跳，等动态路由注册完成后去 /profile/mfa。
        const target = options?.mfaBindRequired
          ? '/profile/mfa'
          : redirectTarget.value;
        await navigateAfterLogin(router, userInfo, target);
      },
    );
    if (result?.mfaRequired) {
      mfaRequired.value = true;
    }
  } catch (error: any) {
    // 原版按响应体分流：MFA 挑战 / 强制绑定 MFA / 分级文案（不是 toast）。
    const outcome = classifyLoginFailure(error, L.value);
    if (outcome.kind === 'mfa') {
      mfaRequired.value = true;
      loginError.value = '';
      return;
    }
    if (outcome.kind === 'bind-mfa') {
      await router.push('/profile/mfa');
      return;
    }
    loginError.value = outcome.text;
  }
}

function handleReset() {
  form.username = '';
  form.password = '';
  form.totpCode = '';
  loginError.value = '';
  // OIDC 错误与登录失败共用同一个错误槽位，MFA 挑战态也要一并复位
  // （否则重置后 OIDC 错误文案与 TOTP 输入框仍残留）。
  oidcError.value = '';
  mfaRequired.value = false;
  authStore.mfaRequired = false;
  formRef.value?.clearValidate();
  if (route.query.oidcError !== undefined) {
    const query = { ...route.query };
    delete query.oidcError;
    void router.replace({ path: route.path, query });
  }
}

/**
 * 登录前要跳回的目标路径。
 *
 * 上游读的是 **to** 参数（`oEe(query) = Jf(query.to)`）；复刻端的路由守卫
 * 历史上写的是 **redirect** ⇒ 两个都读，**to 优先**（上游口径）。
 *
 * ⚠️ vue-router 已经把 query 值解码过了 ⇒ 这里**不能再解一次**
 * （上游 Jf 也不解码）。
 */
const redirectTarget = computed(
  () => route.query.to ?? route.query.redirect ?? '',
);

/**
 * 决定默认选中的登录方式。
 *
 * 上游 LoginForm 的 q()：上次那一路（dao / webhook / oidc）的开关还开着
 * 就沿用；否则按 **oidc > webhook > dao** 回落（启用了 OIDC 就默认停在 OIDC）。
 */
function resolveUserSource(cfg: LoginConfig): UserSource {
  const enabled: UserSource[] = ['dao'];
  if (cfg.enableUserRepositoryWebhook) {
    enabled.push('webhook');
  }
  if (cfg.enableOidc) {
    enabled.push('oidc');
  }
  // 回落优先级 oidc > webhook > dao（上游同序）；写成顺序赋值而非嵌套三元，
  // 避免 unicorn/no-nested-ternary，语义不变。
  let fallback: UserSource = 'dao';
  if (enabled.includes('webhook')) fallback = 'webhook';
  if (enabled.includes('oidc')) fallback = 'oidc';
  const last = localStorage.getItem(OIDC_LAST_LOGIN_SOURCE_KEY);
  return last && enabled.includes(last as UserSource)
    ? (last as UserSource)
    : fallback;
}

onMounted(async () => {
  // 品牌配置（幂等：App.vue 也会触发一次；直连登录页时这里保证不空）
  void brandingStore.loadBranding();

  // 上游出错时 302 到 /login?oidcError=<code> ⇒ 这里把错误码读出来展示
  const err = route.query.oidcError;
  if (err) {
    oidcError.value = String(err);
  }
  try {
    const cfg = (await getLoginConfig()) ?? {};
    loginConfig.value = cfg;
    userSource.value = resolveUserSource(cfg);
  } catch {
    // 拉不到登录配置 ⇒ 退回「只有账号口令登录」
  }
});

/**
 * 发起 OIDC 登录：跳到上游的 login-start（**带 origin**）。
 *
 * 上游 LoginForm 的点击处理逐字：
 *   记「上次登录方式」⇒ 暂存登录前目标路径 ⇒
 *   `${oidcLoginUrl}${sep}origin=${encodeURIComponent(location.origin)}` ⇒
 *   window.location.assign(...)。
 */
function startOidcLogin() {
  const redirect = sanitizeRedirect(redirectTarget.value);
  try {
    if (redirect) {
      sessionStorage.setItem(OIDC_REDIRECT_STORAGE_KEY, redirect);
    } else {
      sessionStorage.removeItem(OIDC_REDIRECT_STORAGE_KEY);
    }
    localStorage.setItem(OIDC_LAST_LOGIN_SOURCE_KEY, 'oidc');
  } catch {
    // 浏览器禁用了存储 ⇒ 忽略（不影响跳转）
  }
  window.location.assign(
    oidcLoginStartUrl(window.location.origin, loginConfig.value.oidcLoginUrl),
  );
}

/**
 * 登录页文案的语言（仅用于本页文案，不是语言切换钮）。
 *
 * 语言切换钮已与原版对齐：原版的 `Language` 组件（产物 Version-DGhxC9JW.js）
 * 只出现在**页面右上工具条**（版本号 + 明暗切换 + 语言）与应用顶栏，
 * 登录卡片内**没有**语言钮 ⇒ 本页原先那个带「中文」文字的
 * 语言下拉已删除（现在的实现在 `packages/effects/layouts` 的 LanguageToggle，
 * 登录页工具条与应用顶栏共用）。
 */
const locale = computed(() => normalizeLoginLocale(preferences.app.locale));
const L = computed(() => loginTexts(locale.value));
</script>

<template>
  <div class="kb-login">
    <div class="kb-login__brand">
      <img :src="brandLogo" :alt="brandTitle" class="kb-login__logo" />
      <h1 class="kb-login__title">{{ brandTitle }}</h1>
    </div>
    <p class="kb-login__subtitle">{{ brandProductName }}</p>

    <el-form
      ref="formRef"
      :model="form"
      :rules="rules"
      class="kb-login__form"
      label-position="top"
      size="large"
      @keyup.enter="handleSubmit"
      @submit.prevent
    >
      <el-form-item v-if="showSourceSelector" :label="USER_SOURCE_LABEL">
        <el-radio-group
          v-model="userSource"
          :disabled="authStore.loginLoading"
          data-testid="user-source-radio"
        >
          <el-radio value="dao">{{ USER_SOURCE_LABELS.dao }}</el-radio>
          <el-radio
            v-if="loginConfig.enableUserRepositoryWebhook"
            value="webhook"
          >
            {{ USER_SOURCE_LABELS.webhook }}
          </el-radio>
          <el-radio
            v-if="loginConfig.enableOidc"
            value="oidc"
            data-testid="user-source-oidc"
          >
            {{ USER_SOURCE_LABELS.oidc }}
          </el-radio>
        </el-radio-group>
      </el-form-item>

      <el-form-item v-if="showPasswordForm" prop="username">
        <el-input
          v-model="form.username"
          autocomplete="username"
          data-testid="username-input"
          :placeholder="L.usernamePlaceholder"
          size="large"
          :prefix-icon="EpUserOutline"
        />
      </el-form-item>

      <el-form-item v-if="showPasswordForm" prop="password">
        <el-input
          v-model="form.password"
          autocomplete="current-password"
          data-testid="password-input"
          :placeholder="L.passwordPlaceholder"
          size="large"
          :prefix-icon="EpLock"
          type="password"
        />
      </el-form-item>

      <el-form-item v-if="mfaRequired && showPasswordForm" prop="totpCode">
        <el-input
          v-model="form.totpCode"
          autocomplete="one-time-code"
          :placeholder="L.mfaPlaceholder"
          size="large"
        />
      </el-form-item>

      <!-- 原版同一个槽位（p.value）既放 OIDC 错误码文案，也放登录失败的分级文案 -->
      <div
        v-if="loginErrorText"
        class="login-error-message"
        data-testid="login-error-message"
      >
        {{ loginErrorText }}
      </div>

      <div class="kb-login__actions">
        <el-button
          v-if="showPasswordForm"
          :icon="EpCircleClose"
          round
          size="large"
          @click="handleReset"
        >
          {{ L.reset }}
        </el-button>
        <el-button
          :icon="userSource === 'oidc' ? EpLock : EpUserFilled"
          :loading="authStore.loginLoading"
          data-testid="login-btn"
          round
          size="large"
          type="primary"
          @click="handleSubmit"
        >
          {{ userSource === 'oidc' ? oidcButtonText : L.login }}
        </el-button>
      </div>
    </el-form>

    <a class="kb-login__site" :href="siteUrl" rel="noreferrer" target="_blank">
      {{ siteUrl }}
    </a>
  </div>
</template>

<style scoped>
/* ── 原版 .login-card（30895 cssText 逐字）：520 宽、44/40/36 内距、圆角 16、
   白底 96% + 三层阴影（外发光 + 内高光）。深色态见下方 html.dark 覆盖。 ── */
.kb-login {
  position: relative;
  width: 100%;
  max-width: 520px;
  padding: 44px 40px 36px;
  background: rgb(255 255 255 / 96%);
  border-radius: var(--kb-radius-xl);
  box-shadow:
    rgb(7 12 36 / 45%) 0 24px 64px,
    rgb(7 12 36 / 25%) 0 4px 12px,
    rgb(255 255 255 / 60%) 0 1px inset;
}

/* ── 原版 .login-brand：logo 与标题横排居中，下缘 4px ── */
.kb-login__brand {
  display: flex;
  gap: 14px;
  align-items: center;
  justify-content: center;
  margin-bottom: 4px;
}

.kb-login__logo {
  width: 48px;
  height: 48px;
  object-fit: contain;
  filter: drop-shadow(rgb(49 108 229 / 25%) 0 2px 6px);
}

.kb-login__title {
  margin: 0;
  font-size: var(--kb-font-size-3xl);
  font-weight: 700;
  color: var(--kb-brand-color);
  letter-spacing: 0.5px;
  white-space: nowrap;
}

/* ── 原版 .login-brand-slogan：居中、下缘 28px ── */
.kb-login__subtitle {
  margin: 0 0 28px;
  font-size: var(--kb-font-size-sm);
  color: var(--el-text-color-secondary);
  text-align: center;
}

/* ── 原版 .login-error-message（30895 活体 getComputedStyle 逐字）：
      12px / rgb(244,70,86) / margin: 8px 0 0 / 居中 / 高 17px；
      位于最后一个 el-form-item 之后、登录按钮之前。 ── */
.login-error-message {
  margin: 8px 0 0;
  font-size: 12px;
  font-weight: 400;
  color: #f44656;
  text-align: center;
}

.kb-login__form :deep(.el-form-item) {
  margin-bottom: 18px;
}

/* ── 原版 .login-btn：靠右，按钮之间靠 el-button 自带 12px 左外边距 ── */
.kb-login__actions {
  display: flex;
  justify-content: flex-end;
}

/* ── 原版 .login-card-footer：18px 上缘、12px 灰字 ── */
.kb-login__site {
  display: block;
  margin-top: 18px;
  font-size: var(--kb-font-size-xs);
  color: var(--el-text-color-placeholder);
  text-align: center;
  text-decoration: none;
}

.kb-login__site:hover {
  color: var(--kb-color-primary-text, var(--kb-brand-color));
}

/* ── 原版深色态：卡片转深紫底 + 亮蓝标题（157,180,255） ── */

/* 注意：**不能**写 `:global(html.dark) .kb-login` —— Vue 的 scoped 编译器会把
   后半截丢掉、只留 `html.dark{…}`，深色完全不生效（2026-12-18 实测）。
   写成 `html.dark .kb-login` 才会编译成 `html.dark .kb-login[data-v-…]`。 */
html.dark .kb-login {
  background: rgb(17 20 38 / 92%);
  border: 1px solid rgb(255 255 255 / 12%);
  box-shadow:
    rgb(0 0 0 / 55%) 0 24px 64px,
    rgb(0 0 0 / 40%) 0 4px 12px,
    rgb(255 255 255 / 8%) 0 1px inset;
  backdrop-filter: blur(16px);
}

html.dark .kb-login__logo {
  filter: drop-shadow(rgb(80 130 255 / 40%) 0 2px 6px);
}

html.dark .kb-login__title {
  color: rgb(157 180 255);
}

/* ── 原版 600px 断点：卡片内距收紧、标题降一档 ── */
@media (max-width: 600px) {
  .kb-login {
    padding: 32px 24px 24px;
  }

  .kb-login__title {
    font-size: var(--kb-font-size-2xl);
  }
}
</style>
