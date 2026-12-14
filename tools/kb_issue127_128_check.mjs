#!/usr/bin/env node
/**
 * 43 活体验收：ISSUE-127（用户组-角色作用域绑定 ＋ 节点/标签选择控件）
 *              + ISSUE-128（诊断动作 / 反向代理探测 / 容器传输自检 / 集群动作）。
 *
 * 断言全部来自真实 DOM、真实请求与真实后端：
 *   ISSUE-127 ① 新增用户组角色绑定：
 *     · 对话框能切「作用域类型 = 集群」，下钻出「关联集群」；
 *     · 角色下拉按 scopeType 过滤（cluster ⇒ 只能选集群作用域角色）；
 *     · 发出的 POST /group-role body 是**顶层数组**且带 scopeCluster（上游契约）；
 *     · 绑定行落到「用户组角色绑定」表（作用域类型 / 关联集群 两列都对）；
 *     · 测完用 DELETE /group-role 清掉测试行（库内回到原状）。
 *   ISSUE-127 ② 资源新建页的「选择节点」/「选择标签」：
 *     · 节点对话框列出真节点、确定后把 nodeName 写回 YAML；
 *     · 标签对话框列出节点标签键值对（与 list-nodes 返回逐项对账）。
 *   ISSUE-128 健康页：
 *     · 「反向代理」面板点「开始探测」⇒ 真发 POST /diagnostics/proxy-probe 且回显状态；
 *     · 「集群」表点「检测连通性」⇒ 真发 POST /diagnostics/actions 且弹出「检测连通性」；
 *     · 「容器文件传输自检」跑一次真实探针（容器内 dd 探测）。
 *
 * 凭据从 ~/.kb-local/kubuddy-admin.env（或 $KB_ADMIN_CRED）读，脚本内不外泄、不打印。
 * 用法: node tools/kb_issue127_128_check.mjs [--base http://10.60.226.43:30893]
 */
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { chromium } from 'playwright';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const CRED =
  process.env.KB_ADMIN_CRED || join(homedir(), '.kb-local/kubuddy-admin.env');

const i = process.argv.indexOf('--base');
const BASE = i >= 0 ? process.argv[i + 1] : 'http://10.60.226.43:30893';

const creds = {};
for (const line of readFileSync(CRED, 'utf8').split('\n')) {
  if (line.startsWith('#') || !line.includes('=')) continue;
  const [k, ...rest] = line.split('=');
  creds[k.trim()] = rest.join('=').trim();
}

const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(
    `${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`,
  );
};
const note = (name, detail) => console.log(`INFO  ${name}  — ${detail}`);

/** 43 上用来做作用域绑定演示的夹具（脚本不改集群，只建/删一条绑定行）。 */
const GROUP_UID = '00000000001';
const GROUP_NAME = 'administrators';
const CLUSTER_UID = 'a1nexfdjki68';
const CLUSTER_NAME = 'k3s43';

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));

/** 记录发往后端的写请求（用于断言「真的发了、body 长什么样」）。 */
const writes = [];
page.on('request', (r) => {
  const u = r.url();
  if (!u.includes('/api/')) return;
  if (r.method() === 'GET') return;
  let body = '';
  try {
    body = r.postData() || '';
  } catch {
    body = '';
  }
  writes.push({ method: r.method(), path: u.replace(BASE, ''), body });
});

async function apiToken() {
  const res = await page.request.post(BASE + '/api/login.kuboard.cn/v4/login', {
    data: {
      username: creds.KUBUDDY_ADMIN_USER,
      password: Buffer.from(creds.KUBUDDY_ADMIN_PASSWORD, 'utf8').toString(
        'base64',
      ),
      userSource: 'dao',
    },
  });
  const body = await res.json();
  return body?.data?.accessToken || '';
}

async function apiGet(path, token) {
  const res = await page.request.get(BASE + path, {
    headers: { Authorization: 'Bearer ' + token },
  });
  try {
    return { status: res.status(), body: await res.json() };
  } catch {
    return { status: res.status(), body: null };
  }
}

// ── 登录 ────────────────────────────────────────────────────────────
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
  .waitForURL((u) => !u.pathname.includes('/auth/login'), { timeout: 30_000 })
  .catch(() => {});
await page.waitForTimeout(2000);
check(
  '已登录（离开 /auth/login）',
  !(await page.url()).includes('/auth/login'),
  page.url(),
);

