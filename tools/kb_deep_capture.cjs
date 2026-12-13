#!/usr/bin/env node
/**
 * 深度页面指纹采集（WebDriver 版，集群内零依赖运行）。
 * 每页采集：th 表头 / 行数 / 分页总数 / 工具栏按钮 / 页签 / 标签 /
 * placeholder / 可见文本段 / 空态 / 几何度量 / 截图。
 * 用法：node /tmp/kb_deep_capture.cjs --base http://x --out /tmp/o.json [--shots dir] [--limit N] [--paths "/a"] [--tag mine]
 */
const fs = require('node:fs');
const path = require('node:path');

const argv = process.argv.slice(2);
const arg = (n, d) => {
  const i = argv.indexOf('--' + n);
  return i >= 0 ? argv[i + 1] : d;
};
const BASE = arg('base', 'http://kuboard.kuboard.svc.cluster.local:80');
const OUT = arg('out', '/tmp/kb_capture.json');
const SHOTS = arg('shots', '');
const LIMIT = parseInt(arg('limit', '0'), 10);
const PATHS = (arg('paths', '') || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const TAG = arg('tag', 'side');
const USER = 'admin';
const PASS = 'Kuboard123';
const DRIVER = 'http://127.0.0.1:9515';
const SETTLE = 600;
const MAXWAIT = 30000;
const EMPTYWAIT = 12000;

if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let sessionId = null;

async function wd(method, p, body) {
  const res = await fetch(DRIVER + p, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(120000),
  });
  const t = await res.text();
  let j;
  try {
    j = JSON.parse(t);
  } catch {
    j = { raw: t.slice(0, 300) };
  }
  if (j.value && j.value.error)
    throw new Error(j.value.error + ': ' + (j.value.message || ''));
  return j.value;
}
const exec = (script, args = []) =>
  wd('POST', '/session/' + sessionId + '/execute/sync', { script, args });
const execAsync = (script, args = []) =>
  wd('POST', '/session/' + sessionId + '/execute/async', { script, args });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function newSession() {
  const v = await wd('POST', '/session', {
    capabilities: {
      alwaysMatch: {
        browserName: 'chrome',
        'goog:chromeOptions': {
          binary: process.env.CHROME_BIN || '/usr/bin/chromium-browser',
          args: [
            '--headless=new',
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-dev-shm-usage',
            '--disable-gpu',
            '--window-size=1600,900',
            '--force-device-scale-factor=1',
            '--lang=zh-CN',
          ],
        },
      },
    },
  });
  sessionId = v.sessionId;
}

const LOGIN_JS = `
  const setVal = (el, v) => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
    setter.call(el, v)
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
  }
  const u = document.querySelector('input[type="text"]:not([readonly])') || document.querySelector('input[placeholder*="用户名"]')
  const p = document.querySelector('input[type="password"]')
  if (!u || !p) return 'no-form'
  setVal(u, __USER__); setVal(p, __PASS__)
  const btn = [...document.querySelectorAll('button')].find(b => /登录|Login|Sign in/i.test(b.innerText || ''))
  if (!btn) return 'no-button'
  btn.click()
  return 'clicked'
`
  .replace('__USER__', JSON.stringify(USER))
  .replace('__PASS__', JSON.stringify(PASS));

async function login() {
  for (let i = 0; i < 3; i++) {
    await wd('POST', '/session/' + sessionId + '/url', {
      url: BASE + '/login',
    });
    for (let k = 0; k < 90; k++) {
      const ok = await exec(
        'return !!document.querySelector(\'input[type="password"]\')',
      );
      if (ok) break;
      await sleep(1000);
    }
    await exec(LOGIN_JS);
    for (let k = 0; k < 90; k++) {
      const tok = await exec(
        "return localStorage.getItem('kuboard-token') || ''",
      );
      if (tok) return tok;
      await sleep(1000);
    }
  }
  throw new Error('登录失败（三次尝试）');
}

