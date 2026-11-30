import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright';

/** 第八轮证据截图：登录页对拍（原版 vs 复刻）+ 应用主要页面。 */
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WORKSPACE = process.env.KUBUDDY_WORKSPACE ?? resolve(REPO_ROOT, '..');
const SERVICE_DIR =
  process.env.KUBUDDY_SERVICE_DIR ?? resolve(WORKSPACE, 'kubuddy-service');
const EV =
  process.env.KUBUDDY_EVIDENCE_DIR ?? resolve(SERVICE_DIR, 'docs/evidence');

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
});

// ① 原版登录页
{
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  await page.goto('http://127.0.0.1:19080/login', {
    waitUntil: 'domcontentloaded',
  });
  await page.waitForTimeout(3000);
  await page.screenshot({ path: EV + '/kb_v6_login_orig.png' });
  await page.close();
}

// ② 复刻登录页
{
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  await page.goto('http://127.0.0.1:19090/login', {
    waitUntil: 'domcontentloaded',
  });
  await page.waitForTimeout(3000);
  await page.screenshot({ path: EV + '/kb_v6_login_replica.png' });
  await page.close();
}

// ③ 应用页面
{
  const page = await browser.newPage({
    viewport: { width: 1600, height: 950 },
  });
  await page.goto('http://127.0.0.1:19090/login', {
    waitUntil: 'domcontentloaded',
  });
  await page.waitForTimeout(1200);
  await page
    .locator('input[type="text"], input:not([type])')
    .first()
    .fill('admin');
  await page.locator('input[type="password"]').first().fill('Kuboard123');
  await page
    .locator('button[type="submit"], button:has-text("登录")')
    .first()
    .click();
  await page
    .waitForURL((u) => !u.pathname.includes('/login'), { timeout: 20000 })
    .catch(() => {});
  await page.waitForTimeout(3500);
  await page.screenshot({ path: EV + '/kb_v6_home.png' });

  const shots = [
    ['/audit/event', EV + '/kb_v6_audit.png'],
    ['/k8s/api/pods', EV + '/kb_v6_pods.png'],
    ['/cluster/clusters', EV + '/kb_v6_clusters.png'],
  ];
  for (const [route, file] of shots) {
    await page.goto('http://127.0.0.1:19090' + route, {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForTimeout(4000);
    await page.mouse.click(760, 700);
    await page.waitForTimeout(600);
    await page.screenshot({ path: file });
    const pager = await page
      .locator('.vxe-pager--total')
      .first()
      .innerText()
      .catch(() => '');
    const rows = await page.locator('.vxe-body--row').count();
    console.log(route + ' => rows=' + rows + ' pager="' + pager + '"');
  }
  await page.close();
}
console.log('SHOTS_OK');
await browser.close();
