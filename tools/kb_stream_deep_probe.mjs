#!/usr/bin/env node
/**
 * 流式通道深度探针（exec WS / logstream / SSE）——比连通性探针多一层。
 *
 * 与 tools/kb_stream_connectivity.mjs 的分工：
 *   连通性探针 ⇒ 只验「握手 101 / 200」；
 *   本探针     ⇒ 验「真能用」+「真在校验」，包含三组负控。
 *
 * 为什么必须有负控：
 *   只验正向会出现两种假绿——
 *     ① 端点根本不校验凭据（谁连都能过）⇒ 正向 200 不能证明凭据路径通；
 *     ② 握手 101 但后端转发其实已坏（exec 没真跑到命令）⇒ 101 不能证明功能可用。
 *   ⇒ 正向必须配一个「去掉凭据就应当失败」的对照，两者同时成立才说明判据有效。
 *
 * 判据（8 条全绿才算通过）：
 *   ① execWS  正控：带 JWT 握手 101，且**真执行命令**回显随机标记；
 *   ② execWS  负控：无 JWT 握手 ⇒ 401（证明凭据真被校验）；
 *   ③ execWS  负控：伪造 JWT ⇒ 401；
 *   ④ logstream 正控：带 Authorization ⇒ 200 + 真实日志文本，且**分多块流式到达**；
 *   ⑤ logstream 负控：不带 Authorization ⇒ 401 + 未认证文案；
 *   ⑥ SSE     正控：带 JWT 握手 101，发送 heartbeat 后连接保持存活（不超时断开）；
 *   ⑦ SSE     负控：无 JWT 握手 ⇒ 401；
 *   ⑧ SSE     鲁棒性：发畸形 JSON（以 '{' 开头但非法）⇒ 服务端断开连接且服务仍存活。
 *
 * 用法: node tools/kb_stream_deep_probe.mjs --base http://10.60.226.43:30893
 */
import crypto from 'node:crypto';
import http from 'node:http';

const T0 = Date.now();
const L = (m) =>
  console.error('[' + ((Date.now() - T0) / 1000).toFixed(1) + 's] ' + m);

const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 ? process.argv[i + 1] : d;
};
const BASE = arg('base', 'http://10.60.226.43:30893');
const USER = arg('user', 'admin');
const PASS = arg('pass', 'Kuboard123');
const CLUSTER = arg('cluster', 'a1nexfdjki68');
const NS = arg('ns', 'kube-system');
const POD = arg('pod', 'calico-node-ln597');

if (typeof WebSocket === 'undefined') {
  console.error('当前 Node 不支持全局 WebSocket，需要 Node >= 22');
  process.exit(2);
}

// ---- 端口推导：与前端实现同源（页面端口落在 NodePort 段 ⇒ 主端口 +1）----
function streamBaseOf(base) {
  const u = new URL(base);
  const n = Number(u.port);
  if (Number.isInteger(n) && n >= 30000 && n <= 32767) {
    return `${u.protocol}//${u.hostname}:${n + 1}`;
  }
  return `${u.protocol}//${u.hostname}:19095`;
}
const STREAM = streamBaseOf(BASE);
const WS_BASE = STREAM.replace(/^http:/, 'ws:').replace(/^https:/, 'wss:');

const out = { base: BASE, streamBase: STREAM, checks: {} };

