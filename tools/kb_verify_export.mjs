import { chromium } from 'playwright';
import { mkdtempSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const B = process.argv[2];
const PATH = process.argv[3] || '/k8s/api/configmaps';
const dir = mkdtempSync(join(tmpdir(), 'kb-dl-'));
const b = await chromium.launch({
  executablePath:
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
});
const c = await b.newContext({
  viewport: { width: 1600, height: 1000 },
  locale: 'zh-CN',
  acceptDownloads: true,
});
const p = await c.newPage();
const fails = [];
p.on('response', async (r) => {
  if (r.status() < 400) return;
  if (!/\/api\/|\/k8s-api\//.test(r.url())) return;
  let body = '';
  try {
    body = (await r.text()).slice(0, 140);
  } catch {}
  fails.push(
    r.status() +
      ' ' +
      decodeURIComponent(r.url().replace(B, '')) +
      '  ' +
      body.replace(/\s+/g, ' '),
  );
});
await p.goto(B + '/login', { waitUntil: 'domcontentloaded' });
await p.locator('input[type=password]').first().waitFor({ state: 'visible' });
await p.waitForTimeout(1200);
await p
  .locator('input[type=text], input:not([type])')
  .first()
  .fill(process.env.KB_USER || 'admin');
await p.locator('input[type=password]').first().fill(process.env.KB_PASS);
await p
  .locator('button[type=submit], button:has-text("登录")')
  .first()
  .click()
  .catch(() => {});
await p
  .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 30000 })
  .catch(() => {});
await p.waitForTimeout(2500);
await p.goto(B + PATH, { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(7000);

let downloadName = null;
try {
  const [dl] = await Promise.all([
    p.waitForEvent('download', { timeout: 25000 }),
    p
      .locator('button:has-text("导出 CSV"), .el-button:has-text("导出 CSV")')
      .first()
      .click({ timeout: 15000 }),
  ]);
  downloadName = dl.suggestedFilename();
  await dl.saveAs(join(dir, downloadName));
} catch (e) {
  downloadName = null;
  console.log(
    '  未触发下载: ' +
      String(e.message || e)
        .split('\n')[0]
        .slice(0, 110),
  );
}
// 也可能弹的是导出对话框，需要再点「确定/导出」
if (!downloadName) {
  const dlgBtn = p.locator(
    '.el-dialog button:has-text("确认"), .el-dialog button:has-text("确定"), .el-dialog button:has-text("下载")',
  );
  if (await dlgBtn.count()) {
    try {
      const [dl] = await Promise.all([
        p.waitForEvent('download', { timeout: 25000 }),
        dlgBtn.first().click({ timeout: 15000 }),
      ]);
      downloadName = dl.suggestedFilename();
      await dl.saveAs(join(dir, downloadName));
    } catch {
      /* 留 null */
    }
  }
}
console.log('=== ' + PATH + ' 导出 CSV ===');
console.log('  下载文件: ' + (downloadName || '(未触发)'));
if (downloadName) {
  const f = join(dir, downloadName);
  const size = statSync(f).size;
  console.log('  文件大小: ' + size + ' 字节');
  const { readFileSync } = await import('node:fs');
  const buf = readFileSync(f);
  const head = buf.subarray(0, 200).toString('utf8');
  const lines = buf
    .toString('utf8')
    .split('\n')
    .filter((x) => x.trim());
  console.log(
    '  BOM: ' + (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf),
  );
  console.log('  行数: ' + lines.length + '（含表头）');
  console.log(
    '  表头: ' +
      head
        .replace(/^\uFEFF/, '')
        .split('\n')[0]
        .slice(0, 90),
  );
  console.log('  首行数据: ' + (lines[1] || '').slice(0, 90));
}
console.log('  期间 4xx/5xx: ' + fails.length + ' 条');
for (const x of fails.slice(0, 4)) console.log('    ' + x.slice(0, 170));
await b.close();
