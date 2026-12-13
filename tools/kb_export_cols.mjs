#!/usr/bin/env node
/** 采原版资源页的导出列清单：找导出按钮 → 开对话框 → 采 title + 列名。 */
import { chromium } from 'playwright';
import { writeFileSync, appendFileSync } from 'node:fs';

const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 1 ? process.argv[i + 1] : d;
};
const BASE = arg('base', 'http://127.0.0.1:19082').replace(/\/$/, '');
const SIDE = arg('side', 'orig');
const USER = arg('user', 'admin');
const PASS = arg('pass', '');
const CLUSTER = arg('cluster-id', '');
const PATHS = arg('paths', '/k8s/api/pods')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const OUT = arg('out', '/tmp/export-cols.json');
const EXE = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const browser = await chromium.launch({ executablePath: EXE, headless: true });
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 950 },
  locale: 'zh-CN',
});
const page = await ctx.newPage();
await page
  .goto(BASE + '/login', { waitUntil: 'domcontentloaded', timeout: 120000 })
  .catch(() => {});
await page
  .locator('input[type="password"]')
  .first()
  .waitFor({ state: 'visible', timeout: 120000 });
await page.waitForTimeout(1200);
await page.locator('input[type="text"], input:not([type])').first().fill(USER);
await page.locator('input[type="password"]').first().fill(PASS);
await page.locator('button:has-text("登录")').first().click();
await page
  .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 120000 })
  .catch(() => {});
await page.waitForTimeout(1500);

/** 清掉「检测到新版本」等通知浮层（z-index 2024 会挡住按钮点击）。 */
const clearNotifications = async () => {
  await page.evaluate(() => {
    document
      .querySelectorAll(
        '.el-notification, .el-message, .el-notification__closeBtn',
      )
      .forEach((el) => el.remove());
  });
};
await clearNotifications();

const result = {};
for (const p of PATHS) {
  const url = BASE + p + (p.includes('?') ? '&' : '?') + 'clusterId=' + CLUSTER;
  await page
    .goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 })
    .catch(() => {});
  await page.waitForTimeout(3500);
  // 等 loading 遮罩消失（v-loading 会挡住按钮点击）
  await page
    .waitForSelector('.v-loading-mask', { state: 'detached', timeout: 20000 })
    .catch(() => {});
  await page.waitForTimeout(1200);
  // 清上一页残留的弹窗遮罩
  await page.evaluate(() => {
    document
      .querySelectorAll(
        '.el-overlay, .v-modal, .el-dialog__wrapper, .el-drawer__wrapper',
      )
      .forEach((el) => {
        const cs = getComputedStyle(el);
        if (
          cs.display !== 'none' &&
          !el.querySelector('.el-dialog, .el-drawer')
        )
          el.remove();
      });
  });
  await page.waitForTimeout(500);
  await clearNotifications();
  const info = await page.evaluate(() => {
    // 找「导出」按钮（文案或 aria/title）
    const cands = Array.from(
      document.querySelectorAll(
        'button, .el-button, a, [role=button], .el-dropdown__caret, i',
      ),
    );
    const hit = cands.find((el) => {
      const t = (el.innerText || '').trim();
      const a =
        (el.getAttribute('aria-label') || '') +
        (el.getAttribute('title') || '');
      return /导出/.test(t) || /导出/.test(a);
    });
    if (!hit) {
      // 退路：列出工具条所有按钮文案
      const bar = document.querySelector(
        '.toolbar, .table-header, .header-button-lf, .grid-header',
      );
      return {
        found: false,
        barText: bar
          ? (bar.innerText || '').trim().replace(/\n+/g, '|').slice(0, 200)
          : null,
        allBtns: Array.from(document.querySelectorAll('button, .el-button'))
          .map((b) => (b.innerText || '').trim())
          .filter(Boolean)
          .slice(0, 12),
      };
    }
    return {
      found: true,
      text: (hit.innerText || '').trim(),
      tag: hit.tagName,
      cls: (typeof hit.className === 'string' ? hit.className : '').slice(
        0,
        60,
      ),
    };
  });
  if (!info.found) {
    result[p] = { noExport: true, ...info };
    console.log(
      p,
      'NO EXPORT btn',
      JSON.stringify(info.allBtns || info.barText),
    );
    continue;
  }
  // 点开（真实 locator 点击，等弹窗出现）
  let clicked = 'no';
  for (let attempt = 0; attempt < 4 && clicked !== 'yes'; attempt++) {
    try {
      await page
        .locator('button:has-text("导出 CSV"), .el-button:has-text("导出 CSV")')
        .first()
        .click({ timeout: 7000, force: attempt >= 2 });
      clicked = 'yes';
    } catch (e) {
      clicked = 'retry' + attempt;
      await page.waitForTimeout(2000);
      await clearNotifications();
      // 再清一次遮罩
      await page.evaluate(() =>
        document.querySelectorAll('.el-overlay, .v-modal').forEach((el) => {
          const cs = getComputedStyle(el);
          if (
            cs.display !== 'none' &&
            !el.querySelector('.el-dialog, .el-drawer')
          )
            el.remove();
        }),
      );
    }
  }
  await page.waitForTimeout(2500);
  const dlg = await page.evaluate(() => {
    // 对话框列：全局 .el-checkbox（页面上只有导出对话框有勾选列）
    const cols = Array.from(document.querySelectorAll('.el-checkbox'))
      .map((c) => (c.innerText || '').trim())
      .filter(Boolean);
    // 标题：含「导出 CSV ·」的最内层元素
    let title = '';
    document.querySelectorAll('*').forEach((el) => {
      if (title || el.children.length > 4) return;
      const t = (el.innerText || '').trim();
      if (t.includes('导出 CSV ·') && t.length < 80)
        title = t.replace(/\s+/g, ' ');
    });
    // 范围档 radio 文案
    const radios = Array.from(
      document.querySelectorAll('.el-radio, .el-radio-button'),
    )
      .map((x) => (x.innerText || '').trim())
      .filter(Boolean);
    // 底部按钮
    const btns = Array.from(
      document.querySelectorAll(
        '.el-dialog__footer button, .el-drawer__footer button, button',
      ),
    )
      .map((b) => (b.innerText || '').trim())
      .filter((t) => /^(取消|确认|导出)$/.test(t));
    // 说明文字
    let note = '';
    document.querySelectorAll('*').forEach((el) => {
      if (note || el.children.length > 2) return;
      const t = (el.innerText || '').trim();
      if (/UTF-8|RFC 4180/.test(t) && t.length < 120) note = t;
    });
    return {
      title,
      cols,
      radios: [...new Set(radios)].slice(0, 8),
      btns: [...new Set(btns)],
      note,
      hasDialog: cols.length > 0 || !!title,
    };
  });
  result[p] = { btn: info.text, dialog: dlg };
  console.log(
    p,
    'BTN=' + info.text,
    'CLICK=' + clicked,
    'DIALOG=' + JSON.stringify(dlg).slice(0, 400),
  );
  // 关闭
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(700);
  await page.evaluate(() =>
    document
      .querySelectorAll('.el-dialog__headerbtn, .el-drawer__close-btn')
      .forEach((b) => b.click()),
  );
  await page.waitForTimeout(500);
}
writeFileSync(OUT, JSON.stringify(result, null, 1));
console.log('saved', OUT);
await browser.close();