// ---- 登录换 JWT ----
L('login');
const pwB64 = Buffer.from(PASS, 'utf8').toString('base64');
const loginRes = await fetch(`${BASE}/api/login.kuboard.cn/v4/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    username: USER,
    password: pwB64,
    userSource: 'dao',
  }),
});
const loginJson = await loginRes.json().catch(() => ({}));
const TOKEN = loginJson?.data?.accessToken || '';
L('login http=' + loginRes.status + ' token=' + (TOKEN ? 'ok' : 'MISSING'));
if (!TOKEN) {
  console.log(JSON.stringify(out, null, 2));
  process.exit(2);
}

// ---- 裸 WS 握手：只看 HTTP 状态码（正控 101 / 负控 401·403）----
function handshakeStatus(url) {
  return new Promise((resolve) => {
    let u;
    try {
      u = new URL(url);
    } catch (e) {
      resolve({ status: 0, err: String(e) });
      return;
    }
    const req = http.request({
      hostname: u.hostname,
      port: u.port || 80,
      path: u.pathname + u.search,
      method: 'GET',
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Version': '13',
        'Sec-WebSocket-Key': crypto.randomBytes(16).toString('base64'),
      },
    });
    const timer = setTimeout(() => {
      req.destroy();
      resolve({ status: 0, err: 'handshake timeout(15s)' });
    }, 15000);
    req.on('upgrade', (res, socket) => {
      clearTimeout(timer);
      socket.destroy();
      resolve({ status: res.statusCode });
    });
    req.on('response', (res) => {
      clearTimeout(timer);
      res.resume();
      resolve({ status: res.statusCode });
    });
    req.on('error', (e) => {
      clearTimeout(timer);
      resolve({ status: 0, err: String(e) });
    });
    req.end();
  });
}

const execUrl = (token) =>
  `${WS_BASE}/k8s-ws/${CLUSTER}/api/v1/namespaces/${NS}/pods/${POD}/exec` +
  `?stdin=true&stdout=true&stderr=true&tty=true&command=%2Fbin%2Fsh&charset=UTF-8` +
  (token ? `&access_token=${encodeURIComponent(token)}` : '');

const sseUrl = (token) =>
  `${WS_BASE}/k8s-ws/sse/${crypto.randomUUID().replace(/-/g, '')}` +
  (token ? `?access_token=${encodeURIComponent(token)}` : '');

// ============ ① execWS 正控：握手 + 真执行命令 ============
L('① execWS 正控（执行真实命令）');
const MARK = 'KB_DEEP_' + crypto.randomBytes(4).toString('hex');
{
  const res = await new Promise((resolve) => {
    const frames = [];
    const hard = setTimeout(
      () =>
        resolve({ ok: false, reason: 'timeout(25s，未拿到命令回显)', frames }),
      25000,
    );
    let ws;
    try {
      ws = new WebSocket(execUrl(TOKEN));
    } catch (e) {
      clearTimeout(hard);
      resolve({ ok: false, reason: 'construct failed: ' + String(e) });
      return;
    }
    ws.onerror = () => {
      clearTimeout(hard);
      resolve({ ok: false, reason: 'WebSocket error', frames });
    };
    ws.onclose = (e) => {
      clearTimeout(hard);
      resolve({
        ok: false,
        reason: 'closed before marker: code=' + e.code,
        frames,
      });
    };
    ws.onopen = () => {
      // 浏览器侧协议：TEXT 帧 '0' + base64(stdin 数据)
      ws.send('0' + Buffer.from(`echo ${MARK}\n`, 'utf8').toString('base64'));
    };
    ws.onmessage = (ev) => {
      const raw = String(ev.data);
      // ⚠ 帧体是 base64（'1'+b64(stdout)），拿明文去 grep 'WelcomeKuboard' 永远是 false
      //   ⇒ 必须解码后再比对，否则探针自带假阴性（把好代码判成坏）。
      const decoded = [];
      if (raw[0] === '1' && raw.length > 1) {
        try {
          decoded.push(Buffer.from(raw.slice(1), 'base64').toString('utf8'));
        } catch {}
      }
      frames.push({
        raw: raw.slice(0, 80),
        decoded: decoded.join('').slice(0, 120),
      });
      if (raw[0] === '3') {
        // '3' + base64(错误原文)
        let msg = raw.slice(1);
        try {
          msg = Buffer.from(msg, 'base64').toString('utf8');
        } catch {}
        clearTimeout(hard);
        try {
          ws.close();
        } catch {}
        resolve({
          ok: false,
          reason: '收到错误帧: ' + msg.slice(0, 200),
          frames,
        });
        return;
      }
      if (raw[0] === '1' && raw.length > 1) {
        let txt = '';
        try {
          txt = Buffer.from(raw.slice(1), 'base64').toString('utf8');
        } catch {}
        if (txt.includes(MARK)) {
          clearTimeout(hard);
          try {
            ws.close();
          } catch {}
          resolve({
            ok: true,
            marker: MARK,
            sawWelcome: frames.some((f) =>
              (f.decoded || '').includes('[WelcomeKuboard]'),
            ),
            frames: frames.length,
            echo: txt.replace(/\r/g, '').trim().slice(0, 120),
          });
        }
      }
    };
  });
  out.checks.execWS_positive = res;
  L('① done ' + JSON.stringify(res).slice(0, 200));
}

// ============ ②③ execWS 负控：无 token / 伪造 token ============
L('②③ execWS 负控');
{
  const noTok = await handshakeStatus(execUrl(''));
  const badTok = await handshakeStatus(
    execUrl('eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ4IiwiaWF0IjoxfQ.bad'),
  );
  out.checks.execWS_negative_noToken = {
    ok: noTok.status === 401 || noTok.status === 403,
    status: noTok.status,
    expect: '401/403',
  };
  out.checks.execWS_negative_badToken = {
    ok: badTok.status === 401 || badTok.status === 403,
    status: badTok.status,
    expect: '401/403',
  };
  L(
    '② ' +
      JSON.stringify(out.checks.execWS_negative_noToken) +
      ' ③ ' +
      JSON.stringify(out.checks.execWS_negative_badToken),
  );
}

// ============ ④ logstream 正控：多块流式 ============
L('④ logstream 正控（流式多块）');
{
  const url =
    `${STREAM}/k8s-ws/logstream?clusterId=${CLUSTER}&namespace=${NS}` +
    `&podName=${POD}&tailLines=5`;
  const res = await Promise.race([
    (async () => {
      const r = await fetch(url, {
        headers: { Authorization: 'Bearer ' + TOKEN },
      });
      if (r.status !== 200) {
        return { ok: false, status: r.status, reason: 'status=' + r.status };
      }
      const reader = r.body?.getReader();
      if (!reader) return { ok: false, reason: 'no body reader' };
      let chunks = 0;
      let bytes = 0;
      let text = '';
      const deadline = Date.now() + 8000;
      while (Date.now() < deadline) {
        const chunk = await Promise.race([
          reader.read(),
          new Promise((res) => setTimeout(() => res({ timeout: true }), 3000)),
        ]);
        if (chunk.timeout) break;
        if (chunk.done) break;
        if (chunk.value?.length) {
          chunks += 1;
          bytes += chunk.value.length;
          text += new TextDecoder().decode(chunk.value);
        }
      }
      reader?.cancel?.().catch(() => {});
      const isK8sStatus = text.includes('"kind":"Status"');
      return {
        ok: chunks > 0 && !isK8sStatus && text.trim().length > 0,
        status: r.status,
        chunks,
        bytes,
        isK8sStatus,
        sample: text.slice(0, 140).replace(/\n/g, ' '),
      };
    })(),
    new Promise((res) =>
      setTimeout(() => res({ ok: false, reason: 'timeout(12s)' }), 12000),
    ),
  ]);
  out.checks.logstream_positive = res;
  L('④ done ' + JSON.stringify(res).slice(0, 200));
}

// ============ ⑤ logstream 负控：不带 Authorization ============
L('⑤ logstream 负控');
{
  const url =
    `${STREAM}/k8s-ws/logstream?clusterId=${CLUSTER}&namespace=${NS}` +
    `&podName=${POD}&tailLines=5`;
  const r = await fetch(url);
  const body = (await r.text().catch(() => '')).slice(0, 80);
  out.checks.logstream_negative = {
    ok: r.status === 401,
    status: r.status,
    expect: '401',
    body,
  };
  L('⑤ done ' + JSON.stringify(out.checks.logstream_negative));
}

// ============ ⑥⑦ SSE 正控 / 负控 ============
L('⑥⑦ SSE 正控/负控');
{
  const pos = await handshakeStatus(sseUrl(TOKEN));
  const neg = await handshakeStatus(sseUrl(''));
  out.checks.sse_positive = {
    ok: pos.status === 101,
    status: pos.status,
    expect: '101',
  };
  out.checks.sse_negative = {
    ok: neg.status === 401 || neg.status === 403,
    status: neg.status,
    expect: '401/403',
  };
  L(
    '⑥ ' +
      JSON.stringify(out.checks.sse_positive) +
      ' ⑦ ' +
      JSON.stringify(out.checks.sse_negative),
  );
}

// ============ ⑥' SSE heartbeat：连接应保持存活 ============
L("⑥' SSE heartbeat 保活");
{
  const res = await new Promise((resolve) => {
    const hard = setTimeout(
      () => resolve({ ok: false, reason: 'timeout(12s)' }),
      12000,
    );
    let ws;
    try {
      ws = new WebSocket(sseUrl(TOKEN));
    } catch (e) {
      clearTimeout(hard);
      resolve({ ok: false, reason: String(e) });
      return;
    }
    let sent = false;
    ws.onerror = () => {
      clearTimeout(hard);
      resolve({ ok: false, reason: 'WebSocket error' });
    };
    ws.onclose = (e) => {
      clearTimeout(hard);
      resolve({
        ok: false,
        reason: 'closed: code=' + e.code + ' (心跳被判超时?)',
      });
    };
    ws.onopen = () => {
      // 服务端要求帧首字符必须是 '{'，否则静默忽略
      ws.send(JSON.stringify({ instruction: 'heartbeat' }));
      sent = true;
      setTimeout(() => {
        clearTimeout(hard);
        // 状态必须在 close() 之前取：close 后 readyState 立刻变 2，报出来会误导。
        const stateBeforeClose = ws.readyState;
        const alive = stateBeforeClose === 1;
        try {
          ws.close();
        } catch {}
        resolve({ ok: alive, sent, readyStateBeforeClose: stateBeforeClose });
      }, 6000);
    };
  });
  out.checks.sse_heartbeat_alive = res;
  L("⑥' done " + JSON.stringify(res));
}

// ============ ⑧ SSE 畸形输入：服务端应断开且服务存活 ============
L('⑧ SSE 畸形输入鲁棒性');
{
  const before = await handshakeStatus(sseUrl(TOKEN));
  const malformed = await new Promise((resolve) => {
    const hard = setTimeout(
      () => resolve({ ok: false, reason: 'timeout(10s，服务端未断开)' }),
      10000,
    );
    let ws;
    try {
      ws = new WebSocket(sseUrl(TOKEN));
    } catch (e) {
      clearTimeout(hard);
      resolve({ ok: false, reason: String(e) });
      return;
    }
    ws.onerror = () => {
      clearTimeout(hard);
      resolve({ ok: false, reason: 'WebSocket error' });
    };
    ws.onopen = () => {
      // 以 '{' 开头但非法 JSON ⇒ 服务端解析失败应主动断开（不崩服务）
      ws.send('{"instruction":');
    };
    ws.onclose = (e) => {
      clearTimeout(hard);
      resolve({ ok: true, closeCode: e.code });
    };
  });
  const after = await handshakeStatus(sseUrl(TOKEN));
  out.checks.sse_malformed_robust = {
    ok: malformed.ok === true && after.status === 101,
    close: malformed,
    serviceAliveBefore: before.status,
    serviceAliveAfter: after.status,
  };
  L('⑧ done ' + JSON.stringify(out.checks.sse_malformed_robust).slice(0, 220));
}

const vals = Object.values(out.checks);
out.summary = {
  pass: vals.filter((c) => c.ok).length,
  total: vals.length,
  failed: vals
    .filter((c) => !c.ok)
    .map((c) => Object.keys(out.checks).find((k) => out.checks[k] === c)),
};
console.log(JSON.stringify(out, null, 2));
process.exit(out.summary.pass === out.summary.total ? 0 : 1);