const CAPTURE_JS = `
  const norm = (s) => (s || '').replace(/\s+/g, ' ').trim()
  const vis = (el) => {
    if (!el) return false
    const st = getComputedStyle(el)
    if (!st || st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0') return false
    const r = el.getBoundingClientRect()
    return r.width > 0 && r.height > 0
  }
  const main = document.querySelector('main.el-main, main#__vben_main_content, main') || document.body
  const uniq = (a) => { const s = []; const seen = new Set(); for (const x of a) { const t = norm(x); if (t && !seen.has(t)) { seen.add(t); s.push(t) } } return s }
  const inMain = (sel) => [...main.querySelectorAll(sel)].filter(vis)

  const th = uniq(inMain('th').map(e => e.innerText))
  const rows = main.querySelectorAll('.el-table__row, .vxe-body--row').length
  const totalText = uniq(inMain('.el-pagination__total').map(e => e.innerText)).join(' | ')
  const buttons = uniq(inMain('button').map(e => e.innerText))
  const tabs = uniq(inMain('.el-tabs__item, [role="tab"]').map(e => e.innerText))
  const labels = uniq(inMain('[class*="label"]').map(e => e.innerText)).filter(t => t.length <= 40).slice(0, 200)
  const placeholders = uniq(inMain('input').map(e => e.getAttribute('placeholder'))).slice(0, 60)
  const emptyText = uniq(inMain('.el-empty__description, .el-empty').map(e => e.innerText)).join(' | ')
  const texts = []
  const walk = (el, depth) => {
    if (depth > 40 || !el) return
    for (const c of el.children) {
      const tag = c.tagName.toLowerCase()
      if (['script', 'style', 'noscript', 'template', 'svg'].includes(tag)) continue
      if (!vis(c)) continue
      let own = ''
      for (const n of c.childNodes) if (n.nodeType === 3) own += n.textContent
      own = norm(own)
      if (own) texts.push(tag + '|' + own)
      walk(c, depth + 1)
    }
  }
  walk(main, 0)

  const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.x), y: Math.round(r.y) } }
  const thEl = main.querySelector('th')
  const rowEl = main.querySelector('.el-table__row, .vxe-body--row')
  const cs = rowEl ? getComputedStyle(rowEl.querySelector('td') || rowEl) : null
  const titleEl = main.querySelector('h1, h2, h3, .el-page-header__title')

  return JSON.stringify({
    url: location.pathname + location.search,
    title: document.title,
    is404: /页面不存在|Not Found/i.test((document.body.innerText || '').slice(0, 400)),
    th, rows, totalText, buttons, tabs, labels, placeholders, emptyText,
    texts: texts.slice(0, 500),
    metrics: {
      main: rect(main), th: rect(thEl), row: rect(rowEl),
      rowFont: cs ? cs.fontSize : '', rowColor: cs ? cs.color : '',
      title: rect(titleEl),
      sidebar: rect(document.querySelector('.el-menu, aside, [class*="sidebar"]')),
      bodyFont: getComputedStyle(document.body).fontSize,
      htmlBg: getComputedStyle(document.documentElement).backgroundColor,
    },
    bodyLen: (document.body.innerText || '').length,
  })
`;

async function captureRaw() {
  const raw = await exec(CAPTURE_JS);
  return JSON.parse(raw || '{}');
}

async function softNav(p) {
  await exec(
    'history.pushState({}, "", arguments[0]); window.dispatchEvent(new PopStateEvent("popstate"));',
    [p],
  );
  let last = '',
    stable = 0;
  const t0 = Date.now();
  while (Date.now() - t0 < MAXWAIT) {
    await sleep(SETTLE);
    const sig = await exec(
      'const m=document.querySelector("main.el-main, main#__vben_main_content, main"); return m ? (m.innerText||"").length + "|" + m.querySelectorAll(".el-table__row, .vxe-body--row").length : "0|0"',
    );
    if (sig === last) {
      if (sig.startsWith('0|') && Date.now() - t0 < EMPTYWAIT) continue;
      if (++stable >= 2) break;
    } else {
      stable = 0;
      last = sig;
    }
  }
}

