#!/usr/bin/env node
/**
 * KuBuddy vben 版 —— 全量路由可达性探针（v2）。
 *
 * 相比 v1 修掉两个判据缺陷：
 *   ① **路由参数占位符未替换**：后端菜单下发的 path 含 :clusterId / :namespace /
 *      :version / :name / :uid 等占位符，直接拿去做 URL 访问必然落不到页面 ⇒
 *      现在登录后用真实集群 uid / 命名空间 / 管理员 uid 把占位符替换掉再访问。
 *   ② **未解析组件检测**：DOM 里出现字面量 el-* 标签 = Element Plus 组件没全局注册。
 *
 * 用法:
 *   node tools/kb_route_probe.mjs [--base http://127.0.0.1:19090] [--routes a,b,c]
 */
import { readFileSync } from 'node:fs';

import { chromium } from 'playwright';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : def;
}

const BASE = arg('base', 'http://127.0.0.1:19090');
const ROUTES = arg(
  'routes',
  '/home/index,/k8s/api/nodes,/cluster/clusters,/auth/users,/audit/event,/profile,/config/systemconfigs',
)
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

let consoleErrors = [];
page.on('console', (m) => {
  if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 200));
});

// ⚠️ 必须在**登录之前**注册：登录后浏览器会带 Bearer 头发数据请求，
//    监听器注册晚了就抓不到那个头（而 localStorage 里是加密的，读不出来）。
let bearer = '';
page.on('request', (r) => {
  if (bearer) return;
  const h = r.headers()['authorization'] || r.headers()['Authorization'];
  if (h && h.startsWith('Bearer ')) bearer = h.slice('Bearer '.length).trim();
});

// 登录（抽成函数：会话被并发登录踢掉时需要重新登录，见循环里的自愈）
async function doLogin() {
  // ⚠️ 已登录时访问 /login 会被前端路由守卫弹回首页 ⇒ 登录表单不存在 ⇒
  // 先清 localStorage 的 token 再进登录页。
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
  await page.waitForTimeout(1200);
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
  await page
    .waitForURL((u) => !u.pathname.includes('/login'), { timeout: 20000 })
    .catch(() => {});
  await page.waitForTimeout(2000);
}

await doLogin();

// ⚠️ 取 accessToken：**从页面请求头里抓 Bearer**（不是从 localStorage）。
//
// 为什么不能用 localStorage（2026-11-30 实测）：vben 重构后 access store 的持久化
//   是**加密**的（键 kuboard-5.7.0-prod-core-access，值是二进制乱码）⇒
//   JSON.parse 必然失败 ⇒ 旧写法恒返回空串 ⇒
//   ⇒ 路由占位符 :clusterId/:uid/:namespace 全部替换成 'unknown-cluster'/'unknown-uid'
//   ⇒ **探针一直在用假集群 URL 测页面**（页面壳照样渲染 ⇒ 照样判绿）＝ 假绿。
// 而请求头里的 Authorization 是**浏览器当前会话正在用的同一个 token**
//   ⇒ 不用再调一次登录接口（那会顶掉浏览器会话 ⇒ 全站 StaleLogin）。
// localStorage 取法保留为**兜底**（万一将来是明文存储）
const tokenFromStorage = await page.evaluate(() => {
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i) || '';
    const raw = localStorage.getItem(key) || '';
    if (!raw.includes('accessToken')) continue;
    try {
      const parsed = JSON.parse(raw);
      const v = parsed?.value ?? parsed;
      if (v?.accessToken) return v.accessToken;
    } catch {}
  }
  return '';
});
const token = bearer || tokenFromStorage;

/** 用真实值替换路由占位符。 */
const subs = {
  ':clusterId': 'unknown-cluster',
  ':clusterIdOrName': 'unknown-cluster',
  ':name': 'nginx',
  ':namespace': 'default',
  ':uid': 'unknown-uid',
  ':version': 'v1',
};