const token = await apiToken();
check('取到登录令牌', !!token, token ? 'len=' + token.length : 'none');

// ── 工具：在可见的 el-select 里挑一个选项 ───────────────────────────
async function pickSelect(
  selectLocator,
  optionMatcher,
  { multi = false } = {},
) {
  await selectLocator.click();
  const dropdown = page.locator('.el-select-dropdown:visible').last();
  await dropdown.waitFor({ timeout: 8000 });
  const option = dropdown
    .locator('.el-select-dropdown__item')
    .filter(optionMatcher)
    .first();
  await option.waitFor({ timeout: 8000 });
  const text = (await option.textContent())?.trim() || '';
  await option.click();
  if (multi) await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  return text;
}

/** 按 data-testid 定位的 select 选第一项（用于探针面板的级联选择）。 */
async function pickFirstOption(selectLocator) {
  await selectLocator.click();
  const dropdown = page.locator('.el-select-dropdown:visible').last();
  await dropdown.waitFor({ timeout: 8000 });
  const option = dropdown.locator('.el-select-dropdown__item').first();
  await option.waitFor({ timeout: 8000 });
  const text = (await option.textContent())?.trim() || '';
  await option.click();
  await page.waitForTimeout(600);
  return text;
}

const formItem = (label) =>
  page.locator('.el-dialog:visible .el-form-item').filter({
    has: page.locator('.el-form-item__label:text-is("' + label + '")'),
  });

// ── ISSUE-127 ①：用户组-角色绑定（作用域选择） ──────────────────────
let createdBindingUid = '';
{
  await page.goto(BASE + '/auth/groups/' + GROUP_UID, {
    waitUntil: 'networkidle',
  });
  await page.waitForTimeout(1500);

  const before = await apiGet(
    '/api/auth.kuboard.cn/v4/group-role?groupUid=' +
      GROUP_UID +
      '&pageSize=100',
    token,
  );
  const beforeList = before.body?.data?.list || [];
  note('绑定行数（测前）', String(beforeList.length));

  await page
    .getByRole('button', { name: '新增用户组角色绑定', exact: true })
    .click();
  const dialog = page.locator('.el-dialog:visible');
  await dialog.waitFor({ timeout: 8000 });
  check(
    '对话框标题 = 新增用户组角色绑定',
    (await dialog.locator('.el-dialog__title').textContent())?.trim() ===
      '新增用户组角色绑定',
    (await dialog.locator('.el-dialog__title').textContent())?.trim(),
  );

  // 作用域类型 = 集群
  await pickSelect(formItem('作用域类型').locator('.el-select').first(), {
    hasText: '集群',
  });
  await page.waitForTimeout(600);
  check(
    '切「集群」作用域后下钻出「关联集群」',
    (await formItem('关联集群').count()) > 0,
    '关联集群项数=' + (await formItem('关联集群').count()),
  );

  // 关联集群 = k3s43
  const pickedCluster = await pickSelect(
    formItem('关联集群').locator('.el-select').first(),
    { hasText: CLUSTER_UID },
    { multi: true },
  );
  check(
    '集群下拉选中 k3s43（按 uid 精确匹配，不误选 k3s43-restricted）',
    pickedCluster.includes(CLUSTER_UID),
    pickedCluster,
  );

  // 角色 = admin-cluster（cluster 作用域）
  const pickedRole = await pickSelect(
    formItem('角色名称').locator('.el-select').first(),
    { hasText: 'admin-cluster' },
  );
  check(
    '角色下拉按 scopeType 过滤后能选到 admin-cluster',
    pickedRole === 'admin-cluster',
    pickedRole,
  );

  // 提交 ⇒ 抓 body
  const beforeWrite = writes.length;
  await dialog.getByRole('button', { name: '确定', exact: true }).click();
  await page.waitForTimeout(2500);
  const bindWrite = writes
    .slice(beforeWrite)
    .find((w) => w.path.includes('/group-role') && w.method === 'POST');
  check('提交发出 POST /group-role', !!bindWrite, bindWrite?.path || 'none');

  let parsed = null;
  try {
    parsed = JSON.parse(bindWrite?.body || 'null');
  } catch {
    parsed = null;
  }
  check(
    'body 是顶层数组（上游契约，ISSUE-127 核心）',
    Array.isArray(parsed),
    JSON.stringify(parsed),
  );
  check(
    '数组元素带 groupId / roleId / scopeCluster',
    Array.isArray(parsed) &&
      parsed.length === 1 &&
      parsed[0].groupId === GROUP_UID &&
      !!parsed[0].roleId &&
      parsed[0].scopeCluster === CLUSTER_UID,
    JSON.stringify(parsed),
  );

  const toast = page.locator('.el-message').first();
  const toastText = (await toast.textContent().catch(() => ''))?.trim() || '';
  check('成功提示出现', toastText.includes('成功绑定角色到用户组'), toastText);

  // 表里应多出一行
  const after = await apiGet(
    '/api/auth.kuboard.cn/v4/group-role?groupUid=' +
      GROUP_UID +
      '&pageSize=100',
    token,
  );
  const afterList = after.body?.data?.list || [];
  note('绑定行数（测后）', String(afterList.length));
  check(
    '后端绑定行 +1',
    afterList.length === beforeList.length + 1,
    beforeList.length + ' → ' + afterList.length,
  );
  const fresh = afterList.find(
    (b) => b?.scopeCluster === CLUSTER_UID && b?.id !== '00000000002',
  );
  createdBindingUid = fresh?.id || '';
  check(
    '新行落在 k3s43 集群作用域',
    !!fresh,
    fresh
      ? JSON.stringify({ id: fresh.id, scopeCluster: fresh.scopeCluster })
      : 'none',
  );

  // 页面表格也应有这一行（作用域类型 = 集群）
  await page.waitForTimeout(800);
  const rowText = await page
    .locator('.el-table__row')
    .filter({ hasText: CLUSTER_NAME })
    .first()
    .textContent()
    .catch(() => '');
  check(
    '「用户组角色绑定」表出现 k3s43 行',
    rowText.includes(CLUSTER_NAME),
    rowText.replace(/\s+/g, ' ').trim().slice(0, 120),
  );

  // 清理：删掉测试行
  if (createdBindingUid) {
    const del = await page.request.delete(
      BASE + '/api/auth.kuboard.cn/v4/group-role?uid=' + createdBindingUid,
      { headers: { Authorization: 'Bearer ' + token } },
    );
    note(
      '清理 DELETE /group-role',
      'HTTP ' + del.status() + ' uid=' + createdBindingUid,
    );
    const final = await apiGet(
      '/api/auth.kuboard.cn/v4/group-role?groupUid=' +
        GROUP_UID +
        '&pageSize=100',
      token,
    );
    check(
      '清理后绑定行数回到测前',
      (final.body?.data?.list || []).length === beforeList.length,
      String((final.body?.data?.list || []).length),
    );
  } else {
    check('清理：拿到新绑定 uid', false, '未取到 uid，测试行需手工清理');
  }
}

