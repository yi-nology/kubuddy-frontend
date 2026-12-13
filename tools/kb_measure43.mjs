#!/usr/bin/env node
/**
 * 43 环境对拍测量（本机 Playwright，直连两侧）。
 * 用法：node measure_pw.mjs --base http://10.60.226.43:30895 --side orig --out /tmp/pw-orig.json \
 *          --user admin --pass 'xxx'
 */
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

function arg(n, d) {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 ? process.argv[i + 1] : d;
}
const BASE = (arg('base', '') || '').replace(/\/$/, '');
const SIDE = arg('side', '?');
const OUT = arg('out', '');
// 凭据只从文件 source（KEY=VALUE），不走命令行参数、不打印。
const CREDS = arg('creds', '');
function readCreds(path) {
  if (!path) return {};
  const out = {};
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (m) out[m[1]] = m[2];
  }
  return out;
}
const CRED = readCreds(CREDS);
const USER = arg('user', CRED.KUBUDDY_ADMIN_USER || 'admin');
const PASS = arg('pass', CRED.KUBUDDY_ADMIN_PASSWORD || '');
// 本机只装了完整版 chromium（没有 headless shell）⇒ 显式指定可执行文件。
const EXE = arg('exe', '') || chromium.executablePath();

const MEASURE = () => {
  const vis = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const T = (el) =>
    (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
  const main = document.querySelector('main') || document.body;
  const ms = getComputedStyle(main);
  const mr = main.getBoundingClientRect();
  const card = document.querySelector('main .filter, main .kb-list-filter');
  const cs = card ? getComputedStyle(card) : null;
  const cr = card ? card.getBoundingClientRect() : null;
  const tbl = document.querySelector('.vxe-table, .el-table');
  const tr = tbl ? tbl.getBoundingClientRect() : null;
  const ths = [...document.querySelectorAll('th')]
    .map((t) => {
      const r = t.getBoundingClientRect();
      return {
        t: T(t).slice(0, 10),
        w: Math.round(r.width),
        x: Math.round(r.x),
      };
    })
    .filter((c) => c.w > 0 && (!tr || c.x >= tr.x - 4))
    .sort((a, b) => a.x - b.x);
  const seen = new Set();
  const cols = [];
  for (const c of ths) {
    const key = c.t + '=' + c.w;
    if (seen.has(key)) break;
    seen.add(key);
    cols.push(key);
  }
  const pg = document.querySelector('.table-pager, .el-pagination, .vxe-pager');
  const rows = [
    ...document.querySelectorAll('.vxe-body--row, .el-table__row'),
  ].filter(vis);
  const r0 = rows[0];
  const tds = r0 ? [...r0.querySelectorAll('td')] : [];
  const html = (i) => (tds[i] ? tds[i].innerHTML.slice(0, 300) : '');
  const aside = document.querySelector('aside, .el-aside');
  return {
    title: document.title,
    sidebar: aside ? Math.round(aside.getBoundingClientRect().width) : 0,
    main: {
      x: Math.round(mr.x),
      w: Math.round(mr.width),
      padL: ms.paddingLeft,
      padR: ms.paddingRight,
    },
    scope: cr
      ? {
          x: Math.round(cr.x),
          w: Math.round(cr.width),
          padL: cs.paddingLeft,
          mr: cs.marginRight,
        }
      : null,
    table: tr ? { x: Math.round(tr.x), w: Math.round(tr.width) } : null,
    cols,
    pager: pg ? T(pg).slice(0, 40) : '',
    labels: [...main.querySelectorAll('.el-form-item__label')].map((e) =>
      e.innerText.trim(),
    ),
    rowCount: rows.length,
    readyHtml: html(5),
    statusHtml: html(6),
    restartHtml: html(7),
  };
};

const browser = await chromium.launch({
  headless: true,
  ...(EXE ? { executablePath: EXE } : {}),
});
const ctx = await browser.newContext({
  viewport: { width: 1600, height: 900 },
  locale: 'zh-CN',
});
const page = await ctx.newPage();
try {
  await page.goto(BASE + '/login', {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  await page.waitForSelector('input[type="password"]', { timeout: 60000 });
  await page.fill('input[type="text"]:not([readonly])', USER);
  await page.fill('input[type="password"]', PASS);
  await page.click('button:has-text("登录"), button:has-text("Login")');
  await page
    .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 30000 })
    .catch(() => {});
  await page.waitForTimeout(15000);
  if (/\/login/.test(new URL(page.url()).pathname)) {
    const hint = await page
      .locator('.el-form-item__error, .el-message, [class*=error]')
      .first()
      .innerText()
      .catch(() => '');
    console.error('[login] first failed; hint=' + hint.slice(0, 160));
    const dump = await page.evaluate(() => ({
      url: location.pathname,
      inputs: [...document.querySelectorAll('input')].map((i) => ({
        type: i.type,
        name: i.name,
        ph: i.placeholder,
        val: (i.value || '').length,
        disabled: i.disabled,
        visible: !!i.offsetParent,
      })),
      buttons: [...document.querySelectorAll('button')].map((b) => ({
        t: (b.innerText || '').trim().slice(0, 20),
        disabled: b.disabled,
        type: b.type,
        visible: !!b.offsetParent,
      })),
      forms: document.forms.length,
    }));
    console.error('[login] dump=' + JSON.stringify(dump).slice(0, 700));
    await page.fill('input[type=password]', 'Kuboard123');
    await page.click('button:has-text("登录"), button:has-text("Login")');
    await page.waitForTimeout(4000);
    console.error(
      '[login] retryDefault still=' +
        /\/login/.test(new URL(page.url()).pathname),
    );
  }
  // 中文（原版默认 en）
  await page
    .evaluate(() => {
      const g = JSON.parse(localStorage.getItem('kuboard-global') || '{}');
      g.language = 'zh';
      localStorage.setItem('kuboard-global', JSON.stringify(g));
    })
    .catch(() => {});
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(6000);
  await page.goto(BASE + '/k8s/api/pods', {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  await page
    .waitForFunction(
      () =>
        document.querySelectorAll('.vxe-body--row, .el-table__row').length > 0,
      { timeout: 60000 },
    )
    .catch(() => {});
  await page.waitForTimeout(4000);
  const out = await page.evaluate(MEASURE);
  const { writeFileSync } = await import('node:fs');
  if (OUT) writeFileSync(OUT, JSON.stringify(out, null, 1));
  console.log(JSON.stringify(out, null, 1));
} finally {
  await browser.close();
}
