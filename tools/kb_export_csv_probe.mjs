#!/usr/bin/env node
/**
 * 双侧 CSV 导出**实际内容**比对探针。
 *
 * 用法（两侧同参数）：
 *   node tools/kb_export_csv_probe.mjs --base http://127.0.0.1:13096 --side orig \
 *     --user admin --pass 'xxx' --cluster-id <cid> --paths '/k8s/api/configmaps,...' \
 *     --out /tmp/csv-orig.json
 *
 * 每个页面：带 scopes=<cid>/* 打开（保证有数据）⇒ 点「导出 CSV」⇒
 *   取「当前页」档 ⇒ 点「确认」⇒ 捕获下载的 CSV ⇒ 记录首行表头 + 行数 + 全部内容 sha256。
 * 原版与复刻各自产出 JSON，再用 kb_export_csv_cmp.mjs 逐项比对。
 */
import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { writeFileSync, readFileSync, mkdirSync } from 'node:fs';

const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 1 ? process.argv[i + 1] : d;
};
const BASE = arg('base').replace(/\/$/, '');
const SIDE = arg('side', 'orig');
const USER = arg('user', 'admin');
const PASS = arg('pass', '');
const CLUSTER = arg('cluster-id', '');
const PATHS = arg('paths', '/k8s/api/configmaps')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const OUT = arg('out', '/tmp/csv.json');
const DL_DIR = '/tmp/kb-csv-' + SIDE;
const EXE = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

mkdirSync(DL_DIR, { recursive: true });

const browser = await chromium.launch({ executablePath: EXE, headless: true });
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 950 },
  locale: 'zh-CN',
  acceptDownloads: true,
});
const page = await ctx.newPage();

await page
  .goto(BASE + '/login', { waitUntil: 'domcontentloaded', timeout: 120000 })
  .catch(() => {});
for (let i = 0; i < 6; i++) {
  const ok = await page
    .locator('input[type="password"]')
    .first()
    .waitFor({ state: 'visible', timeout: 15000 })
    .then(() => true)
    .catch(() => false);
  if (ok) break;
  await page.waitForTimeout(2000);
  await page
    .goto(BASE + '/login', { waitUntil: 'domcontentloaded', timeout: 60000 })
    .catch(() => {});
}
await page
  .locator('input[type="password"]')
  .first()
  .waitFor({ state: 'visible', timeout: 60000 });
await page.waitForTimeout(1500);
await page.locator('input[type="text"], input:not([type])').first().fill(USER);
await page.locator('input[type="password"]').first().fill(PASS);
await page.locator('button:has-text("登录")').first().click();
await page
  .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 120000 })
  .catch(() => {});
await page.waitForTimeout(2000);

const result = { side: SIDE, pages: {} };

for (const p of PATHS) {
  const url =
    BASE +
    p +
    '?clusterId=' +
    CLUSTER +
    '&scopes=' +
    encodeURIComponent(CLUSTER + '/*');
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForTimeout(5000);
  for (let i = 0; i < 20; i++) {
    const ready = await page.evaluate(
      () =>
        document.querySelectorAll('.el-table__header th, .vxe-header--column')
          .length > 0,
    );
    if (ready) break;
    await page.waitForTimeout(1000);
  }

  // 对话框里的列（导出列勾选项）
  const dlgCols = await page.evaluate(async () => {
    const btn = document.querySelector('[data-testid="kb-list-export-csv"]');
    if (!btn || btn.disabled) return { skipped: 'button disabled' };
    btn.click();
    await new Promise((r) => setTimeout(r, 2200));
    const box = document.querySelector('.export-csv');
    if (!box) return { skipped: 'no dialog' };
    const cols = Array.from(box.querySelectorAll('.el-checkbox'))
      .map((c) => (c.innerText || '').trim())
      .filter(Boolean);
    const meta = (
      box.querySelector('.export-csv__meta')?.innerText || ''
    ).trim();
    const hints = Array.from(
      box.querySelectorAll('.export-csv__hint, .export-csv__scope-hint'),
    )
      .map((h) => (h.innerText || '').trim())
      .filter(Boolean);
    return { cols, meta, hints };
  });
  if (dlgCols.skipped) {
    result.pages[p] = { error: dlgCols.skipped };
    console.log(SIDE, p, 'SKIP', dlgCols.skipped);
    continue;
  }

  // 选「当前页」档 + 点确认 → 捕获下载
  let csv = null;
  try {
    // ⚠️ 先注册下载监听再点击（Promise.all 里 waitForEvent 与 click 并发会竞态漏事件）
    const dlPromise = page.waitForEvent('download', { timeout: 30000 });
    await page.evaluate(() => {
      // 选「当前页」radio（默认档就是它，仍显式点一次保证状态）
      const radio =
        document.querySelector('[data-testid="kb-export-scope-page"]') ||
        Array.from(document.querySelectorAll('.el-radio')).find((r) =>
          /当前页/.test(r.innerText || ''),
        );
      if (radio) radio.click();
      // 「确认」在弹窗 footer（在 .export-csv 之外）⇒ 用全局查找
      const btn = Array.from(document.querySelectorAll('button')).find((b) =>
        /确认/.test(b.innerText || ''),
      );
      if (btn) btn.click();
    });
    const dl = await dlPromise;
    const path = DL_DIR + '/' + p.replace(/[^a-zA-Z0-9]/g, '_') + '.csv';
    await dl.saveAs(path);
    const buf = readFileSync(path);
    csv = {
      fileName: dl.suggestedFilename(),
      bytes: buf.length,
      sha256: createHash('sha256').update(buf).digest('hex'),
      header: buf.toString('utf8').split(/\r?\n/)[0],
      lines: buf.toString('utf8').split(/\r?\n/).filter(Boolean).length,
      bom: buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf,
      endsWithNewline: /\r?\n$/.test(buf.toString('utf8')),
    };
  } catch (e) {
    csv = { error: String(e).slice(0, 120) };
  }

  result.pages[p] = { dialog: dlgCols, csv };
  console.log(SIDE, p, JSON.stringify(csv));
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(800);
}

writeFileSync(OUT, JSON.stringify(result, null, 1));
console.log('saved', OUT);
await browser.close();
