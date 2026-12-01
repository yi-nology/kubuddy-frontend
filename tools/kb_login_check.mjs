#!/usr/bin/env node
/**
 * 登录页对拍门禁（浏览器侧）：把「原版 Java 登录页」的关键要素钉成断言。
 *
 * 背景（ISSUE-072 ⑱）：
 *   vben 重构后的登录页是**模板形态**：左侧 108KB slogan 插画 + 「开箱即用的大型中后台管理系统」
 *   「工程化、高性能、跨组件库的前端模版」等模板广告语 + 恒显的 MFA 提示 + 写死的
 *   「Copyright © 2024 Kuboard」——原版全都没有。
 *   这类「门面不对」不会被路由探针/契约/差分发现 ⇒ 必须单独设门。
 *
 * 断言（对照原版 19080 的实测 DOM，**并按 KuBuddy 的既定差异校正**）：
 *   1. 品牌：KuBuddy logo 图 + 「KuBuddy」标题 + 「Kubernetes 多集群管理」副标题；
 *   2. 表单：占位符「用户名：」「请输入密码」；
 *   3. 按钮：「重置」+「登录」；
 *   4. 底部链接：指向**本站**（https://yi-nology.github.io/kubuddy）——
 *      原版指向上游 kuboard.cn，KuBuddy 侧已切本站（既定差异，不是缺陷）；
 *   5. 右上角：版本号链接 = **产品版本**形态（vX.Y.Z，如 v0.1.0）——
 *      原版那里是上游基线（4 段 v4.3.3.0）；两个版本号语义分离后，
 *      KuBuddy 对外只显示自己的产品版本；
 *   6. **不得**出现 vben 模板广告语；
 *   7. **不得**在非 MFA 场景显示「已开启多因素认证」；
 *   8. 不得出现字面量 <xxx:yyy> 标签（图标被当原生标签渲染）；
 *   9. 不得有外网图标请求（api.iconify.design / api.simplesvg.com）；
 *  10. 登录页**不得**加载 vben 表单引擎 chunk（use-vben-form）——它只服务表格页的搜索表单。
 *
 * 用法: node tools/kb_login_check.mjs [--base http://127.0.0.1:19090]
 */
import { chromium } from 'playwright';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : def;
}

const BASE = arg('base', 'http://127.0.0.1:19090');

const failures = [];
const assert = (cond, msg) => {
  if (!cond) {
    failures.push(msg);
  }
};

const loaded = [];
const cdn = [];

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('response', (res) => {
  const u = res.url();
  if (/\.(js|css)(\?|$)/.test(u)) {
    loaded.push(u.split('/').pop());
  }
  if (/simplesvg|iconify\.design/.test(u)) {
    cdn.push(u.slice(0, 120));
  }
});

await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3000);

const dom = await page.evaluate(() => {
  const text = document.body.innerText || '';
  return {
    buttons: [...document.querySelectorAll('button')]
      .map((b) => (b.innerText || '').trim())
      .filter(Boolean),
    links: [...document.querySelectorAll('a')]
      .map((a) => (a.innerText || '').trim())
      .filter(Boolean),
    literalTags: [...document.querySelectorAll('*')]
      .filter((el) => el.tagName.toLowerCase().includes(':'))
      .map((el) => el.tagName.toLowerCase()),
    logo: document.querySelector('.kb-login__logo')?.getAttribute('src') || '',
    placeholders: [...document.querySelectorAll('input')].map(
      (i) => i.placeholder,
    ),
    subtitle:
      document.querySelector('.kb-login__subtitle')?.textContent?.trim() || '',
    text,
    title:
      document.querySelector('.kb-login__title')?.textContent?.trim() || '',
    title_: document.title,
  };
});

const out = { base: BASE, dom, cdn, failures };

assert(dom.title === 'KuBuddy', '品牌标题不是「KuBuddy」，实际：' + dom.title);
assert(
  dom.subtitle === 'Kubernetes 多集群管理',
  '副标题不是「Kubernetes 多集群管理」，实际：' + dom.subtitle,
);
assert(dom.logo.length > 0, '缺少 KuBuddy logo 图片');
assert(
  dom.placeholders.includes('用户名：'),
  '缺少占位符「用户名：」，实际：' + JSON.stringify(dom.placeholders),
);
assert(
  dom.placeholders.includes('请输入密码'),
  '缺少占位符「请输入密码」，实际：' + JSON.stringify(dom.placeholders),
);
assert(
  dom.buttons.includes('重置'),
  '缺少「重置」按钮，实际：' + JSON.stringify(dom.buttons),
);
assert(
  dom.buttons.includes('登录'),
  '缺少「登录」按钮，实际：' + JSON.stringify(dom.buttons),
);
assert(
  dom.links.some((l) => l.startsWith('https://yi-nology.github.io/kubuddy')),
  '缺少指向本站的底部链接（KuBuddy 侧已从上游 kuboard.cn 切本站），实际：' +
    JSON.stringify(dom.links),
);
assert(
  !dom.links.includes('https://kuboard.cn'),
  '底部链接仍指向上游 kuboard.cn，实际：' + JSON.stringify(dom.links),
);
assert(
  // 右上角是**产品版本**（3 段：v0.1.0），不是上游基线（4 段：v4.3.3.0）——
  // 两个版本号语义分离后，这里只允许出现产品版本形态。
  dom.links.some((l) => /^v?\d+\.\d+\.\d+$/.test(l)),
  '缺少右上角版本号链接（产品版本形态 vX.Y.Z），实际：' +
    JSON.stringify(dom.links),
);
assert(!dom.text.includes('开箱即用'), '出现了 vben 模板广告语「开箱即用」');
assert(!dom.text.includes('前端模版'), '出现了 vben 模板广告语「前端模版」');
assert(
  !dom.text.includes('Copyright'),
  '出现了 vben 的 Copyright 版权行（原版没有）',
);
assert(
  !dom.text.includes('多因素认证'),
  '非 MFA 场景显示了「已开启多因素认证」提示',
);
assert(
  dom.literalTags.length === 0,
  '出现字面量图标标签：' + JSON.stringify(dom.literalTags),
);
assert(cdn.length === 0, '登录页发起了外网图标请求：' + cdn.join(' | '));
assert(
  !loaded.some((n) => n.startsWith('use-vben-form')),
  '登录页仍加载 vben 表单引擎 chunk（use-vben-form）——它只服务表格页的搜索表单',
);

console.log(JSON.stringify(out, null, 2));
await browser.close();

if (failures.length > 0) {
  console.error('\nLOGIN_CHECK_FAIL（' + failures.length + ' 条）：');
  for (const f of failures) {
    console.error('  - ' + f);
  }
  process.exit(1);
}
console.log('LOGIN_CHECK_OK');
