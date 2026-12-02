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

  const token = readTokenFromHash();
  if (!token) {
    await router.replace(KUBUDDY_LOGIN_PATH);
    return;
  }

  try {
    accessStore.setAccessToken(token);
    const userInfo = await authStore.fetchUserInfo();
    // 暂存的是**已净化**的站内路径（上游同款：写进去之前就净化过）⇒ 不再解码。
    const target =
      readSavedRedirect() ||
      userInfo.homePath ||
      preferences.app.defaultHomePath;
    try {
      sessionStorage.removeItem(OIDC_REDIRECT_STORAGE_KEY);
    } catch {
      // 忽略：清不掉不影响登录
    }
    await router.replace(target);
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
  background: #fff;
  border-radius: 12px;
  box-shadow: 0 18px 48px rgb(6 16 48 / 35%);
}

.kb-oidc-callback__tip {
  margin: 16px 0 0;
  font-size: 13px;
  color: #8a94a6;
  text-align: center;
}
</style>
