import { chromium } from 'playwright';

/**
 * 验证 YAML 弹窗的「保存」真的发出 PUT，且请求体就是编辑后的 YAML。
 *
 * ⚠️ 用 page.route 拦截掉 PUT，**不写入真实对象**（避免改动线上 alert-platform-api）。
 */
const BASE = process.argv[2];
const PATH_ = process.argv[3];
const EXE = process.argv[4] || '';
const PASS = process.env.KB_PASS || '';

const browser = await chromium.launch({
  headless: true,
  ...(EXE ? { executablePath: EXE } : {}),
});
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  locale: 'zh-CN',
});
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text().slice(0, 160));
});

await page.goto(BASE + '/login', {
  waitUntil: 'domcontentloaded',
  timeout: 120000,
});
await page
  .locator('input[type="password"]')
  .first()
  .waitFor({ state: 'visible', timeout: 120000 });
await page
  .locator('input[type="text"], input:not([type])')
  .first()
  .fill('admin');
await page.locator('input[type="password"]').first().fill(PASS);
await page
  .locator('button[type="submit"], button:has-text("登录")')
  .first()
  .click({ timeout: 30000 });
await page
  .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 90000 })
  .catch(() => {});
await page.waitForTimeout(1000);

// 捕获 PUT（放行 GET），并直接回 200，避免真实写入。
let putBody = null;
let putUrl = '';
await page.route('**/k8s-api/**', async (route) => {
  const req = route.request();
  if (req.method() === 'PUT') {
    putUrl = req.url();
    putBody = req.postData();
    await route.fulfill({
      body: JSON.stringify({ kind: 'Status', status: 'Success' }),
      contentType: 'application/json',
      status: 200,
    });
    return;
  }
  await route.continue();
});

await page.goto(PATH_.startsWith('http') ? PATH_ : BASE + PATH_, {
  waitUntil: 'domcontentloaded',
  timeout: 120000,
});
await page.waitForTimeout(3000);

await page
  .locator('.head__actions button:has-text("YAML")')
  .first()
  .click({ timeout: 15000 });
await page.waitForTimeout(2000);

const dialog = page.locator('.el-dialog:visible').first();
console.log(
  '弹窗标题：',
  (
    await dialog
      .locator('.el-dialog__title')
      .innerText()
      .catch(() => '')
  ).trim(),
);

// 在 CodeMirror 里改一处可辨识的注解（改完不落库，PUT 被拦）。
const editor = dialog.locator('.cm-content').first();
await editor.click();
await page.keyboard.press('ControlOrMeta+End');
await page.keyboard.type('\n  kb-parity-probe: "1"\n');
await page.waitForTimeout(600);

await dialog
  .locator('button:has-text("保存")')
  .first()
  .click({ timeout: 15000 });
await page.waitForTimeout(2500);

console.log('捕获到 PUT：', Boolean(putBody));
console.log('PUT URL：', putUrl.replace(BASE, ''));
if (putBody) {
  try {
    const body = JSON.parse(putBody);
    console.log('PUT body.kind：', body?.kind);
    console.log('PUT body.metadata.name：', body?.metadata?.name);
    console.log(
      'PUT body 含探针注解：',
      JSON.stringify(body).includes('kb-parity-probe'),
    );
  } catch {
    console.log('PUT body 非 JSON（前 200 字符）：', putBody.slice(0, 200));
  }
}
console.log(
  '保存后弹窗是否关闭：',
  (await page.locator('.el-dialog:visible').count()) === 0,
);
console.log('consoleErrors:', errors.slice(0, 4));
await browser.close();
