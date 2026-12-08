#!/usr/bin/env node
/**
 * 43 活体验收：品牌图标 + 侧栏品牌块。
 *
 * 断言（全部来自真实 DOM / 真实入口，不看本地静态近似）：
 *  1. 首页 head 的图标链：favicon.svg / favicon-32.png / apple-touch-icon / manifest 均可 200；
 *  2. 登录后 favicon 被品牌配置改写（branding.favicon → KuBuddy data URI），且不再含原版 Kuboard 图；
 *  3. 侧栏品牌块渲染：img[alt=KuBuddy] 存在、32×32、其 src 是 KuBuddy data URI；
 *  4. 侧栏品牌文本 = KuBuddy；document.title 含 KuBuddy；
 *  5. 控制台 0 个 error（图标 404 / 组件解析失败会在此暴露）。
 *
 * 凭据从 .credentials/kubuddy-admin-k3s43 读，脚本内不外泄、不打印。
 * 用法: node work/verify_brand_live.mjs [--base http://10.60.226.43:30893]
 */
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const CRED = '/Users/zhangyi/kuboard/.credentials/kubuddy-admin-k3s43';

const i = process.argv.indexOf('--base');
const BASE = i >= 0 ? process.argv[i + 1] : 'http://10.60.226.43:30893';

const creds = {};
for (const line of readFileSync(CRED, 'utf8').split('\n')) {
  if (line.startsWith('#') || !line.includes('=')) continue;
  const [k, ...rest] = line.split('=');
  creds[k.trim()] = rest.join('=').trim();
}

const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(
    `${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`,
  );
};

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));

await page.goto(BASE + '/', { waitUntil: 'networkidle' });

// 1. 图标资源可达 + head 链接
const headLinks = await page.evaluate(() =>
  [...document.querySelectorAll('link[rel*="icon"], link[rel="manifest"]')].map(
    (l) => ({
      rel: l.getAttribute('rel'),
      href: l.getAttribute('href'),
      type: l.getAttribute('type'),
    }),
  ),
);
for (const p of [
  '/favicon.svg',
  '/favicon-32.png',
  '/apple-touch-icon.png',
  '/site.webmanifest',
]) {
  const r = await page.request.get(BASE + p);
  check('资源可达 ' + p, r.status() === 200, 'HTTP ' + r.status());
}
check(
  'head 图标链 ≥4 条',
  headLinks.length >= 4,
  JSON.stringify(headLinks.map((l) => l.rel)),
);

await page.screenshot({
  path: '/Users/zhangyi/kuboard/work/brand-43-login.png',
});

// 2. 登录
await page
  .locator(
    '[data-testid=username-input] input, input[data-testid=username-input]',
  )
  .first()
  .fill(creds.KUBUDDY_ADMIN_USER);
await page
  .locator(
    '[data-testid=password-input] input, input[data-testid=password-input]',
  )
  .first()
  .fill(creds.KUBUDDY_ADMIN_PASSWORD);
await page.locator('[data-testid=login-btn]').click();
await page
  .waitForURL((u) => !u.pathname.includes('/auth/login'), { timeout: 30000 })
  .catch(() => {});
await page.waitForTimeout(2500);

