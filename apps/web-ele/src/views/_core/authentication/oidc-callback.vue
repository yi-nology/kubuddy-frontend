<script lang="ts" setup>
/**
 * OIDC 登录落地页（对齐原版 `views/login/oidc-callback/index.vue`）。
 *
 * 上游真相源：
 *   - 原版 bundle chunk `index-DtXdn2mk.js`：
 *     读 `window.location.hash` 里的 `token` ⇒ setToken ⇒ 拉用户信息 ⇒ 跳落地页；
 *     `route.query.oidcError` ⇒ 换回 `/login?oidcError=<code>`；
 *     没有 token ⇒ 回 `/login`。
 *   - 后端侧对应：cn/kuboard/auth/oidc/OidcLoginController.java:167-173
 *     —— 302 到 `<origin>/login/oidc-callback#token=<accessToken>`。
 *
 * ⚠️ 为什么 token 走 URL 片段（#）而不是 query：片段不会随 302 上送给服务端，
 *   也不会进浏览器历史之外的 Referer —— 上游刻意这么设计，前端必须照抄。
 */
import { onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { preferences } from '@kubuddy/preferences';
import { useAccessStore } from '@kubuddy/stores';

import { oidcFinish } from '#/api/core/oidc';
import { OIDC_REDIRECT_STORAGE_KEY } from '#/constants/oidc';
import { KUBUDDY_LOGIN_PATH } from '#/router/constants';
import { useAuthStore } from '#/store';

defineOptions({ name: 'OidcCallback' });

const route = useRoute();
const router = useRouter();
const accessStore = useAccessStore();
const authStore = useAuthStore();

/** 失败提示（token 无效 / 拉用户信息失败）。 */
const failure = ref('');

/** 从 URL 片段里取 token（上游：URLSearchParams(hash.slice(1)).get('token')）。 */
function readTokenFromHash() {
  const hash = window.location.hash;
  const params = new URLSearchParams(
    hash.startsWith('#') ? hash.slice(1) : hash,
  );
  return params.get('token') ?? '';
}

/** 取登录前暂存的目标路径（上游同款 sessionStorage 暂存/读取）。 */
function readSavedRedirect() {
  try {
    return sessionStorage.getItem(OIDC_REDIRECT_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

/**
 * 拿到令牌后的收尾：写令牌 ⇒ 拉用户信息 ⇒ 跳落地页。
 *
 * 两条落地分支（`#token` 与 `code+state`）共用这一段，避免两份逻辑漂移。
 */
async function finishLogin(token: string) {
  accessStore.setAccessToken(token);
  const userInfo = await authStore.fetchUserInfo();
  // 暂存的是**已净化**的站内路径（上游同款：写进去之前就净化过）⇒ 不再解码。
  const target =
    readSavedRedirect() || userInfo.homePath || preferences.app.defaultHomePath;
  try {
    sessionStorage.removeItem(OIDC_REDIRECT_STORAGE_KEY);
  } catch {
    // 忽略：清不掉不影响登录
  }
  await router.replace(target);
}

onMounted(async () => {
  const oidcError = route.query.oidcError;
  if (oidcError) {
    // 上游：落地页带 oidcError ⇒ 换回登录页并把错误码带过去
    await router.replace({
      path: KUBUDDY_LOGIN_PATH,
      query: { oidcError: String(oidcError) },
    });
    return;
  }

  // ---- 分支 1：IdP 的 redirect_uri 指向**前端**（code + state 落在本页）----
  //
  // 上游两条落地路径分工（OidcLoginController）：
  //   - redirect_uri 指向后端 ⇒ 后端 /oidc/callback 换完 token 再 302 到本页的
  //     `#token=` 片段（下面分支 2）；
  //   - redirect_uri 指向前端 ⇒ 由 SPA 自己 POST /oidc/finish 换 token（本分支）。
  // 复刻端此前只实现了分支 2 ⇒ redirect_uri 配成前端 URL 的部署会永远停在登录页。
  const code = String(route.query.code ?? '');
  const state = String(route.query.state ?? '');
  if (code && state) {
    try {
      const res = await oidcFinish({ code, state });
      const token = res?.accessToken ?? '';
      if (!token) {
        throw new Error('OIDC finish 未返回访问令牌');
      }
      await finishLogin(token);
    } catch (error: any) {
      accessStore.setAccessToken(null);
      failure.value = error?.message ?? 'OIDC 登录失败，请重新登录';
      await router.replace(KUBUDDY_LOGIN_PATH);
    }
    return;
  }

  // ---- 分支 2：后端已换好 token，本页从 URL 片段里取 ----
  const token = readTokenFromHash();
  if (!token) {
    await router.replace(KUBUDDY_LOGIN_PATH);
    return;
  }

  try {
    await finishLogin(token);
  } catch (error: any) {
    accessStore.setAccessToken(null);
    failure.value = error?.message ?? 'OIDC 登录失败，请重新登录';
    await router.replace(KUBUDDY_LOGIN_PATH);
  }
});
</script>

<template>
  <div class="kb-oidc-callback">
    <div class="kb-oidc-callback__box">
      <el-skeleton :rows="3" animated />
      <p class="kb-oidc-callback__tip">
        {{ failure || '正在完成 OIDC 登录…' }}
      </p>
    </div>
  </div>
</template>

<style scoped>
.kb-oidc-callback {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 100vh;
}

.kb-oidc-callback__box {
  width: 420px;
  padding: 32px 40px;
  background: var(--kb-color-bg-elevated);
  border-radius: 12px;
  box-shadow: var(--kb-shadow-lg, 0 18px 48px rgb(6 16 48 / 35%));
}

.kb-oidc-callback__tip {
  margin: 16px 0 0;
  font-size: 13px;
  color: #8a94a6;
  text-align: center;
}
</style>
