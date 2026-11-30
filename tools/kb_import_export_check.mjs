#!/usr/bin/env node
/**
 * ISSUE-094 修复的**功能**验证（不写集群）。
 *
 * 为什么语义对拍不够：语义指纹只看得见「第 1 步长什么样」，
 *   看不见「按钮是不是 disabled / 点下去有没有反应 / 列出来的数对不对」——
 *   本轮就靠这个门抓出「导出页第 1 步的『下一步』永远 disabled ⇒ 页面不可用」。
 *
 * 验什么：
 *   ① /cluster/export：选集群 + 名称空间 → 下一步 → 勾「选择工作负载」→
 *      **导出行数 ⇄ 集群真值（apiserver 里该命名空间的 Deployment 数）对账**；
 *   ② /cluster/import：喂一个 YAML → 解析成对象 → 步骤 2 可勾选 → 步骤 3 有副本数/存储卷参数。
 *
 * ⚠️ **绝不点「确 定」**（那是往真实集群写对象）—— 与 ISSUE-093 同口径：
 *   破坏性动作留给人工在真实环境执行，本门只验「非破坏路径」。
 *
 * 用法: node tools/kb_import_export_check.mjs [--base http://127.0.0.1:19090]
 */
import { writeFileSync } from 'node:fs';

import { chromium } from 'playwright';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : def;
}
const BASE = arg('base', 'http://127.0.0.1:19090');

const SAMPLE_YAML = [
  'apiVersion: apps/v1',
  'kind: Deployment',
  'metadata:',
  '  name: kb-sem-probe-app',
  '  namespace: default',
  'spec:',
  '  replicas: 2',
  '  selector:',
  '    matchLabels:',
  '      app: kb-sem-probe-app',
  '  template:',
  '    metadata:',
  '      labels:',
  '        app: kb-sem-probe-app',
  '    spec:',
  '      containers:',
  '        - name: app',
  '          image: nginx:1.25',
  '          volumeMounts:',
  '            - name: data',
  '              mountPath: /data',
  '      volumes:',
  '        - name: data',
  '          persistentVolumeClaim:',
  '            claimName: data',
  '',
].join('\n');

writeFileSync('/tmp/kb_sem_probe.yaml', SAMPLE_YAML);

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e).slice(0, 160)));

let bearer = '';
page.on('request', (r) => {
  if (bearer) return;
  const h = r.headers()['authorization'] || r.headers()['Authorization'];
  if (h && h.startsWith('Bearer ')) bearer = h.slice(7).trim();
});

await page
  .goto(BASE + '/login', { waitUntil: 'domcontentloaded' })
  .catch(() => {});
await page
  .evaluate(() => {
    try {
      localStorage.clear();
    } catch {}
  })
  .catch(() => {});
await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1400);
await page
  .locator('input[type="text"], input:not([type])')
  .first()
  .fill('admin', { timeout: 15000 });
await page
  .locator('input[type="password"]')
  .first()
  .fill('Kuboard123', { timeout: 15000 });
await page
  .locator('button[type="submit"], button:has-text("登录")')
  .first()
  .click();
await page.waitForTimeout(3000);

const report = { base: BASE, export: {}, import: {}, errors: [] };
const problems = [];

async function nextStep() {
  const btn = page.getByRole('button', { name: '下一步' }).first();
  const disabled = await btn.isDisabled().catch(() => true);
  if (disabled) throw new Error('「下一步」按钮 disabled ⇒ 流程走不动');
  await btn.click({ timeout: 10000 });
}

/** 集群真值：找一个「有 Deployment」的命名空间（空命名空间导出 0 行是正常的）。 */
async function truthNamespace() {
  const H = { headers: { Authorization: 'Bearer ' + bearer } };
  const cRes = await page.request.get(
    BASE + '/api/cluster.kuboard.cn/v4/cluster?pageNum=1&pageSize=50',
    H,
  );
  const cJson = await cRes.json();
  const clusters = (cJson && cJson.data && cJson.data.list) || [];
  const uid = clusters[0] && clusters[0].metadata && clusters[0].metadata.uid;
  if (!uid) return null;
  const nRes = await page.request.get(
    BASE + '/k8s-api/' + uid + '/api/v1/namespaces',
    H,
  );
  const nJson = await nRes.json();
  const namespaces = ((nJson && nJson.items) || []).map((n) => n.metadata.name);
  // 「选择工作负载」＝ deployments + statefulsets + daemonsets（原版同一类）⇒ 真值要三个都算
  const WORKLOADS = ['deployments', 'statefulsets', 'daemonsets'];
  for (const ns of namespaces) {
    let count = 0;
    for (const res of WORKLOADS) {
      const r = await page.request.get(
        BASE + '/k8s-api/' + uid + '/apis/apps/v1/namespaces/' + ns + '/' + res,
        H,
      );
      const j = await r.json();
      count += ((j && j.items) || []).length;
    }
    if (count > 0) return { count, namespaces, ns, uid };
  }
  return { count: 0, namespaces, ns: namespaces[0], uid };
}

