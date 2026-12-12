/**
 * 「检测到新版本」提示（对齐原版 Java Kuboard 的 App setup）。
 *
 * 原版口径（v4.3.7.2 bundle 反查，index-8E-ewyVQ.js）：
 *   · 启动时取最新版本：`GET https://addons.kuboard.cn/kuboard-latest-version-v4.json?r=<rand>`，
 *     超时 2s、不带凭据、失败静默；
 *   · 响应取 `data.v4.channel.latest.version` 与 `data.v4.releaseNote`（升级说明链接，
 *     必须是 http(s) 才渲染成链接）；
 *   · 条件：最新版本 semver **大于**当前版本，且不等于「已忽略的版本」⇒ 弹提示；
 *   · 提示：`ElNotification{ title:'检测到新版本', position:'bottom-left',
 *     type:'info', duration:0 }`（duration=0 ⇒ 不自动关闭），正文含升级链接
 *     （`当前最新的版本是 {v}，点击此处前往升级。`）与右下角「忽略此版本」
 *     （点了记下忽略版本 + toast「不再提示升级到此版本 {v}」）；
 *   · `/logs/` 与 `/console/` 开头��路径跳过检测。
 *
 * 复刻差异：**版本源换成 KuBuddy 自己的 GitHub Releases**
 * （`yi-nology/kubuddy-service`，与后端 CHANGELOG / 前端 package.json 同版本号），
 * 其余交互与文案与原版一致。
 */
import { h } from 'vue';

import { ElMessage, ElNotification } from '#/adapter/element-plus';

/** 最新版本来源：KuBuddy 服务端仓的 GitHub Releases（tag_name + html_url）。 */
const LATEST_RELEASE_URL =
  'https://api.github.com/repos/yi-nology/kubuddy-service/releases/latest';

/** 「已忽略的版本」在本地存储里的键。 */
const IGNORED_VERSION_KEY = 'kubuddy-ignored-version';

/** 版本号归一：去掉 v 前缀与空白。 */
function normalizeVersion(version: string): string {
  return (version ?? '').trim().replace(/^v/i, '');
}

/**
 * 比较两个点分版本号（只比数字段，缺位当 0）。
 *
 * 返回 1 = a 新于 b，-1 = a 旧于 b，0 = 相同。
 */
export function compareVersion(a: string, b: string): number {
  const pa = normalizeVersion(a)
    .split('.')
    .map((part) => Number.parseInt(part, 10) || 0);
  const pb = normalizeVersion(b)
    .split('.')
    .map((part) => Number.parseInt(part, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

/**
 * 是否该弹「检测到新版本」。
 *
 * 条件与原版一致：最新版本比当前版本新，且不等于已忽略的版本。
 */
export function shouldPromptForVersion(params: {
  current: string;
  ignored?: null | string;
  latest: string;
}): boolean {
  const { current, ignored, latest } = params;
  if (!latest) return false;
  if (ignored && normalizeVersion(ignored) === normalizeVersion(latest)) {
    return false;
  }
  return compareVersion(latest, current) > 0;
}

/** 只有 http(s) 才当链接渲染（与原版 qLe 同口径）。 */
function safeReleaseUrl(url: unknown): string {
  return typeof url === 'string' && /^https?:\/\//i.test(url) ? url : '';
}

/**
 * 启动时检查新版本并按原版形态提示。
 *
 * 在 App 根组件里调用一次即可（与原版 App setup 同位置）。
 */
export function useNewVersionNotice() {
  /** 当前版本号（构建时由 vite 注入，根 package.json 的 version）。 */
  const currentVersion = normalizeVersion(
    import.meta.env.VITE_APP_VERSION ?? '',
  );

  async function checkLatestVersion(): Promise<void> {
    // 原版：日志 / 控制台页面不做版本检测。
    const path = location.pathname;
    if (path.indexOf('/logs/') === 0 || path.indexOf('/console/') === 0) return;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2000);
      const response = await fetch(LATEST_RELEASE_URL, {
        headers: { Accept: 'application/vnd.github+json' },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!response.ok) return;
      const data: any = await response.json();
      // 展示与存储都用**原始版本串**（原版如此，提示里带 v 前缀）；
      // 只有比较时才归一化。
      const latestRaw = String(data?.tag_name ?? '').trim();
      const latest = normalizeVersion(latestRaw);
      const ignored = localStorage.getItem(IGNORED_VERSION_KEY);
      if (
        !shouldPromptForVersion({ current: currentVersion, ignored, latest })
      ) {
        return;
      }
      const releaseUrl = safeReleaseUrl(data?.html_url);
      const notify = ElNotification({
        title: '检测到新版本',
        message: h('div', [
          h('div', { style: 'margin-top: 20px;' }),
          h(
            'a',
            {
              href: releaseUrl,
              target: '_blank',
              rel: 'noopener noreferrer',
              style: 'text-decoration: none; color: var(--el-color-primary)',
            },
            `当前最新的版本是 ${latestRaw}，点击此处前往升级。`,
          ),
          h(
            'div',
            {
              style:
                'margin: 20px 0; padding: 10px 10px 0px 0; cursor: pointer; ' +
                'text-align: right; color: var(--el-text-color-secondary)',
              onClick: () => {
                localStorage.setItem(IGNORED_VERSION_KEY, latestRaw);
                ElMessage.success(`不再提示升级到此版本 ${latestRaw}`);
                notify.close();
              },
            },
            '忽略此版本',
          ),
        ]),
        position: 'bottom-left',
        type: 'info',
        duration: 0,
      });
    } catch {
      // 版本检查失败一律静默（原版同款：.catch(() => {})）。
    }
  }

  return { checkLatestVersion, compareVersion };
}