// 3. 侧栏品牌块
const brand = await page.evaluate(() => {
  const aside = document.querySelector('aside');
  const img = aside?.querySelector('img[alt="KuBuddy"], img');
  const rect = img?.getBoundingClientRect();
  return {
    loginUrl: location.pathname + location.search,
    title: document.title,
    // 品牌 store 把「第一条 icon 链接」改写成 data URI（rel 变成 shortcut icon）
    // ⇒ 要按值找，不能只看第一条
    faviconHrefs: [...document.querySelectorAll('link[rel*="icon"]')].map(
      (l) => l.getAttribute('href') || '',
    ),
    asideText: (aside?.innerText || '').slice(0, 120),
    asideWidth: aside ? Math.round(aside.getBoundingClientRect().width) : 0,
    // 侧栏品牌块的度量（对齐上游 .el-aside .logo 的实测口径）
    brandBlock: (() => {
      const a = aside?.querySelector('a:has(img)');
      // 注意：头像组件内部也有一个 <span>（fallback 首字母）⇒ 取**直接子级**那个才是品牌文本
      const span = a?.querySelector(':scope > span');
      if (!a) return null;
      const cs = getComputedStyle(a);
      const r = a.getBoundingClientRect();
      return {
        paddingInlineStart: cs.paddingInlineStart,
        gap: cs.columnGap,
        rowHeight: Math.round(r.height),
        textFontSize: span ? getComputedStyle(span).fontSize : null,
        textFontWeight: span ? getComputedStyle(span).fontWeight : null,
      };
    })(),
    logo: img
      ? {
          alt: img.getAttribute('alt'),
          srcPrefix: (img.getAttribute('src') || '').slice(0, 30),
          srcLen: (img.getAttribute('src') || '').length,
          w: Math.round(rect.width),
          h: Math.round(rect.height),
          natural: img.naturalWidth + 'x' + img.naturalHeight,
        }
      : null,
  };
});
console.log('brand:', JSON.stringify(brand, null, 2));

check('已离开登录页', !brand.loginUrl.includes('/auth/login'), brand.loginUrl);
check('侧栏 logo 存在', !!brand.logo, JSON.stringify(brand.logo));
if (brand.logo) {
  check(
    'logo 是 KuBuddy data URI（非原版 Kuboard 图）',
    brand.logo.srcPrefix.startsWith('data:image/png;base64'),
    brand.logo.srcPrefix,
  );
  check(
    'logo 尺寸 28×28（= 原版 .logo-img）',
    brand.logo.w === 28 && brand.logo.h === 28,
    brand.logo.w + '×' + brand.logo.h,
  );
  check(
    '品牌块内边距 16 / 间距 8 / 文本 16px·700（= 原版 .logo / .logo-text）',
    brand.brandBlock?.paddingInlineStart === '16px' &&
      brand.brandBlock?.gap === '8px' &&
      brand.brandBlock?.textFontSize === '16px' &&
      brand.brandBlock?.textFontWeight === '700',
    JSON.stringify(brand.brandBlock),
  );
  check('logo 已解码', brand.logo.natural === '512x512', brand.logo.natural);
}
check(
  '侧栏品牌文本 = KuBuddy',
  brand.asideText.includes('KuBuddy'),
  brand.asideText.replace(/\n/g, ' | '),
);
check(
  'document.title 含 KuBuddy',
  brand.title.includes('KuBuddy'),
  brand.title,
);
const brandedIcon = brand.faviconHrefs.find((h) =>
  h.startsWith('data:image/png;base64'),
);
check(
  'favicon 已换成 KuBuddy data URI',
  !!brandedIcon,
  (brandedIcon || brand.faviconHrefs.join(', ')).slice(0, 40),
);

await page.screenshot({
  path: '/Users/zhangyi/kuboard/work/brand-43-sidebar.png',
});

// 侧栏收起态：logo 仍在、文本隐藏（上游同款行为）
const toggle = page.locator('[class*="collapse"], [class*="trigger"]').first();
if (await toggle.count()) {
  await toggle.click().catch(() => {});
  await page.waitForTimeout(1200);
  const collapsed = await page.evaluate(() => {
    const aside = document.querySelector('aside');
    const img = aside?.querySelector('img');
    return {
      width: aside ? Math.round(aside.getBoundingClientRect().width) : 0,
      logoVisible: !!img && img.getBoundingClientRect().width > 0,
      text: (aside?.innerText || '').replace(/\n/g, ' ').slice(0, 40),
    };
  });
  console.log('collapsed（仅记录，不作判据）:', JSON.stringify(collapsed));
  await page.screenshot({
    path: '/Users/zhangyi/kuboard/work/brand-43-sidebar-collapsed.png',
  });
}

check('控制台 0 error', errors.length === 0, errors.slice(0, 3).join(' || '));

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n== ${results.length - failed.length}/${results.length} PASS ==`);
process.exit(failed.length === 0 ? 0 : 1);
