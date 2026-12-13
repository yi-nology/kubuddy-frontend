#!/usr/bin/env node
/**
 * 集群内定点探针（WebDriver）：登录 -> 导航到指定路由 -> 执行命名探针脚本 -> 打印 JSON。
 *
 * 用法（pod 内）：
 *   node /tmp/probe.cjs --base http://kb-orig... --path /k8s/api/services --probe actions
 */
const argv = process.argv.slice(2);
const arg = (n, d) => {
  const i = argv.indexOf('--' + n);
  return i >= 0 ? argv[i + 1] : d;
};
const BASE = arg('base', 'http://kuboard.kuboard.svc.cluster.local');
const PATH = arg('path', '/');
const PROBE = arg('probe', 'actions');
const JSFILE = arg('jsfile', '');
const WAIT_AFTER = parseInt(arg('wait', '2000'), 10);
const NAV = arg('nav', '1') === '1';
const DRIVER = 'http://127.0.0.1:9515';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let sid = null;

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

const LOGIN_JS = `
  const setVal = (el, v) => {
    const st = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
    st.call(el, v)
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
  }
  const u = document.querySelector('input[type="text"]:not([readonly])')
  const p = document.querySelector('input[type="password"]')
  if (!u || !p) return 'no-form'
  setVal(u, 'admin'); setVal(p, 'Kuboard123')
  const b = [...document.querySelectorAll('button')].find(x => /登录|Login|Sign in/i.test(x.innerText || ''))
  if (!b) return 'no-btn'
  b.click(); return 'clicked'
`;

const PROBES = {
  actions: `
    const main = document.querySelector('main.el-main, main#__vben_main_content, main') || document.body
    const rows = [...main.querySelectorAll('.el-table__row, .vxe-body--row')]
    if (!rows.length) return JSON.stringify({ rows: 0, html: null })
    const tds = [...rows[0].querySelectorAll('td')]
    const last = tds[tds.length - 1]
    return JSON.stringify({
      rows: rows.length,
      html: last ? last.innerHTML : null,
      text: last ? last.innerText : null,
      links: last ? [...last.querySelectorAll('a')].map(a => ({ t: a.innerText, href: a.getAttribute('href'), cls: a.className })) : [],
    })
  `,
  visit: `
    const hits = []
    for (const el of document.querySelectorAll('a,button,span,div')) {
      const t = (el.innerText || '').trim()
      if (t === '访问' || t === 'Access' || t === 'Visiting') {
        hits.push({ tag: el.tagName, cls: String(el.className).slice(0,80), href: el.getAttribute('href'), parent: el.parentElement ? String(el.parentElement.className).slice(0,60) : null, outer: el.outerHTML.slice(0, 300) })
      }
    }
    return JSON.stringify(hits.slice(0, 6))
  `,
  row: `
    const main = document.querySelector('main.el-main, main#__vben_main_content, main') || document.body
    const rows = [...main.querySelectorAll('.el-table__row, .vxe-body--row')]
    return JSON.stringify({ rows: rows.length, first: rows[0] ? rows[0].innerText : null })
  `,
};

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
    await exec(LOGIN_JS);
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

async function softNav(p) {
  await exec(
    'history.pushState({}, "", arguments[0]); window.dispatchEvent(new PopStateEvent("popstate"));',
    [p],
  );
  let last = '',
    stable = 0;
  const t0 = Date.now();
  while (Date.now() - t0 < 15000) {
    await sleep(400);
    const sig = await exec(
      'const m=document.querySelector("main.el-main, main#__vben_main_content, main"); return m ? (m.innerText||"").length + "|" + m.querySelectorAll(".el-table__row, .vxe-body--row").length : "0|0"',
    );
    if (sig === last) {
      if (++stable >= 2) break;
    } else {
      stable = 0;
      last = sig;
    }
  }
}

async function main() {
  await newSession();
  if (!(await login())) throw new Error('登录失败');
  await setZh();
  if (NAV) {
    await wd('POST', '/session/' + sid + '/url', { url: BASE + '/' });
    await sleep(1500);
    await softNav(PATH);
  }
  const cur = await exec('return location.pathname');
  console.log('[nav] want=' + PATH + ' got=' + cur);
  const raw = JSFILE
    ? require('node:fs').readFileSync(JSFILE, 'utf8')
    : PROBES[PROBE];
  if (!raw) throw new Error('未知探针 ' + PROBE);
  let steps = null;
  if (raw.trim().startsWith('[')) {
    try {
      steps = JSON.parse(raw);
    } catch (e) {
      steps = null;
    }
  }
  if (steps) {
    console.log('[probe] steps=' + steps.length);
    for (let i = 0; i < steps.length; i++) {
      const s = steps[i];
      if (s.wait) await sleep(s.wait);
      if (!s.js) continue;
      const o = await exec(s.js);
      console.log(
        '[step ' +
          (i + 1) +
          '] ' +
          (s.label || '') +
          ' => ' +
          (typeof o === 'string' ? o : JSON.stringify(o)),
      );
    }
    return;
  }
  if (WAIT_AFTER > 0) await sleep(WAIT_AFTER);
  const out = await exec(raw);
  console.log('[probe] ' + (JSFILE ? 'inline' : PROBE));
  console.log(out);
}

main()
  .then(async () => {
    try {
      if (sid) await wd('DELETE', '/session/' + sid);
    } catch (e) {}
    process.exit(0);
  })
  .catch(async (e) => {
    console.error('FATAL', e && e.message);
    try {
      if (sid) await wd('DELETE', '/session/' + sid);
    } catch (x) {}
    process.exit(1);
  });
