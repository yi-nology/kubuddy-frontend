#!/usr/bin/env node
/**
 * KuBuddy —— 资源详情页语义探针（原版 ↔ 复刻）。
 *
 * 与 kb_ab_capture.mjs 的分工：那个采「列表页」指纹；这个走**真实用户路径**进详情：
 *   列表页 → 点第一行（名称链接 / 「查看」按钮）→ 详情页 → 逐个点页签（详情 / YAML / 关联资源）
 * 每页记录：URL、按钮、区块标题、字段标签、正文文本（用于人工比对语义）。
 *
 * 口径前提（20 环境实测）：首屏分包要 30–90s 才渲染 ⇒ 全部等待都放宽 + 导航失败重试。
 *
 * 用法：
 *   node tools/kb_detail_probe.mjs --base http://10.10.10.22:30893 --side mine \
 *     --lists /k8s/api/pods,/k8s/apps/deployments --out /tmp/detail-mine.json
 */
import { mkdirSync, writeFileSync } from 'node:fs';

import { chromium } from 'playwright';

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : def;
}

const BASE = (arg('base', '') || '').replace(/\/$/, '');
const SIDE = arg('side', 'mine');
const USER = arg('user', 'admin');
const PASS = arg('pass', process.env.KB_PASS || '');
const OUT = arg('out', '/tmp/detail.json');
const SHOTS = arg('shots', '');
const LISTS = arg('lists', '/k8s/api/pods,/k8s/apps/deployments').split(',');
/**
 * 直接访问的详情页 URL 列表（可选）。
 *
 * ⚠️ 为什么需要它：43 复刻侧有个集群（k8s-226-120）的 apiserver 凭据失效，
 * 列表页为**所有**集群拉 namespaces 时会收到上游透传的 401；
 * 而复刻前端（原版同构）对任何 401 都全局登出 ⇒ 采集器停在登录页。
 * 直接进详情页可绕开该列表页副作用。
 */
const DETAIL_URLS = arg('detail-urls', '').split(',').filter(Boolean);
const EXE = arg('exe', '');
const GOTO_TIMEOUT = Number(arg('goto-timeout', '120000'));
const LOGIN_WAIT = Number(arg('login-wait', '120000'));

const browser = await chromium.launch({
  headless: true,
  ...(EXE ? { executablePath: EXE } : {}),
});
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  locale: 'zh-CN',
  extraHTTPHeaders: { 'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8' },
});
const page = await ctx.newPage();
const consoleErrors = [];
page.on('console', (m) => {
  if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 200));
});

async function gotoRetry(url, attempts = 3) {
  for (let i = 1; i <= attempts; i += 1) {
    try {
      await page.goto(url, {
        waitUntil: 'domcontentloaded',
        timeout: GOTO_TIMEOUT,
      });
      return true;
    } catch (e) {
      if (i === attempts) {
        console.error(
          '[goto-fail]',
          url,
          String(e.message || e).split('\n')[0],
        );
        return false;
      }
      await page.waitForTimeout(2000);
    }
  }
  return false;
}

async function login() {
  await gotoRetry(BASE + '/login', 2);
  await page
    .evaluate(() => {
      try {
        localStorage.setItem('kuboard-global.language', 'zh');
      } catch {}
    })
    .catch(() => {});
  await page
    .locator('input[type="password"]')
    .first()
    .waitFor({ state: 'visible', timeout: LOGIN_WAIT });
  await page
    .locator('input[type="text"], input:not([type])')
    .first()
    .fill(USER, { timeout: 60000 });
  await page
    .locator('input[type="password"]')
    .first()
    .fill(PASS, { timeout: 60000 });
  await page
    .locator('button[type="submit"], button:has-text("登录")')
    .first()
    .click({ timeout: 30000 });
  await page
    .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 90000 })
    .catch(() => {});
  await page.waitForTimeout(1500);
  if (/\/login/.test(page.url())) throw new Error('登录失败，仍停在 /login');
}

async function snapshot() {
  return await page.evaluate(() => {
    const norm = (s) => (s || '').replace(/\s+/g, ' ').trim();
    const visible = (el) => {
      const r = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      return (
        r.width > 0 &&
        r.height > 0 &&
        st.visibility !== 'hidden' &&
        st.display !== 'none'
      );
    };
    const inRow = (el) => Boolean(el.closest('tbody, tr'));
    const buttons = [...document.querySelectorAll('button')]
      .filter((b) => visible(b) && !inRow(b))
      .map((b) => norm(b.innerText || b.getAttribute('aria-label') || b.title))
      .filter(Boolean);
    const heads = [
      ...document.querySelectorAll('h1, h2, h3, h4, .el-descriptions__title'),
    ]
      .filter(visible)
      .map((h) => norm(h.innerText))
      .filter(Boolean);
    const labels = [
      ...document.querySelectorAll(
        '.el-descriptions__label, .el-form-item__label, th, dt',
      ),
    ]
      .filter(visible)
      .map((x) => norm(x.innerText))
      .filter(Boolean);
    const body = norm(document.body.innerText).slice(0, 4000);
    return {
      url: location.pathname + location.search,
      buttons,
      heads,
      labels,
      body,
    };
  });
}

