import {
  initPreferences,
  preferences,
  updatePreferences,
} from '@kubuddy/preferences';
import { unmountGlobalLoading } from '@kubuddy/utils';

import {
  localeStorageKey,
  pickBootLocale,
  readCachedLocale,
} from './locale-boot';
import { overridesPreferences } from './preferences';

import './styles/global.css';

/**
 * 应用初始化完成之后再进行页面加载渲染
 */
async function initApplication() {
  // name用于指定项目唯一标识
  // 用于区分不同项目的偏好设置以及存储数据的key前缀以及其他一些需要隔离的数据
  const env = import.meta.env.PROD ? 'prod' : 'dev';
  const appVersion = import.meta.env.VITE_APP_VERSION;
  const namespace = `${import.meta.env.VITE_APP_NAMESPACE}-${appVersion}-${env}`;

  // ⚠️ 必须在 initPreferences **之前**读缓存：它内部 merge 时 overrides 的
  //   app.locale('zh-CN') 优先于缓存，随后 saveToCache() 会把 zh-CN 写回缓存
  //   ⇒ 初始化后再读只会读到被覆盖的值（踩过：第一版这么写仍然刷新回退）。
  let cachedLocaleRaw: null | string = null;
  try {
    cachedLocaleRaw = localStorage.getItem(localeStorageKey(namespace));
  } catch {
    /* 存储不可用（隐私模式）时按默认语言走 */
  }

  // app偏好设置初始化
  await initPreferences({
    namespace,
    overrides: overridesPreferences,
  });

  // 把「上次选的语言」再应用一次，让「缓存优先、其次默认值」成立（见 ./locale-boot.ts）。
  const bootLocale = pickBootLocale(
    readCachedLocale(cachedLocaleRaw),
    preferences.app.locale,
  );
  if (bootLocale !== preferences.app.locale) {
    updatePreferences({ app: { locale: bootLocale } });
  }

  // 启动应用并挂载
  // vue应用主要逻辑及视图
  const { bootstrap } = await import('./bootstrap');
  await bootstrap(namespace);

  // 移除并销毁loading
  unmountGlobalLoading();
}

initApplication();