// ── ISSUE-127 ②：资源新建页的「选择节点」/「选择标签」 ─────────────
{
  // 用 apps 组、但**不在五类工作负载表单**里的资源（replicasets）：
  //   · 五类工作负载走 WorkloadCreateForm（没有 YAML 区 ⇒ 没有「选择节点」入口）；
  //   · 上游 NodeSelectionNode 挂在工作负载表单上，resource = kind.toLowerCase()+'s'，
  //     apiGroup 缺省 ⇒ apps ⇒ 后端按 apps/<resource> 解析（与复刻端同口径，已对拍）。
  const url =
    BASE +
    '/k8s/resource/create?apiGroup=apps&apiVersion=v1&clusterId=' +
    CLUSTER_UID +
    '&namespace=default&resource=replicasets';
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2000);

  const yamlBox = page.locator('textarea').first();
  await yamlBox.fill(
    'apiVersion: apps/v1\nkind: ReplicaSet\nmetadata:\n  name: kb-issue127-probe\n  namespace: default\nspec:\n  selector:\n    matchLabels:\n      app: probe\n  template:\n    metadata:\n      labels:\n        app: probe\n    spec:\n      containers:\n        - name: c1\n          image: nginx:alpine\n',
  );
  await yamlBox.press('Tab');
  await page.waitForTimeout(800);

  await page.getByRole('button', { name: '选择节点', exact: true }).click();
  const nodeDialog = page.locator('.el-dialog:visible');
  await nodeDialog.waitFor({ timeout: 8000 });
  check(
    '节点对话框标题 = 选择节点',
    (await nodeDialog.locator('.el-dialog__title').textContent())?.trim() ===
      '选择节点',
    (await nodeDialog.locator('.el-dialog__title').textContent())?.trim(),
  );

  const nodeRows = nodeDialog.locator('.el-table__row');
  await nodeRows
    .first()
    .waitFor({ timeout: 15_000 })
    .catch(() => {});
  const nodeCount = await nodeRows.count();
  check('节点表有数据', nodeCount > 0, '行数=' + nodeCount);
  const firstNode = (await nodeRows.first().textContent())?.trim() || '';
  note('首个节点行', firstNode.replace(/\s+/g, ' ').slice(0, 80));

  await nodeRows.first().click();
  await page.waitForTimeout(400);
  const okBtn = nodeDialog.getByRole('button', { name: '确定', exact: true });
  check(
    '选中节点后「确定」可点',
    await okBtn.isEnabled(),
    'enabled=' + (await okBtn.isEnabled()),
  );
  await okBtn.click();
  await page.waitForTimeout(1200);
  const yamlAfter = await yamlBox.inputValue();
  const nodeLine = yamlAfter.split('\n').find((l) => l.includes('nodeName'));
  check('nodeName 写回 YAML', !!nodeLine, nodeLine || yamlAfter.slice(0, 200));

  // 标签对话框：候选键值对应与 list-nodes 返回逐项对账
  const nodesResp = await apiGet(
    '/api/k8s.kuboard.cn/v4/list-nodes?clusterId=' +
      CLUSTER_UID +
      '&namespace=default&resource=replicasets&resourceName=kb-issue127-probe',
    token,
  );
  const nodeItems = nodesResp.body?.items || [];
  const expectedPairs = new Set();
  for (const n of nodeItems) {
    for (const [k, v] of Object.entries(n?.metadata?.labels || {})) {
      if (k === 'kubernetes.io/hostname') continue;
      expectedPairs.add(k + '=' + v);
    }
  }
  note(
    '节点标签键值对（排除 kubernetes.io/hostname）',
    JSON.stringify([...expectedPairs]),
  );

  await page.getByRole('button', { name: '选择标签', exact: true }).click();
  const labelDialog = page.locator('.el-dialog:visible');
  await labelDialog.waitFor({ timeout: 8000 });
  check(
    '标签对话框标题 = 选择标签',
    (await labelDialog.locator('.el-dialog__title').textContent())?.trim() ===
      '选择标签',
    (await labelDialog.locator('.el-dialog__title').textContent())?.trim(),
  );
  const labelRows = labelDialog.locator('.el-table__row');
  await labelRows
    .first()
    .waitFor({ timeout: 8000 })
    .catch(() => {});
  const labelCount = await labelRows.count();
  check(
    '标签候选行数 = 节点标签去重后（排除 hostname）',
    labelCount === expectedPairs.size,
    '页面 ' + labelCount + ' 行 / 预期 ' + expectedPairs.size + ' 行',
  );
  await labelDialog.getByRole('button', { name: '取消', exact: true }).click();
  await page.waitForTimeout(500);
}