const result = {
  side: SIDE,
  base: BASE,
  ts: new Date().toISOString(),
  pages: [],
};
await login();

/**
 * 采一页详情：URL 已在页面上时直接采样；否则先从列表页点进去。
 *
 * @param item 采集结果容器（就地填 detail / tabs / entered）。
 * @param listPath 列表页路径（直连模式下只用于命名与回跳）。
 * @param directUrl 直接进入的详情页 URL（可空）。
 */
async function collectDetail(item, listPath, directUrl) {
  if (directUrl) {
    await gotoRetry(BASE + directUrl);
    await page.waitForTimeout(4000);
    item.entered = true;
  } else {
    await gotoRetry(BASE + listPath);
    await page
      .locator('tbody tr')
      .first()
      .waitFor({ state: 'visible', timeout: 120000 })
      .catch(() => {});
    await page.waitForTimeout(2500);
    item.listUrl = page.url();

    let entered = false;
    const listSegs = listPath.split('/').filter(Boolean).length;
    // 原版行名 = button.kb-object-name__link；复刻 = 行内「查看」按钮 / 链接。
    // 首行可能是缓存里的「已删除对象」⇒ 落到 not found 就换下一行。
    for (let rowIndex = 0; rowIndex < 3 && !entered; rowIndex += 1) {
      const candidates = [
        'button.kb-object-name__link',
        'a',
        'button:has-text("查看"), a:has-text("查看"), span:has-text("查看")',
      ];
      for (const selector of candidates) {
        try {
          const target = page
            .locator('tbody tr')
            .nth(rowIndex)
            .locator(selector)
            .first();
          if ((await target.count()) === 0) continue;
          await target.click({ timeout: 20000 });
          await page.waitForTimeout(2500);
          const segs = new URL(page.url()).pathname
            .split('/')
            .filter(Boolean).length;
          if (segs <= listSegs) continue;
          const bodyText =
            (await page
              .locator('body')
              .innerText()
              .catch(() => '')) || '';
          if (/not found|不存在|NotFound/i.test(bodyText)) {
            await gotoRetry(BASE + listPath);
            await page
              .locator('tbody tr')
              .first()
              .waitFor({ state: 'visible', timeout: 60000 })
              .catch(() => {});
            await page.waitForTimeout(1500);
            break;
          }
          entered = true;
          break;
        } catch {
          /* 换下一种入口 */
        }
      }
    }
    item.entered = entered;
  }
  await page
    .locator('tbody tr, .el-descriptions__label')
    .first()
    .waitFor({ state: 'visible', timeout: 60000 })
    .catch(() => {});
  await page.waitForTimeout(2000);

  item.detail = await snapshot();
  if (SHOTS) {
    mkdirSync(SHOTS, { recursive: true });
    await page
      .screenshot({
        path:
          SHOTS +
          '/detail-' +
          SIDE +
          '-' +
          listPath.replace(/[^\w]+/g, '_') +
          '.png',
        fullPage: false,
      })
      .catch(() => {});
  }

  item.tabs = [];
  const tabNames = ['详情', 'YAML', '关联资源', '网络'];
  for (const tabName of tabNames) {
    const tab = page.locator('button:has-text("' + tabName + '")').first();
    if ((await tab.count().catch(() => 0)) === 0) continue;
    const active = await tab
      .evaluate((el) => /primary|active/.test(el.className || ''))
      .catch(() => false);
    if (!active) {
      await tab.click({ timeout: 20000 }).catch(() => {});
      await page.waitForTimeout(2500);
    }
    item.tabs.push({ name: tabName, ...(await snapshot()) });
  }
}

/** 列表模式：从列表页点进第一行。 */
for (const listPath of LISTS) {
  const item = { listPath, error: '' };
  try {
    await collectDetail(item, listPath, '');
  } catch (e) {
    item.error = String(e.message || e).split('\n')[0];
  }
  result.pages.push(item);
}

/** 直连模式：直接访问给定的详情页 URL。 */
for (const url of DETAIL_URLS) {
  const item = { listPath: url, error: '' };
  try {
    await collectDetail(item, url, url);
  } catch (e) {
    item.error = String(e.message || e).split('\n')[0];
  }
  result.pages.push(item);
}

result.consoleErrors = consoleErrors;
mkdirSync(OUT.replace(/\/[^/]+$/, ''), { recursive: true });
writeFileSync(OUT, JSON.stringify(result, null, 2));
console.log('[done]', SIDE, 'pages=', result.pages.length, 'out=', OUT);
for (const p of result.pages) {
  console.log(
    ' -',
    p.listPath,
    'entered=' + p.entered,
    'tabs=' + (p.tabs || []).map((t) => t.name).join('/'),
    p.error ? 'ERR:' + p.error : '',
  );
}
await browser.close();
