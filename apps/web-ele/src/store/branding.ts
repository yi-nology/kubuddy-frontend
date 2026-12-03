import type { BrandingConfig } from '#/api/core/anonymous';

import { computed, ref } from 'vue';

import { updatePreferences } from '@kubuddy/preferences';

import { defineStore } from 'pinia';

import { getBranding } from '#/api/core/anonymous';

/**
 * 侧栏 / 登录页的品牌文案缺省值（后端未配置品牌时兜底）。
 *
 * 上游在同位置的口径：路由守卫里 'branding?.title || "Kuboard"'；
 * 复刻端把产品名换成 KuBuddy（改名口径），其余保持上游语义。
 */
const DEFAULT_TITLE = 'KuBuddy';
const DEFAULT_PRODUCT_NAME = 'Kubernetes 多集群管理';

/**
 * 侧栏 logo 缺省值。
 *
 * 上游把 favicon 当 logo 用（index-B2288723.js @53997，img.logo-img 的 :src
 * 就是 branding?.favicon），安装器会把 data URI 写进 DB。复刻端不预置图片
 * ⇒ favicon 为空时回落应用自带静态 logo（/logo.svg，与 #/assets/kubuddy-logo.svg
 * 同图），否则会渲染成空 src 的破图（上游未配置时就是这个结果，我们**有意**不照抄）。
 */
const DEFAULT_LOGO = '/logo.svg';

/**
 * KuBuddy 品牌 store（对应上游 pinia 持久化 store kuboard-kb-global-cache 的
 * branding 字段，见 app-extracted/public/assets/js/index-8E-ewyVQ.js @1603962）。
 *
 * 上游落地链路（同文件 @2021932，App setup）：
 *   取 getConfigBranding() 的 data.data 存进 store ⇒ loadBrandTheme()（品牌色）
 *   ⇒ 取/建 link[rel*=icon] 写 type/rel/href=favicon ⇒ document.title = title
 *   ⇒ 按 gaEnabled 启停 GA；整段挂在 onMounted。
 *
 * 复刻端的落地点与上游的对应关系：
 *  1. 品牌名 → preferences.app.name。**document.title 已有单一写者**：
 *     bootstrap.ts:87-94 的 watchEffect 逐字写
 *     '$t(routeTitle) - preferences.app.name'（dynamicTitle 默认开）
 *     ⇒ 这里改名称，标题自动跟着变（含「路由标题 - 品牌名」后缀），
 *     不再另起一个 document.title 写者去和它抢。
 *  2. 侧栏 logo → preferences.logo.source（vben 布局的单一取数点，
 *     packages/effects/layouts/src/basic/layout.vue:292-303）。
 *     ⚠️ 复刻端在 preferences.ts:36-38 关掉了侧栏品牌块（logo.enable=false）
 *     ⇒ 这一项**当前不渲染**，写入是为了「管理员打开 logo.enable 即刻生效」，
 *     不是已可见的效果（见 docs/ISSUES.md ISSUE-122 ⑧）。
 *  3. favicon → 与上游同款：有品牌图标就换掉页面图标，空值保持原图标。
 *
 * 不移植：GA（复刻端没有）、调色板 paletteId（复刻端没有）、
 * branding.foot 页脚（vben footer 默认关闭，开启后是版权行而非上游的 foot 文本
 * ⇒ 强行开启会造出上游没有的 UI）。
 */
export const useBrandingStore = defineStore('kubuddy-branding', () => {
  const branding = ref<BrandingConfig>({});
  const loaded = ref(false);

  /** 并发去重：App 与登录页可能同时触发加载。 */
  let inflight: null | Promise<void> = null;

  const title = computed(() => branding.value.title || DEFAULT_TITLE);
  const productName = computed(
    () => branding.value.productName || DEFAULT_PRODUCT_NAME,
  );
  const logoUrl = computed(() => branding.value.favicon || DEFAULT_LOGO);

  /** 页脚文案（上游 index-B2288723.js @25637；这里只提供数据，不渲染）。 */
  const foot = computed(() => branding.value.foot ?? '');

  /** 把品牌配置落到 UI 上（品牌名、侧栏 logo 源、favicon）。 */
  function applyBranding() {
    // 1) 品牌名 / 侧栏 logo 源（vben 布局与标题 watchEffect 的取数点）
    updatePreferences({
      app: { name: title.value },
      logo: { source: logoUrl.value },
    });

    // 2) favicon：上游是「有就换成品牌图标」，空值时保持页面原有图标
    const favicon = branding.value.favicon;
    if (favicon) {
      const link =
        document.querySelector("link[rel*='icon']") ??
        document.createElement('link');
      link.setAttribute('type', 'image/x-icon');
      link.setAttribute('rel', 'shortcut icon');
      link.setAttribute('href', favicon);
      document.head.append(link);
    }
  }

  /**
   * 拉取品牌配置（幂等：已加载直接返回，并发共享同一个请求）。
   *
   * 失败静默：/branding 是匿名接口，拉不到（离线、旧后端）时保持应用默认品牌，
   * 不阻塞登录 —— 上游同样没有失败分支。
   */
  function loadBranding(force = false): Promise<void> {
    if (loaded.value && !force) {
      return Promise.resolve();
    }
    if (inflight) {
      return inflight;
    }
    inflight = (async () => {
      try {
        const cfg = await getBranding();
        // 上游未配置时 data 为 null ⇒ 保持空对象（走缺省值），不要写成 null
        branding.value = cfg ?? {};
        loaded.value = true;
        applyBranding();
      } catch {
        // 品牌拉取失败不影响功能：保留缺省品牌
      } finally {
        inflight = null;
      }
    })();
    return inflight;
  }

  /** 登出等场景清空（与其它 store 的 reset 约定一致）。 */
  function reset() {
    branding.value = {};
    loaded.value = false;
  }

  return {
    applyBranding,
    branding,
    foot,
    loadBranding,
    loaded,
    logoUrl,
    productName,
    reset,
    title,
  };
});