const MENU_JS = `
  const r = await fetch('/api/login.kuboard.cn/v4/login-menu', { headers: { Authorization: 'Bearer ' + localStorage.getItem('kuboard-token') } })
  return await r.text()
`;

const CLUSTER_JS = `
  const r = await fetch('/api/cluster.kuboard.cn/v4/cluster?pageNum=1&pageSize=50', { headers: { Authorization: 'Bearer ' + localStorage.getItem('kuboard-token') } })
  return await r.text()
`;

async function main() {
  await newSession();
  await login();
  console.log('[login] ok ' + TAG);
  const menuRaw = await execAsync(MENU_JS);
  let menuObj = {};
  try {
    menuObj = JSON.parse(menuRaw);
  } catch {
    menuObj = {};
  }
  const clRaw = await execAsync(CLUSTER_JS);
  let uid = '';
  try {
    uid = (JSON.parse(clRaw)?.data?.list || [])[0]?.metadata?.uid || '';
  } catch (e) {}
  const nodes = [];
  const walkMenu = (l) => {
    for (const n of l || []) {
      nodes.push(n);
      walkMenu(n.children || n.subMenus || n.menus || []);
    }
  };
  walkMenu(menuObj?.data?.menus || menuObj?.menus);
  const targets = [];
  const seen = new Set();
  const cidRe = /\{clusterId\}|:clusterId|\{clusterName\}|:clusterName/g;
  for (const n of nodes) {
    let u = n.path || n.url || '';
    if (!u) continue;
    u = u.replace(cidRe, uid || '');
    if (!u.startsWith('/') || u.includes(':') || u.includes('undefined'))
      continue;
    if (seen.has(u)) continue;
    seen.add(u);
    targets.push({ url: u, name: n.name || n.title || '' });
  }
  const list = PATHS.length
    ? PATHS.map((p) => ({ url: p, name: '' }))
    : targets;
  const capped = LIMIT > 0 ? list.slice(0, LIMIT) : list;
  console.log(
    '[menu] nodes=' +
      nodes.length +
      ' targets=' +
      targets.length +
      ' run=' +
      capped.length,
  );

  const pages = [];
  for (let i = 0; i < capped.length; i++) {
    const t = capped[i];
    let rec = { idx: i + 1, path: t.url, name: t.name };
    try {
      await wd('POST', '/session/' + sessionId + '/url', { url: BASE + '/' });
      await sleep(900);
      await softNav(t.url);
      rec = { ...rec, ...(await captureRaw()) };
      if (SHOTS) {
        const shot = await wd('GET', '/session/' + sessionId + '/screenshot');
        const file = path.join(
          SHOTS,
          String(i + 1).padStart(3, '0') +
            '-' +
            (t.url.replace(/[^a-zA-Z0-9]+/g, '_') || 'root').slice(0, 90) +
            '.png',
        );
        fs.writeFileSync(file, Buffer.from(shot, 'base64'));
        rec.shot = path.basename(file);
      }
    } catch (e) {
      rec.error = String((e && e.message) || e).slice(0, 300);
    }
    pages.push(rec);
    console.log(
      '[' +
        (i + 1) +
        '/' +
        capped.length +
        '] ' +
        t.url +
        ' rows=' +
        (rec.rows === undefined ? '?' : rec.rows) +
        ' th=' +
        (rec.th ? rec.th.length : 0) +
        (rec.error ? ' ERR ' + rec.error : ''),
    );
  }
  fs.writeFileSync(
    OUT,
    JSON.stringify(
      {
        base: BASE,
        tag: TAG,
        at: new Date().toISOString(),
        uid,
        menuNodes: nodes.length,
        pages,
      },
      null,
      1,
    ),
  );
  console.log('[done] ' + OUT + ' pages=' + pages.length);
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error('FATAL', e);
    process.exit(1);
  });