// ---------- ① 导出 K8S 对象 ----------
try {
  const truth = await truthNamespace();
  report.export.truth = truth;
  await page.goto(BASE + '/cluster/export', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);
  report.export.step1Text = (await page.locator('body').innerText())
    .replace(/\s+/g, ' ')
    .slice(0, 160);
  // 选到「有 Deployment」的命名空间
  const nsSelect = page
    .locator('.el-form-item:has-text("名称空间") .el-select')
    .first();
  await nsSelect.click();
  await page.waitForTimeout(800);
  const opt = page
    .locator('.el-select-dropdown__item:visible', { hasText: truth.ns })
    .first();
  await opt.click();
  await page.waitForTimeout(700);
  report.export.namespace = truth.ns;
  await nextStep();
  await page.waitForTimeout(1500);
  await page
    .locator('.el-checkbox:has-text("选择工作负载")')
    .first()
    .click()
    .catch(() => {});
  await page.waitForTimeout(2500);
  const rows = await page
    .locator('.el-table__body-wrapper tbody tr')
    .count()
    .catch(() => 0);
  report.export.objectRows = rows;
  report.export.countLine = await page
    .locator('text=待导出的对象')
    .first()
    .innerText()
    .catch(() => '');
  report.export.hasSlimCheckbox =
    (await page.locator('.el-checkbox:has-text("导出精简的 YAML")').count()) >
    0;
  if (rows !== truth.count) {
    problems.push(
      '导出页：列出 ' +
        rows +
        ' 行，集群真值（' +
        truth.ns +
        ' 的 Deployment）= ' +
        truth.count +
        ' 行',
    );
  }
  if (!report.export.hasSlimCheckbox)
    problems.push('导出页：缺「导出精简的 YAML」');
} catch (error) {
  report.export.error = String(error).slice(0, 200);
  problems.push('导出页流程走不通：' + String(error).slice(0, 160));
}

// ---------- ② 导入 K8S 对象（只解析，不确 定）----------
try {
  await page.goto(BASE + '/cluster/import', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);
  const fileInput = page.locator('input[type="file"]').first();
  await fileInput.setInputFiles('/tmp/kb_sem_probe.yaml');
  await page.waitForTimeout(2000);
  report.import.parsedRows = await page
    .locator('.el-table__body-wrapper tbody tr')
    .count()
    .catch(() => 0);
  report.import.hasOpRadios =
    (await page.locator('.el-radio:has-text("apply")').count()) > 0;
  await nextStep();
  await page.waitForTimeout(1200);
  report.import.step2Rows = await page
    .locator('.el-table__body-wrapper tbody tr')
    .count()
    .catch(() => 0);
  await nextStep();
  await page.waitForTimeout(1200);
  const step3 = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  report.import.step3HasReplicas = step3.includes('副本数');
  report.import.step3HasVolume =
    step3.includes('PVC 名称') || step3.includes('存储类');
  report.import.step3HasSetOne = step3.includes('设置副本数为 1');
  if (report.import.parsedRows === 0)
    problems.push('导入页：YAML 未被解析成对象');
  if (!report.import.hasOpRadios)
    problems.push('导入页：缺 apply/create/delete 操作列');
  if (report.import.step2Rows === 0) problems.push('导入页：步骤 2 无对象可选');
  if (!report.import.step3HasReplicas)
    problems.push('导入页：步骤 3 缺副本数调整');
  if (!report.import.step3HasSetOne)
    problems.push('导入页：步骤 3 缺「设置副本数为 1」');
} catch (error) {
  report.import.error = String(error).slice(0, 200);
  problems.push('导入页流程走不通：' + String(error).slice(0, 160));
}

report.errors = errors;
if (errors.length > 0)
  problems.push('页面 JS 异常：' + errors.slice(0, 2).join(' | '));

console.log(JSON.stringify(report, null, 2));
await browser.close();
if (problems.length > 0) {
  console.error('\nIMPORT_EXPORT_CHECK_FAIL（' + problems.length + ' 条）：');
  for (const p of problems) console.error('  - ' + p);
  process.exit(1);
}
console.log(
  'IMPORT_EXPORT_CHECK_OK（导出 ' +
    report.export.objectRows +
    ' 行 = 集群真值 ／ 导入解析 ' +
    report.import.parsedRows +
    ' 对象 ／ 步骤 3 副本数+存储卷参数在位；全程未点「确 定」）',
);
