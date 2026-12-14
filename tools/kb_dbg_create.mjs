import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
const creds = {};
for (const l of readFileSync(
  join(homedir(), '.kb-local/kubuddy-admin.env'),
  'utf8',
).split('\n')) {
  if (l.startsWith('#') || !l.includes('=')) continue;
  const [k, ...r] = l.split('=');
  creds[k.trim()] = r.join('=').trim();
}
const BASE = 'http://10.60.226.43:30893';
const browser = await chromium.launch({
  executablePath:
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on(
  'console',
  (m) =>
    m.type() === 'error' && console.log('CONSOLE ERR:', m.text().slice(0, 200)),
);
await page.goto(BASE + '/', { waitUntil: 'networkidle' });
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
await page.waitForTimeout(1500);
const url =
  BASE +
  '/k8s/resource/create?apiGroup=apps&apiVersion=v1&clusterId=a1nexfdjki68&namespace=default&resource=deployments';
await page.goto(url, { waitUntil: 'networkidle' });
await page.waitForTimeout(3000);
console.log('URL:', page.url());
console.log('textarea count:', await page.locator('textarea').count());
console.log(
  'buttons:',
  JSON.stringify((await page.locator('button').allTextContents()).slice(0, 25)),
);
const body = (await page.locator('body').innerText()).slice(0, 700);
console.log('BODY:', body.replace(/\n+/g, ' | '));
await page.screenshot({ path: 'work/dbg-create.png' });
await browser.close();