if (token) {
  const headers = { Authorization: `Bearer ${token}` };
  try {
    const cRes = await page.request.get(
      `${BASE}/api/cluster.kuboard.cn/v4/cluster?pageNum=1&pageSize=100`,
      { headers },
    );
    const cJson = await cRes.json();
    const first = cJson?.data?.list?.[0];
    if (first?.metadata?.uid) {
      subs[':clusterId'] = first.metadata.uid;
      subs[':clusterIdOrName'] = first.metadata.uid;
    }
  } catch {}
  try {
    const pRes = await page.request.get(
      `${BASE}/api/login.kuboard.cn/v4/login-get-profile`,
      { headers },
    );
    const pJson = await pRes.json();
    const uid = pJson?.data?.metadata?.uid;
    if (uid) subs[':uid'] = uid;
  } catch {}
  try {
    const nRes = await page.request.get(
      `${BASE}/k8s-api/${subs[':clusterId']}/api/v1/namespaces`,
      { headers },
    );
    const nJson = await nRes.json();
    const ns = nJson?.items?.[0]?.metadata?.name;
    if (ns) subs[':namespace'] = ns;
  } catch {}
}

// 实时菜单路径集合（**未替换占位符**）：用来判定「这条路由本来该不该存在」。
// ⚠️ 2026-11-30（变更 #17）：清单若来自静态快照，会残留**集群已卸载的 CRD 页**
//   ⇒ 那些页必然 404/空白 ⇒ 整轮假红（实测 26 个 /k8s/cr/** 页）。
//   ⇒ 404/空白只对「实时菜单里存在」的路由算失败；不在菜单里的归为
//   **预期 404（该资源已不在集群 / 清单过期）**，单独列出、不判红。
const liveMenu = new Set();
if (token) {
  console.error('探针取到的 token 长度：' + token.length);
  try {
    const mRes = await page.request.get(
      `${BASE}/api/login.kuboard.cn/v4/login-menu`,
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    const mJson = await mRes.json();
    const walk = (node) => {
      if (Array.isArray(node)) {
        node.forEach(walk);
      } else if (node && typeof node === 'object') {
        for (const [k, v] of Object.entries(node)) {
          if (
            (k === 'path' || k === 'url' || k === 'route') &&
            typeof v === 'string' &&
            v.startsWith('/')
          ) {
            liveMenu.add(v);
          }
          walk(v);
        }
      }
    };
    walk(mJson);
  } catch {}
}

function resolve(route) {
  let out = route;
  for (const [k, v] of Object.entries(subs)) out = out.split(k).join(v);
  return out;
}

const results = [];
for (const route of ROUTES) {
  consoleErrors = [];
  const target = resolve(route);
  await page.goto(BASE + target, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2200);
  let text = await page
    .locator('body')
    .innerText()
    .catch(() => '');
  // ⚠️ 自愈：会话被**并发登录**踢掉（后端回 [StaleLogin]）⇒ 页面被踢成空页
  // ⇒ 探针会误判「空白页」（**假红**）。「同账号新登录 ⇒ 旧会话失效」是原版
  // 行为、与页面本身无关 ⇒ 这里重新登录再测一次该页（一次为限）。
  // KB_PROBE_NO_SELFHEAL=1 ⇒ 关闭自愈（用于复现/定位该假红）。
  if (
    !process.env.KB_PROBE_NO_SELFHEAL &&
    consoleErrors.some((e) => e.includes('[StaleLogin]'))
  ) {
    consoleErrors = [];
    try {
      await doLogin();
      await page.goto(BASE + target, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(2200);
      text = await page
        .locator('body')
        .innerText()
        .catch(() => '');
    } catch (e) {
      // 自愈失败 ⇒ 页面确实坏了 ⇒ 记一条错误，让判据把它算成失败（不吞）。
      consoleErrors.push('[selfheal-failed] ' + String(e).slice(0, 160));
    }
  }
  // 空白页重试：首屏渲染慢的页面可能只抓到骨架 ⇒ 再等 1.5s 重读一次，
  // 仍为空才算「空白页」。目的是**避免假红**（门禁头号死法）。
  if (text.trim().length < 80) {
    await page.waitForTimeout(1500);
    text = await page
      .locator('body')
      .innerText()
      .catch(() => '');
  }
  // 精确判定「命中 404 页」：vben 的 not-found 页固定文案是「未找到页面」。
  // ⚠️ 之前用 /404|Not Found|抱歉/ 这种宽松正则会把「API 报 404」的正常页面误判成 404 页。
  const is404 = /未找到页面|页面不存在/.test(text.slice(0, 800));
  // 未解析组件检测：Vue 解析不到组件时会按字面量标签名渲染（例如 <el-button>），
  // 真实组件只会渲染成 div/span/ul 等常规标签 ⇒ 出现 el-* 字面量标签即为「组件没注册」。
  // ⚠️ 同时覆盖「图标组件被当成原生标签」的字面量 <lucide:xxx> / <mdi:xxx>：
  //    那是把 iconify 字符串喂给 <component :is> 的症状（ISSUE-072 ⑰ 实测：首页 5 处）。
  const unresolved = await page.evaluate(() => {
    const tags = {};
    document.querySelectorAll('*').forEach((el) => {
      const t = el.tagName.toLowerCase();
      if (t.startsWith('el-') || t.includes(':')) tags[t] = (tags[t] || 0) + 1;
    });
    return tags;
  });
  results.push({
    route,
    inScope: liveMenu.size === 0 ? true : liveMenu.has(route),
    resolved: target,
    landed: page.url().replace(BASE, ''),
    textLen: text.length,
    is404,
    unresolved,
    unresolvedCount: Object.values(unresolved).reduce((a, b) => a + b, 0),
    sample: text.replace(/\s+/g, ' ').slice(0, 160),
    consoleErrors: consoleErrors.slice(0, 3),
  });
}

const summary = {
  base: BASE,
  count: results.length,
  liveMenuSize: liveMenu.size,
  unresolvedTotal: results.reduce((a, r) => a + r.unresolvedCount, 0),
  // ⚠️ 只有**实时菜单里存在**的路由，404/空白才算失败；
  //    不在菜单里的（集群已卸载该 CRD / 清单残留旧 uid）⇒ 预期 404，不判红。
  notFound: results.filter((r) => r.is404 && r.inScope).map((r) => r.route),
  emptyPages: results
    .filter((r) => r.textLen < 80 && r.inScope)
    .map((r) => r.route),
  expected404: results.filter((r) => r.is404 && !r.inScope).map((r) => r.route),
  expectedEmpty: results
    .filter((r) => r.textLen < 80 && !r.inScope)
    .map((r) => r.route),
  withConsoleErrors: results.filter((r) => r.consoleErrors.length > 0).length,
  results,
};
console.log(JSON.stringify(summary, null, 2));

await browser.close();

// ⚠️ 必须以退出码表态（2026-11-29 修）：
//   此前本脚本只打印 JSON、恒退出 0 ⇒ verify_fe.sh 里「325 页路由探针」这一步
//   是个**永远绿**的假绿门禁（页面真的坏了也不会红）。
const failures = [];
if (summary.notFound.length > 0) {
  failures.push(
    summary.notFound.length +
      ' 个页面命中 404：' +
      summary.notFound.slice(0, 10).join(', '),
  );
}
if (summary.unresolvedTotal > 0) {
  const pages = summary.results
    .filter((r) => r.unresolvedCount > 0)
    .map((r) => r.route);
  failures.push(
    summary.unresolvedTotal +
      ' 个未解析组件字面量标签，涉及 ' +
      pages.length +
      ' 页：' +
      pages.slice(0, 10).join(', '),
  );
}
if (summary.emptyPages.length > 0) {
  failures.push(
    summary.emptyPages.length +
      ' 个空白页：' +
      summary.emptyPages.slice(0, 10).join(', '),
  );
}
if (failures.length > 0) {
  console.error('\nROUTE_PROBE_FAIL（' + failures.length + ' 条）：');
  for (const f of failures) console.error('  - ' + f);
  process.exit(1);
}
if (summary.expected404.length || summary.expectedEmpty.length) {
  console.log(
    '（预期 404/空白，不判红：该路径不在实时菜单里 —— 集群已无该 CRD 或清单残留旧 uid）' +
      ' 404:' +
      summary.expected404.length +
      ' 空白:' +
      summary.expectedEmpty.length +
      ' 例：' +
      summary.expected404.concat(summary.expectedEmpty).slice(0, 6).join(', '),
  );
}
console.log(
  'ROUTE_PROBE_OK（' +
    summary.count +
    ' 页（实时菜单 ' +
    summary.liveMenuSize +
    ' 条）：' +
    '404 0 / 未解析组件 0 / 空白页 0）',
);
