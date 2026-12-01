#!/usr/bin/env node
/**
 * KuBuddy vben 版前端 —— 登录链路冒烟自测。
 *
 * 用法: node tools/kb_smoke.mjs [--base http://127.0.0.1:5173] [--user admin] [--pass Kuboard123]
 *
 * 验收点:
 *  1. /login 可达且渲染出用户名/口令输入框
 *  2. 登录成功后跳到首页（/home/index）
 *  3. 侧边菜单由后端 login-menu 驱动并渲染出后端下发的菜单项
 *  4. 记录控制台错误与失败请求（供判据取证）
 */
import { chromium } from 'playwright';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : def;
}

const BASE = arg('base', 'http://127.0.0.1:5173');
const USER = arg('user', 'admin');
const PASS = arg('pass', 'Kuboard123');

const consoleErrors = [];
const failedRequests = [];

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

page.on('console', (msg) => {
  if (msg.type() === 'error') consoleErrors.push(msg.text().slice(0, 300));
});
page.on('requestfailed', (req) => {
  failedRequests.push(
    `${req.method()} ${req.url().slice(0, 160)} :: ${req.failure()?.errorText}`,
  );
});
page.on('response', (res) => {
  if (res.status() >= 400) {
    failedRequests.push(`HTTP ${res.status()} ${res.url().slice(0, 160)}`);
  }
});

const result = { base: BASE, steps: [] };

// 1) 打开登录页
await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1500);

const userInput = page.locator('input[type="text"], input:not([type])').first();
const passInput = page.locator('input[type="password"]').first();
result.steps.push({
  step: 'login-page',
  hasUserInput: (await userInput.count()) > 0,
  hasPassInput: (await passInput.count()) > 0,
  url: page.url(),
});

// 2) 填表并提交
await userInput.fill(USER);
await passInput.fill(PASS);
const submit = page
  .locator(
    'button[type="submit"], button:has-text("登录"), button:has-text("Sign in")',
  )
  .first();
await submit.click();

// 3) 等跳转
let landed = '';
try {
  await page.waitForURL((u) => !u.pathname.includes('/login'), {
    timeout: 20000,
  });
  landed = page.url();
} catch {
  landed = page.url();
}
await page.waitForTimeout(2500);

result.steps.push({
  step: 'after-login',
  url: landed,
  title: await page.title(),
});

// 4) 菜单渲染检查（后端下发的菜单标题）
const menuTitles = [
  '首页',
  'Kubernetes 集群',
  '集群管理',
  '集群资源',
  '名称空间',
];
const bodyText = await page
  .locator('body')
  .innerText()
  .catch(() => '');
const found = menuTitles.filter((t) => bodyText.includes(t));
result.steps.push({
  step: 'menu',
  found,
  missing: menuTitles.filter((t) => !bodyText.includes(t)),
  sidebarTextLen: bodyText.length,
});

result.consoleErrors = consoleErrors.slice(0, 15);
result.failedRequests = failedRequests.slice(0, 15);

await page.screenshot({
  path: '/tmp/kb_vben_after_login.png',
  fullPage: false,
});
console.log(JSON.stringify(result, null, 2));

await browser.close();
