/**
 * 资源全景图 · P2-5「403 无权限」活体验证。
 *
 * 前置（43 上已建好，一次性）：受限 SA rm-lim（只读 pods/services/configmaps）
 * 用 token 导入成集群条目 k3s43-restricted（uid a3572cfsc2kg）。
 * 断言：横幅出现「N 项无权限」，且页面仍渲染出有权限的资源节点。
 *
 * 用法: node tools/kb_rm_403_check.mjs
 */
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const c = {};
for (const l of readFileSync(
  '/Users/zhangyi/kuboard/.credentials/kubuddy-admin-k3s43',
  'utf8',
).split('\n')) {
  if (l.startsWith('#') || !l.includes('=')) continue;
  const [k, ...r] = l.split('=');
  c[k.trim()] = r.join('=').trim();
}
const BASE = 'http://10.60.226.43:30893';
const UID = process.env.KB_RESTRICTED_CLUSTER || 'a3572cfsc2kg';

const b = await chromium.launch({ executablePath: CHROME, headless: true });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
await p.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(3500);
await p
  .locator(
    '[data-testid=username-input] input, input[data-testid=username-input]',
  )
  .first()
  .fill(c.KUBUDDY_ADMIN_USER);
await p
  .locator(
    '[data-testid=password-input] input, input[data-testid=password-input]',
  )
  .first()
  .fill(c.KUBUDDY_ADMIN_PASSWORD);
await p.locator('[data-testid=login-btn]').click();
await p.waitForTimeout(4000);
await p
  .goto(BASE + '/k8s/resource-map?clusterId=' + UID + '&namespaces=default', {
    waitUntil: 'networkidle',
    timeout: 60000,
  })
  .catch(() => {});
await p.waitForTimeout(14000);
const m = await p.evaluate(() => ({
  banner:
    document.querySelector('.rm-banner')?.innerText?.replace(/\s+/g, ' ') || '',
  nodes: document.querySelectorAll('.rm-node').length,
  forbiddenBadges: document.querySelectorAll(
    '.picker-group .is-forbidden, .source-forbidden',
  ).length,
}));
await b.close();
const ok = /项无权限/.test(m.banner) && m.nodes > 0;
console.log(
  (ok ? 'PASS  ' : 'FAIL  ') + 'P2-5 403 无权限横幅 — ' + JSON.stringify(m),
);
process.exit(ok ? 0 : 1);