// ── ISSUE-128：健康页（诊断动作 / 反向代理探测 / 集群动作） ─────────
{
  await page.goto(BASE + '/config/health', { waitUntil: 'networkidle' });
  await page.waitForTimeout(2500);

  const cardTitles = await page
    .locator('.health-section .el-card__header')
    .allTextContents();
  note(
    '健康页卡片',
    JSON.stringify(
      cardTitles.map((t) => t.replace(/\s+/g, ' ').trim()).slice(0, 12),
    ),
  );
  check(
    '健康页含「反向代理」「集群」两块',
    cardTitles.some((t) => t.includes('反向代理')) &&
      cardTitles.some((t) => t.includes('集群')),
    cardTitles.length + ' 块',
  );

  // ④ 反向代理：开始探测
  const probeBefore = writes.length;
  await page
    .getByRole('button', { name: '开始探测', exact: true })
    .first()
    .click();
  await page.waitForTimeout(6000);
  const probeWrite = writes
    .slice(probeBefore)
    .find((w) => w.path.includes('/proxy-probe'));
  check(
    '反向代理探测发出 POST /diagnostics/proxy-probe',
    !!probeWrite,
    probeWrite?.path || 'none',
  );
  const proxyStatus = await page
    .locator('.health-proxy .status-line')
    .first()
    .textContent()
    .catch(() => '');
  check(
    '反向代理面板回显探测状态',
    !!proxyStatus && proxyStatus.trim().length > 0,
    proxyStatus.replace(/\s+/g, ' ').trim().slice(0, 120),
  );

  // ⑦ 集群表：检测连通性
  const actionBefore = writes.length;
  const pingBtn = page
    .locator('.el-table__row')
    .filter({ hasText: CLUSTER_NAME })
    .first()
    .getByRole('button', { name: '检测连通性', exact: true });
  const hasPing = (await pingBtn.count()) > 0;
  check(
    '集群表 k3s43 行有「检测连通性」按钮',
    hasPing,
    'count=' + (await pingBtn.count()),
  );
  if (hasPing) {
    await pingBtn.click();
    await page.waitForTimeout(2500);
    const actionWrite = writes
      .slice(actionBefore)
      .find((w) => w.path.includes('/diagnostics/actions'));
    check(
      '集群动作发出 POST /diagnostics/actions',
      !!actionWrite,
      actionWrite?.path || 'none',
    );
    if (actionWrite) {
      note('diagnostics/actions body', actionWrite.body);
    }
    const box = page.locator('.el-message-box:visible');
    const boxTitle =
      (
        await box
          .locator('.el-message-box__title')
          .textContent()
          .catch(() => '')
      )?.trim() || '';
    check(
      '弹出「检测连通性」结果框',
      boxTitle.includes('检测连通性'),
      boxTitle,
    );
    if (boxTitle) {
      await box
        .getByRole('button', { name: '确定', exact: true })
        .click()
        .catch(() => {});
      await page.waitForTimeout(600);
    }
  }

  // ⑥ 容器文件传输自检：真跑一次探针
  const transferCard = page
    .locator('.el-card')
    .filter({ hasText: '容器文件传输自检' })
    .first();
  const clusterSel = transferCard.locator(
    '[data-testid=health-container-transfer-cluster]',
  );
  await clusterSel.click();
  const clusterDropdown = page.locator('.el-select-dropdown:visible').last();
  await clusterDropdown.waitFor({ timeout: 8000 });
  const k3s43Opt = clusterDropdown
    .locator('.el-select-dropdown__item')
    .filter({ hasText: CLUSTER_NAME })
    .first();
  await k3s43Opt.waitFor({ timeout: 8000 });
  await k3s43Opt.click();
  await page.waitForTimeout(1500);

  const nsSel = transferCard.locator(
    '[data-testid=health-container-transfer-namespace]',
  );
  const nsPicked = await pickFirstOption(nsSel);
  note('容器传输自检：命名空间', nsPicked);

  const podSel = transferCard.locator(
    '[data-testid=health-container-transfer-pod]',
  );
  const podPicked = await pickFirstOption(podSel);
  note('容器传输自检：容器组', podPicked);

  const probeBtn = transferCard.locator(
    '[data-testid=health-container-transfer-btn]',
  );
  const tBefore = writes.length;
  await probeBtn.click();
  await page.waitForTimeout(8000);
  const tWrite = writes
    .slice(tBefore)
    .find((w) => w.path.includes('/diagnostics/actions'));
  check(
    '容器传输自检发出 POST /diagnostics/actions',
    !!tWrite,
    tWrite?.body?.slice(0, 200) || 'none',
  );
  if (tWrite) {
    let body = null;
    try {
      body = JSON.parse(tWrite.body);
    } catch {
      body = null;
    }
    check(
      '自检动作 = container-transfer-probe 且带集群/名称空间/容器组',
      body?.action === 'container-transfer-probe' &&
        body?.clusterId === CLUSTER_UID &&
        !!body?.namespace &&
        !!body?.pod,
      JSON.stringify(body),
    );
  }
  const transferText = await transferCard.innerText().catch(() => '');
  check(
    '自检面板回显结论',
    /写入|原因|耗时|dd/i.test(transferText),
    transferText.replace(/\s+/g, ' ').slice(-220),
  );
}

const realErrors = errors.filter(
  (e) =>
    !e.includes('favicon') &&
    !e.includes('Download the Vue Devtools') &&
    !e.includes('WebSocket') &&
    !e.includes('net::ERR'),
);
check(
  '控制台无 error',
  realErrors.length === 0,
  realErrors.slice(0, 3).join(' | '),
);

await page.screenshot({
  path: 'work/issue127-128-43-health.png',
  fullPage: false,
});
await browser.close();

const failed = results.filter((r) => !r.ok);
console.log(
  '\n==== 合计 ' +
    results.length +
    ' 项，通过 ' +
    (results.length - failed.length) +
    '，失败 ' +
    failed.length +
    ' ====',
);
process.exit(failed.length === 0 ? 0 : 1);
