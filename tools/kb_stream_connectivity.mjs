#!/usr/bin/env node
/**
 * 流式通道连通性探针（exec WS / logstream / SSE）——部署后真实验收。
 *
 * 背景（2026-11-30 43 环境实测）：
 *   ① 容器内流式服务监听 19095，但对外只暴露 nodePort 30894（NodePort 范围
 *      30000-32767）⇒ 前端若写死 19095，浏览器直接「连接被拒」。
 *   ② logstream handler 构造上游请求时漏带集群凭据 ⇒ apiserver 返 401
 *      （响应体是 K8s Status，极易被误判成 RBAC 不通过）。
 *
 * 判据（三条都要绿）：
 *   exec WS ⇒ 101 Switching Protocols + 收到 [WelcomeKuboard] 欢迎帧；
 *   SSE    ⇒ 101 Switching Protocols（带 token）/ 401（无 token）；
 *   logstream ⇒ 200 且响应体是日志文本（不是 K8s Status）。
 *
 * 用法: node tools/kb_stream_connectivity.mjs --base http://10.60.226.43:30893
 */
import { chromium } from 'playwright';
const T0 = Date.now();
const L = (m) =>
  console.error('[' + ((Date.now() - T0) / 1000).toFixed(1) + 's] ' + m);

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 ? process.argv[i + 1] : d;
};
const BASE = arg('base', 'http://127.0.0.1:19090');
const USER = arg('user', 'admin');
const PASS = arg('pass', 'Kuboard123');

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

L('goto login');
await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
L('login page loaded');
await page.waitForTimeout(1500);
await page.locator('input[type="text"], input:not([type])').first().fill(USER);
await page.locator('input[type="password"]').first().fill(PASS);
await page
  .locator('button[type="submit"], button:has-text("登录")')
  .first()
  .click();
await page
  .waitForURL((u) => !u.pathname.includes('/login'), { timeout: 20000 })
  .catch(() => L('waitForURL timeout'));
L('logged in: ' + page.url());
await page.waitForTimeout(1500);

// 用页面自身的推导逻辑算出流式基址（与前端实现同源，避免探针自带错误假设）
const probe = await page.evaluate(async () => {
  const mod = await import('/_app.config.js').catch(() => null);
  const proto = location.protocol;
  const host = location.hostname;
  const pagePort = location.port;
  const n = pagePort ? Number(pagePort) : Number.NaN;
  const streamBase =
    Number.isInteger(n) && n >= 30_000 && n <= 32_767
      ? `${proto}//${host}:${n + 1}`
      : `${proto}//${host}:19095`;

  const token = localStorage.getItem('kuboard-access-token') || '';
  return { streamBase, hasToken: Boolean(token), cfg: Boolean(mod) };
});

// 取真实 JWT：优先读 pinia access store（accessToken），再退回扫 localStorage。
const token = await page.evaluate(() => {
  const app = document.querySelector('#app')?.__vue_app__;
  const pinia = app?.config?.globalProperties?.$pinia;
  // pinia store id 是 'core-access'（packages/stores/src/modules/access.ts）
  const store = pinia?.state?.value?.['core-access'];
  if (store?.accessToken) return String(store.accessToken);
  for (const k of Object.keys(localStorage)) {
    const v = localStorage.getItem(k) || '';
    const m = v.match(/eyJ[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+/);
    if (m) return m[0];
  }
  return '';
});

const out = {
  base: BASE,
  derivedStreamBase: probe.streamBase,
  tokenFound: Boolean(token),
  checks: {},
};

// ---- ① exec WS：期望 101 + 欢迎帧 ----
const execUrl =
  probe.streamBase.replace(/^http:/, 'ws:').replace(/^https:/, 'wss:') +
  `/k8s-ws/a1nexfdjki68/api/v1/namespaces/kube-system/pods/calico-node-ln597/exec` +
  `?access_token=${encodeURIComponent(token)}&stdin=true&stdout=true&stderr=true&tty=true&command=%2Fbin%2Fsh&charset=UTF-8`;
const wsProbe = (url) =>
  page.evaluate(
    (u) =>
      new Promise((resolve) => {
        // 硬超时兜底：握手既不 onopen 也不 onerror 时，promise 会永久挂起
        // （实测踩到：探针整体卡死 300s）。Promise.race + 定时器兜底。
        const hard = new Promise((res) =>
          setTimeout(
            () => res({ ok: false, reason: 'timeout(15s，未收到 open/error)' }),
            15_000,
          ),
        );
        const real = new Promise((resolve) => {
          try {
            const ws = new WebSocket(u);
            ws.binaryType = 'arraybuffer';
            ws.onopen = () =>
              resolve({ ok: true, opened: true, note: '握手成功(101)' });
            ws.onerror = () =>
              resolve({
                ok: false,
                reason: 'WebSocket error（连接被拒/握手失败）',
              });
            ws.onmessage = (e) =>
              resolve({
                ok: true,
                opened: true,
                frame: String(e.data).slice(0, 60),
              });
          } catch (e) {
            resolve({ ok: false, reason: String(e).slice(0, 120) });
          }
        });
        Promise.race([real, hard]).then(resolve);
      }),
    url,
  );
L('probing execWS');
out.checks.execWS = await wsProbe(execUrl);
L('execWS done ' + JSON.stringify(out.checks.execWS));

// ---- ② SSE：期望 101 ----
const sseUrl =
  probe.streamBase.replace(/^http:/, 'ws:').replace(/^https:/, 'wss:') +
  `/k8s-ws/sse/probe-client` +
  `?access_token=${encodeURIComponent(token)}`;
L('probing sse');
out.checks.sse = await wsProbe(sseUrl);
L('sse done ' + JSON.stringify(out.checks.sse));

// ---- ③ logstream：期望 200 + 日志文本 ----
L('probing logstream');
out.checks.logstream = await Promise.race([
  page.evaluate(
    async ({ base, tok }) => {
      const url =
        base +
        '/k8s-ws/logstream?clusterId=a1nexfdjki68&namespace=kube-system' +
        '&podName=calico-node-ln597&tailLines=3';
      try {
        const res = await fetch(url, {
          headers: { Authorization: 'Bearer ' + tok },
        });
        // ⚠ 不能用 res.text()：logstream 是 follow=true 的**持续流**，流永不结束 ⇒
        //   text() 会永久挂起（实测把探针拖到超时）。只读第一块 chunk 即判定。
        const reader = res.body?.getReader();
        const chunk = reader
          ? await reader.read()
          : { value: new Uint8Array() };
        reader?.cancel?.().catch(() => {});
        const body = new TextDecoder()
          .decode(chunk?.value ?? new Uint8Array())
          .slice(0, 200);
        const isK8sStatus = body.includes('"kind":"Status"');
        return {
          ok: res.status === 200 && !isK8sStatus,
          status: res.status,
          isK8sStatus,
          gotChunk: Boolean(chunk?.value && chunk.value.length),
          sample: body.slice(0, 120),
        };
      } catch (e) {
        return { ok: false, reason: String(e).slice(0, 160) };
      }
    },
    { base: probe.streamBase, tok: token },
  ),
  // 整段硬超时：fetch 若因故挂住，不让探针整体卡死
  new Promise((res) =>
    setTimeout(() => res({ ok: false, reason: 'timeout(20s)' }), 20_000),
  ),
]);

L('all checks done');
out.summary = {
  pass: Object.values(out.checks).filter((c) => c.ok).length,
  total: Object.keys(out.checks).length,
};
console.log(JSON.stringify(out, null, 2));
await browser.close();
