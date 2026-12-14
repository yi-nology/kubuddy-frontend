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
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
const hits = [];
page.on('response', (r) => {
  const u = r.url();
  if (u.includes('/k8s-api/') && u.includes('/namespaces'))
    hits.push(r.status() + ' ' + u.replace(BASE, ''));
});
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
const nav = async (p) => {
  await page.evaluate((pp) => {
    window.history.pushState({}, '', pp);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, p);
  await page.waitForTimeout(6000);
};
const failed = async () =>
  await page.evaluate(() =>
    sessionStorage.getItem('kubuddy-scope-tree-ns-failed'),
  );
const pages = [
  '/k8s/a1nexfdjki68/admissionregistration.k8s.io/v1/validatingadmissionpolicies',
  '/k8s/a1nexfdjki68/admissionregistration.k8s.io/v1/validatingadmissionpolicies',
  '/k8s/a1nexfdjki68/api/v1/namespaces/default/pods',
];
for (const p of pages) {
  hits.length = 0;
  await nav(p);
  console.log('PAGE', p);
  console.log(
    '  namespace 请求:',
    hits.length,
    JSON.stringify(hits.filter((h) => h.includes('a3572cfsc2kg'))),
  );
  console.log('  failed 集合:', await failed());
}
await browser.close();
