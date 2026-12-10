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

import type { LoginLocale } from './loginI18n';

import type { LoginConfig } from '#/api/core/oidc';
import type { UserSource } from '#/constants/oidc';

import { computed, onMounted, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { Lock, LockKeyhole, User } from '@kubuddy/icons';
import { loadLocaleMessages } from '@kubuddy/locales';
import { preferences, updatePreferences } from '@kubuddy/preferences';

import { ElMessage } from '#/adapter/element-plus';
import { getLoginConfig, oidcLoginStartUrl } from '#/api/core/oidc';
import {
  OIDC_LAST_LOGIN_SOURCE_KEY,
  OIDC_LOGIN_BTN_LABEL,
  OIDC_REDIRECT_STORAGE_KEY,
  oidcErrorMessage,
  USER_SOURCE_LABEL,
  USER_SOURCE_LABELS,
} from '#/constants/oidc';
import { SITE_URL } from '#/constants/site';
import { useAuthStore, useBrandingStore } from '#/store';
import { resolveLoginRedirect, sanitizeRedirect } from '#/utils/oidc';

import {
  kuboardLanguageOf,
  LOGIN_LOCALE_OPTIONS,
  loginTexts,
  normalizeLoginLocale,
} from './loginI18n';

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
    loginConfig.value.oidcDisplayName || 'OIDC',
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
    const result = await authStore.authLogin(
      { ...form },
      async (userInfo: UserInfo) => {
        // 上游：登录成功后按 to 参数落回原页面；目标不存在 / 无权访问 ⇒ 回首页
        // 并提示「无权访问您刚才打开的页面，已返回首页」（上游 login.redirectNoPermission）。
        const defaultPath =
          userInfo?.homePath || preferences.app.defaultHomePath;
        const { path, fallback } = resolveLoginRedirect(
          router,
          redirectTarget.value,
          defaultPath,
        );
        if (fallback) {
          ElMessage.warning('无权访问您刚才打开的页面，已返回首页');
        }
        await router.push(path);
      },
    );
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
 * 语言下拉（对齐原版登录页的「语言」按钮）。
 *
 * 原版：`button.header-icon-btn[aria-label="语言"]` + el-dropdown ⇒ 简体中文 / English。
 * 切换要做三件事，缺一都会「看起来切了、其实没生效」：
 *   ① updatePreferences 存偏好（刷新后保持）；
 *   ② loadLocaleMessages 真正换掉 i18n 语言包（登录后的界面跟着变）；
 *   ③ 同步写 kuboard-global.language（`zh`/`en`），兼容按该 key 判断语言的既有逻辑。
 */
const locale = computed(() => normalizeLoginLocale(preferences.app.locale));
const L = computed(() => loginTexts(locale.value));

async function switchLocale(next: LoginLocale) {
  if (next === locale.value) return;
  updatePreferences({ app: { locale: next } });
  await loadLocaleMessages(next);
  try {
    localStorage.setItem('kuboard-global.language', kuboardLanguageOf(next));
  } catch {
    /* 隐私模式等存储不可用时忽略 */
  }
}
</script>

<template>
  <div class="kb-login">
    <!-- 语言下拉：对齐原版登录页的 button[aria-label="语言"]（简体中文 / English） -->
    <el-dropdown
      class="kb-login__locale"
      trigger="click"
      @command="switchLocale"
    >
      <button
        :aria-label="L.languageAria"
        class="kb-login__locale-btn"
        data-testid="login-locale-btn"
        type="button"
      >
        <svg aria-hidden="true" height="16" viewBox="0 0 24 24" width="16">
          <path
            d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm6.9 6h-2.5a15 15 0 0 0-1.2-3.1A8 8 0 0 1 18.9 8ZM12 4c.7.9 1.3 2.3 1.7 4h-3.4C10.7 6.3 11.3 4.9 12 4ZM4.3 14a8 8 0 0 1 0-4h2.9a17 17 0 0 0 0 4H4.3Zm.8 2h2.5c.3 1.1.7 2.2 1.2 3.1A8 8 0 0 1 5.1 16Zm2.5-8H5.1a8 8 0 0 1 3.7-3.1A15 15 0 0 0 7.6 8ZM12 20c-.7-.9-1.3-2.3-1.7-4h3.4c-.4 1.7-1 3.1-1.7 4Zm2.1-6H9.9a15 15 0 0 1 0-4h4.2a15 15 0 0 1 0 4Zm.6 5.1c.5-.9.9-2 1.2-3.1h2.5a8 8 0 0 1-3.7 3.1Zm1.6-5.1a17 17 0 0 0 0-4h2.9a8 8 0 0 1 0 4h-2.9Z"
            fill="currentColor"
          />
        </svg>
        <span class="kb-login__locale-text">{{
          locale === 'en-US' ? 'EN' : '中文'
        }}</span>
      </button>
      <template #dropdown>
        <el-dropdown-menu>
          <el-dropdown-item
            v-for="opt in LOGIN_LOCALE_OPTIONS"
            :key="opt.value"
            :command="opt.value"
            :data-testid="`login-locale-${opt.value}`"
          >
            {{ opt.label }}
          </el-dropdown-item>
        </el-dropdown-menu>
      </template>
    </el-dropdown>

    <div class="kb-login__brand">
      <div class="kb-login__brand-row">
        <img :src="brandLogo" :alt="brandTitle" class="kb-login__logo" />
        <h1 class="kb-login__title">{{ brandTitle }}</h1>
      </div>
      <p class="kb-login__subtitle">{{ brandProductName }}</p>
    </div>

    <el-alert
      v-if="oidcErrorText"
      class="kb-login__error"
      data-testid="login-error-message"
      :title="oidcErrorText"
      type="error"
      :closable="false"
    />

    <el-form
      ref="formRef"
      :model="form"
      :rules="rules"
      class="kb-login__form"
      label-position="top"
      @keyup.enter="handleSubmit"
      @submit.prevent
    >
      <el-form-item v-if="showSourceSelector" :label="USER_SOURCE_LABEL">
        <el-radio-group v-model="userSource" data-testid="user-source-radio">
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
          :prefix-icon="User"
        />
      </el-form-item>

      <el-form-item v-if="showPasswordForm" prop="password">
        <el-input
          v-model="form.password"
          autocomplete="current-password"
          data-testid="password-input"
          :placeholder="L.passwordPlaceholder"
          show-password
          size="large"
          type="password"
          :prefix-icon="Lock"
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

      <div class="kb-login__actions">
        <el-button
          v-if="showPasswordForm"
          round
          size="large"
          @click="handleReset"
        >
          {{ L.reset }}
        </el-button>
        <el-button
          :icon="userSource === 'oidc' ? LockKeyhole : User"
          :loading="authStore.loginLoading"
          data-testid="login-btn"
          round
          size="large"
          type="primary"
          @click="userSource === 'oidc' ? startOidcLogin() : handleSubmit()"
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
.kb-login {
  position: relative;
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

.kb-login__error {
  margin-bottom: 16px;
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

/* 语言下拉：卡片右上角，弱化到不抢标题视线（原版在顶部工具条里） */
.kb-login__locale {
  position: absolute;
  top: 10px;
  right: 12px;
}

.kb-login__locale-btn {
  display: inline-flex;
  gap: 4px;
  align-items: center;
  padding: 4px 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  cursor: pointer;
  background: transparent;
  border: none;
  border-radius: 6px;
}

.kb-login__locale-btn:hover {
  color: var(--el-color-primary);
  background: var(--el-fill-color-light);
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
