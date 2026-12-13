#!/usr/bin/env node
/**
 * 深度页面指纹采集 v2（WebDriver，集群内零依赖）。
 *
 * v2 关键变化：
 *  1. 页面清单来自**运行时 vue-router 路由表**（登录后动态注册）——原版 311 条、
 *     复刻 213 条，能覆盖 CR 资源页等隐藏路由；不再依赖静态 routes.gen.ts。
 *  2. 登录判据改为「离开 /login」；原版登录态是 cookie，不在 localStorage。
 *  3. 统一语言：写 kuboard-global.language='zh' 后 reload（原版默认 en）。
 *  4. 采集首行单元格文本（td），用于列级 1:1 对比，而非只看表头。
 *  5. 退出时删除会话，避免 chromium 残留拖死 Pod。
 *
 * 用法（pod 内）：
 *   node /tmp/kb_capture2.cjs --base http://x --out /tmp/o.json [--limit N] [--paths "/a,/b"]
 */
const fs = require('node:fs');
const argv = process.argv.slice(2);
const arg = (n, d) => {
  const i = argv.indexOf('--' + n);
  return i >= 0 ? argv[i + 1] : d;
};
const BASE = arg('base', 'http://kuboard.kuboard.svc.cluster.local');
const OUT = arg('out', '/tmp/kb_cap.json');
const LIMIT = parseInt(arg('limit', '0'), 10);
const PATHS = (arg('paths', '') || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const TAG = arg('tag', 'side');
const SHOTS = arg('shots', '');
const DRIVER = 'http://127.0.0.1:9515';
const CREDS_FILE = arg('creds', '');
// 凭据来源优先级：环境变量 KB_USER/KB_PASS > --creds 文件（KEY=VALUE 行）> 默认值。
// 默认值只在原版 DDL 种子口令仍生效时可用；口令轮换后必须传 --creds（文件留在集群内，不落命令行）。
function parseCreds(f) {
  const o = {};
  try {
    for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
      const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
      if (m) o[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
  } catch (e) {}
  return {
    user: o.KUBUDDY_ADMIN_USER || '',
    pass: o.KUBUDDY_ADMIN_PASSWORD || '',
  };
}
const _creds = CREDS_FILE ? parseCreds(CREDS_FILE) : { user: '', pass: '' };
const USER = process.env.KB_USER || _creds.user || 'admin';
const PASS = process.env.KB_PASS || _creds.pass || 'Kuboard123';
const SETTLE = 400;
const MAXWAIT = 12000;
const EMPTYWAIT = 2500;

if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let sid = null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function wd(m, p, b, tmo = 90000) {
  const res = await fetch(DRIVER + p, {
    method: m,
    headers: { 'Content-Type': 'application/json' },
    body: b === undefined ? undefined : JSON.stringify(b),
    signal: AbortSignal.timeout(tmo),
  });
  const t = await res.text();
  let j;
  try {
    j = JSON.parse(t);
  } catch {
    j = { raw: t.slice(0, 200) };
  }
  if (j.value && j.value.error)
    throw new Error(j.value.error + ': ' + (j.value.message || ''));
  return j.value;
}
const exec = (s, a = []) =>
  wd('POST', '/session/' + sid + '/execute/sync', { script: s, args: a });

const LOGIN_JS = () => `
  const setVal = (el, v) => {
    const st = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
    st.call(el, v)
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
  }
  const u = document.querySelector('input[type="text"]:not([readonly])')
  const p = document.querySelector('input[type="password"]')
  if (!u || !p) return 'no-form'
  setVal(u, ${JSON.stringify(USER)}); setVal(p, ${JSON.stringify(PASS)})
  const b = [...document.querySelectorAll('button')].find(x => /登录|Login|Sign in/i.test(x.innerText || ''))
  if (!b) return 'no-btn'
  b.click(); return 'clicked'
`;

const CAPTURE_JS = `
  const norm = (s) => {
    let t = String(s || '')
    const NL = String.fromCharCode(10), CR = String.fromCharCode(13), TB = String.fromCharCode(9)
    t = t.split(NL).join(' ').split(CR).join(' ').split(TB).join(' ')
    while (t.indexOf('  ') >= 0) t = t.split('  ').join(' ')
    return t.trim()
  }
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
  const th = uniq(inMain('th, .vxe-header--column').map(e => e.innerText))
  const rowEls = inMain('.el-table__row, .vxe-body--row')
  const rows = rowEls.length
  const firstRow = rowEls.length ? [...rowEls[0].querySelectorAll('td')].map(td => norm(td.innerText)) : []
  const totalText = uniq(inMain('.el-pagination__total, .vxe-pager--total').map(e => e.innerText)).join(' | ')
  const buttons = uniq(inMain('button').map(e => e.innerText))
  const tabs = uniq(inMain('.el-tabs__item, [role="tab"]').map(e => e.innerText))
  const labels = uniq(inMain('[class*="label"]').map(e => e.innerText)).filter(t => t.length <= 40).slice(0, 200)
  const placeholders = uniq(inMain('input').map(e => e.getAttribute('placeholder'))).slice(0, 60)
  const emptyText = uniq(inMain('.el-empty__description, .el-empty').map(e => e.innerText)).join(' | ')
  const cards = uniq(inMain('.el-card__header, h1, h2, h3, h4').map(e => e.innerText)).filter(t => t.length <= 60).slice(0, 40)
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
  const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) } }
  const thEl = main.querySelector('th')
  const rowEl = rowEls[0]
  const cs = rowEl ? getComputedStyle(rowEl.querySelector('td') || rowEl) : null
  return JSON.stringify({
    url: location.pathname + location.search,
    is404: /页面不存在|Not Found/i.test((document.body.innerText || '').slice(0, 400)),
    th, rows, firstRow, totalText, buttons, tabs, labels, placeholders, emptyText, cards,
    texts: texts.slice(0, 420),
    metrics: { main: rect(main), th: rect(thEl), row: rect(rowEl), rowFont: cs ? cs.fontSize : '', bodyFont: getComputedStyle(document.body).fontSize },
    bodyLen: (document.body.innerText || '').length,
  })
`;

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
  sid = v.sessionId;
  await wd('POST', '/session/' + sid + '/timeouts', {
    script: 60000,
    pageLoad: 60000,
    implicit: 0,
  });
}

async function login() {
  for (let a = 0; a < 3; a++) {
    await wd('POST', '/session/' + sid + '/url', { url: BASE + '/login' });
    for (let k = 0; k < 40; k++) {
      if (
        await exec(
          'return !!document.querySelector(\'input[type="password"]\')',
        )
      )
        break;
      await sleep(700);
    }
    await exec(LOGIN_JS());
    for (let k = 0; k < 40; k++) {
      const p = await exec('return location.pathname');
      if (p && p !== '/login') return true;
      await sleep(700);
    }
  }
  return false;
}

async function setZh() {
  const cur = await exec(
    'return (JSON.parse(localStorage.getItem("kuboard-global")||"{}").language)||""',
  );
  if (cur === 'zh') return false;
  await exec(
    'const g=JSON.parse(localStorage.getItem("kuboard-global")||"{}"); g.language="zh"; localStorage.setItem("kuboard-global", JSON.stringify(g)); return 1',
  );
  await wd('POST', '/session/' + sid + '/refresh', {});
  await sleep(6000);
  return true;
}

async function routes() {
  const raw = await exec(`
    const el = document.querySelector('#kuboard-portal-app') || document.querySelector('#app') || document.querySelector('#__vben_main_content_root')
    let app = el && el.__vue_app__
    if (!app) {
      const all = [...document.querySelectorAll('*')]
      for (const n of all) { if (n.__vue_app__) { app = n.__vue_app__; break } }
    }
    if (!app) return JSON.stringify({ err: 'no-app' })
    let rs = []
    try { rs = app.config.globalProperties.$router.getRoutes().map(r => ({ path: r.path, name: r.name || '', redirect: !!r.redirect })) } catch (e) { return JSON.stringify({ err: e.message }) }
    return JSON.stringify({ rs })
  `);
  let o = {};
  try {
    o = JSON.parse(raw);
  } catch {}
  return o;
}

async function closeSession() {
  try {
    if (sid) await wd('DELETE', '/session/' + sid, undefined, 20000);
  } catch (e) {}
  sid = null;
}

/** 浏览器会话轮换：chromium 跑多了会吃满内存（实测 152 页 OOM）⇒ 每 N 页换一次会话。 */
async function rotate() {
  await closeSession();
  await sleep(1200);
  await newSession();
  const ok = await login();
  if (!ok) throw new Error('轮换后登录失败');
  await setZh();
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

async function main() {
  await newSession();
  const ok = await login();
  if (!ok) throw new Error('登录失败');
  const switched = await setZh();
  console.log('[login] ok ' + TAG + ' zhSwitch=' + switched);
  const r = await routes();
  let list = Array.isArray(r.rs) ? r.rs.map((x) => x.path) : [];
  list = list.filter(
    (p) =>
      p &&
      p.startsWith('/') &&
      !p.includes(':') &&
      !/^\/(login|404|redirect)/.test(p),
  );
  list = [...new Set(list)];
  if (PATHS.length) list = PATHS;
  const capped = LIMIT > 0 ? list.slice(0, LIMIT) : list;
  console.log(
    '[routes] total=' + capped.length + (r.err ? ' ERR ' + r.err : ''),
  );
  const pages = [];
  for (let i = 0; i < capped.length; i++) {
    if (i > 0 && i % 35 === 0) {
      console.log('[rotate] at ' + i);
      await rotate();
    }
    const p = capped[i];
    let rec = { idx: i + 1, path: p };
    try {
      await wd('POST', '/session/' + sid + '/url', { url: BASE + '/' });
      for (let k = 0; k < 20; k++) {
        const ok = await exec(
          'return !!document.querySelector("main") && location.pathname !== "/login"',
        );
        if (ok) break;
        await sleep(300);
      }
      await softNav(p);
      // 校验真的落在目标路由（软导航偶发弹回首页 ⇒ 会把首页事件表当成该页）
      for (let t = 0; t < 3; t++) {
        const cur = await exec('return location.pathname');
        if (cur === p.split('?')[0]) break;
        await exec(
          'history.pushState({}, "", arguments[0]); window.dispatchEvent(new PopStateEvent("popstate"));',
          [p],
        );
        await sleep(900);
      }
      rec = Object.assign(rec, JSON.parse((await exec(CAPTURE_JS)) || '{}'));
      if (SHOTS) {
        const shot = await wd('GET', '/session/' + sid + '/screenshot');
        const f =
          TAG +
          '-' +
          String(i + 1).padStart(3, '0') +
          '-' +
          (p.replace(/[^a-zA-Z0-9]+/g, '_') || 'root').slice(0, 80) +
          '.png';
        fs.writeFileSync(SHOTS + '/' + f, Buffer.from(shot, 'base64'));
        rec.shot = f;
      }
    } catch (e) {
      rec.error = String((e && e.message) || e).slice(0, 240);
    }
    pages.push(rec);
    if ((i + 1) % 10 === 0)
      fs.writeFileSync(
        OUT,
        JSON.stringify(
          {
            base: BASE,
            tag: TAG,
            at: new Date().toISOString(),
            routesErr: r.err || '',
            partial: true,
            pages,
          },
          null,
          1,
        ),
      );
    console.log(
      '[' +
        (i + 1) +
        '/' +
        capped.length +
        '] ' +
        p +
        ' rows=' +
        (rec.rows === undefined ? '?' : rec.rows) +
        ' th=' +
        (rec.th ? rec.th.length : 0) +
        (rec.is404 ? ' 404' : '') +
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
        routesErr: r.err || '',
        pages,
      },
      null,
      1,
    ),
  );
  console.log('[done] ' + OUT + ' pages=' + pages.length);
}

main()
  .then(async () => {
    try {
      if (sid) await wd('DELETE', '/session/' + sid);
    } catch (e) {}
    process.exit(0);
  })
  .catch(async (e) => {
    console.error('FATAL', e);
    try {
      if (sid) await wd('DELETE', '/session/' + sid);
    } catch (x) {}
    process.exit(1);
  });
