#!/usr/bin/env node
/**
 * Kuboard —— 原版 ↔ 复刻「页面语义指纹」对拍探针（v2）。
 *
 * v1 的教训（假红自纠）：v1 只抽 th / button / .el-form-item__label，
 *   而复刻的详情页用 el-descriptions（.el-descriptions-item__label）
 *   ⇒ 复刻侧标签大量漏抽 ⇒ 「原版有、复刻没有」全是假的。
 *   ⇒ v2 改为**类名通配**（[class*="label"] 等）+ 行文本兜底。
 *
 * 指纹来源（两侧同一套规则，结构无关）：
 *   结构位：th / button / [class*="label"] / 标题 / placeholder
 *   文本位：页面可见行里「标签样」的短中文行
 * 过滤：纯数字、含 2 位以上数字串、含 http、过长过短 ⇒ 去掉（去掉活数据）
 *
 * 判据：
 *   missing = 原版有、复刻没有的语义标签  ⇒ 复刻缺功能 / 换了语义
 *   extra   = 复刻有、原版没有的语义标签  ⇒ 复刻自造语义
 *
 * 作门禁用（棘轮）：
 *   --baseline <file>        与基线比：**覆盖率不得回退**；基线外的新页面
 *                             若覆盖率 < 0.5 判红（防止新增缺口无人发现）。
 *   --update-baseline <file> 刷新基线（**必须**同时在台账里记档为什么刷新）。
 *   退出码：1 = 有回退/新增缺口；0 = 通过。
 */
import { readFileSync, writeFileSync } from 'node:fs';

import { chromium } from 'playwright';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : def;
}

const ORIG = arg('orig', 'http://127.0.0.1:19080');
const REPL = arg('repl', 'http://127.0.0.1:19090');
const OUT = arg('out', '');
const LIMIT = Number(arg('limit', '0'));
/** --quiet：只打摘要与门禁结论，不打整份 JSON（进门禁日志时用）。 */
const QUIET = process.argv.includes('--quiet');
/**
 * --wait <ms>：页面落定等待（默认 1900ms，与历史测量同口径）。
 *
 * ⚠️ 机器负载高时，1900ms 可能不够 SPA 跑完「登录后取数 + 渲染」，
 *    导致复刻侧抓到空页 ⇒ 覆盖率假低（2026-11-30 12:29 实测：auth 三详情页
 *    全部缺「页面上本该有的标签」，实际是页面还没渲染完）。
 *    ⇒ 诊断用途可调大（--wait 6000）；**门禁仍用默认值**，不据此改基线。
 */
const WAIT_MS = Number(arg('wait', '1900'));
const PATHS_ARG = arg('paths', '');

const SEL_LABELISH = [
  'th',
  'button',
  '[class*="label"]',
  '[class*="Label"]',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'input[placeholder]',
  'textarea[placeholder]',
  '[role="columnheader"]',
].join(',');

async function makePage(ctx) {
  const page = await ctx.newPage();
  await page.setViewportSize({ width: 1440, height: 900 });
  let bearer = '';
  page.__errs = [];
  page.on('request', (r) => {
    if (bearer) return;
    const h = r.headers()['authorization'] || r.headers()['Authorization'];
    if (h && h.startsWith('Bearer ')) bearer = h.slice(7).trim();
  });
  page.on('console', (m) => {
    if (m.type() === 'error') page.__errs.push(m.text().slice(0, 160));
  });
  page.__bearer = () => bearer;
  return page;
}

async function login(page, base) {
  await page
    .goto(base + '/login', { waitUntil: 'domcontentloaded' })
    .catch(() => {});
  await page
    .evaluate(() => {
      try {
        localStorage.clear();
      } catch {}
    })
    .catch(() => {});
  await page.goto(base + '/login', { waitUntil: 'domcontentloaded' });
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
}

/** 标签是否「像语义标签」（去掉活数据/噪音）。 */
/** 行文本版：只要「像标签的中文行」（≥2 个汉字），纯英文/数据行不算。 */
function lineLabelLike(v) {
  const s = (v || '').replace(/\s+/g, ' ').trim();
  if (s.length < 2 || s.length > 28) return false;
  if (/\d{2,}/.test(s)) return false;
  if (s.includes('http') || s.includes('://')) return false;
  const cjk = (s.match(/[\u4e00-\u9fa5]/g) || []).length;
  return cjk >= 2;
}

function labelLike(v) {
  const s = (v || '').replace(/\s+/g, ' ').trim();
  if (s.length < 2 || s.length > 28) return false;
  if (/\d{2,}/.test(s)) return false;
  if (s.includes('http') || s.includes('://')) return false;
  if (/^[\d\s.,:;%/*+\-()]+$/.test(s)) return false;
  const cjk = (s.match(/[\u4e00-\u9fa5]/g) || []).length;
  const latin = (s.match(/[A-Za-z]/g) || []).length;
  // 中文标签：≥2 个汉字且汉字占多数；英文标签：纯词（无汉字）
  if (cjk >= 2) return cjk * 2 >= latin;
  if (cjk === 1 && latin >= 2) return true;
  if (cjk === 0 && latin >= 3) return /^[A-Za-z][A-Za-z /-]*$/.test(s);
  return false;
}

async function fingerprint(page, base, path) {
  await page.goto(base + path, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(WAIT_MS);
  const raw = await page.evaluate((sel) => {
    const out = {
      structured: [],
      lines: [],
      title: document.title,
      textLen: (document.body.innerText || '').length,
    };
    const push = (arr, s) => {
      const t = (s || '').replace(/\s+/g, ' ').trim();
      if (t) arr.push(t);
    };
    // ⚠️ 只取「自身文本」：命中元素若是容器，innerText 会把子标签拼成一长串
    //   （如「编号 : 集群名称 : 查询 重置 展开」）⇒ 比对时噪声极大。
    //   做法：克隆节点 → 删掉克隆里同样命中选择器的后代 → 取剩余文本。
    document.querySelectorAll(sel).forEach((e) => {
      const clone = e.cloneNode(true);
      clone.querySelectorAll(sel).forEach((c) => c.remove());
      const t = (
        clone.innerText ||
        clone.textContent ||
        e.getAttribute('placeholder') ||
        ''
      ).trim();
      push(out.structured, t);
    });
    out.lines = (document.body.innerText || '')
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    return out;
  }, SEL_LABELISH);
  const norm = (s) => s.replace(/[:：]\s*$/, '').trim();
  const structured = Array.from(
    new Set(raw.structured.map(norm).filter(labelLike)),
  ).sort();
  const lineLabels = Array.from(
    new Set(raw.lines.map(norm).filter(lineLabelLike)),
  ).sort();
  return {
    structured,
    lineLabels,
    title: raw.title,
    textLen: raw.textLen,
    sample: raw.lines.slice(0, 40).join(' | ').slice(0, 400),
    errors: (page.__errs || []).slice(0, 2),
  };
}

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
});
const pO = await makePage(await browser.newContext());
const pR = await makePage(await browser.newContext());

await Promise.all([login(pO, ORIG), login(pR, REPL)]);
const tokO = pO.__bearer();
const tokR = pR.__bearer();
console.error('token 长度：原版 ' + tokO.length + ' / 复刻 ' + tokR.length);

async function fetchMenu(page, base, token) {
  const set = new Set();
  try {
    const res = await page.request.get(
      base + '/api/login.kuboard.cn/v4/login-menu',
      {
        headers: { Authorization: 'Bearer ' + token },
      },
    );
    const j = await res.json();
    const walk = (n) => {
      if (Array.isArray(n)) return n.forEach(walk);
      if (n && typeof n === 'object') {
        for (const [k, v] of Object.entries(n)) {
          if (
            (k === 'path' || k === 'url' || k === 'route') &&
            typeof v === 'string' &&
            v.startsWith('/')
          )
            set.add(v);
          walk(v);
        }
      }
    };
    walk(j);
  } catch (e) {
    console.error('menu fetch failed: ' + String(e).slice(0, 120));
  }
  return set;
}

const menuO = await fetchMenu(pO, ORIG, tokO);
const menuR = await fetchMenu(pR, REPL, tokR);
console.error(
  '菜单：原版 ' +
    menuO.size +
    ' / 复刻 ' +
    menuR.size +
    ' / 仅原版 ' +
    [...menuO].filter((x) => !menuR.has(x)).length +
    ' / 仅复刻 ' +
    [...menuR].filter((x) => !menuO.has(x)).length,
);

async function resolveSubs(page, base, token) {
  const subs = {
    ':clusterId': 'unknown-cluster',
    ':clusterIdOrName': 'unknown-cluster',
    ':name': 'nginx',
    ':namespace': 'default',
    ':uid': 'unknown-uid',
    ':version': 'v1',
  };
  const H = { headers: { Authorization: 'Bearer ' + token } };
  try {
    const r = await page.request.get(
      base + '/api/cluster.kuboard.cn/v4/cluster?pageNum=1&pageSize=50',
      H,
    );
    const j = await r.json();
    const c = ((j && j.data && j.data.list) || [])[0];
    if (c && c.metadata && c.metadata.uid) {
      subs[':clusterId'] = c.metadata.uid;
      subs[':clusterIdOrName'] = c.metadata.uid;
    }
  } catch {}
  try {
    const r = await page.request.get(
      base + '/api/login.kuboard.cn/v4/login-get-profile',
      H,
    );
    const j = await r.json();
    if (j && j.data && j.data.metadata && j.data.metadata.uid)
      subs[':uid'] = j.data.metadata.uid;
  } catch {}
  try {
    const r = await page.request.get(
      base + '/k8s-api/' + subs[':clusterId'] + '/api/v1/namespaces',
      H,
    );
    const j = await r.json();
    const ns = ((j && j.items) || []).find(
      (x) => x && x.metadata && x.metadata.name,
    );
    if (ns) subs[':namespace'] = ns.metadata.name;
  } catch {}
  return subs;
}

const subsO = await resolveSubs(pO, ORIG, tokO);
const subsR = await resolveSubs(pR, REPL, tokR);
const resolve = (path, subs) => {
  let out = path;
  for (const [k, v] of Object.entries(subs)) out = out.split(k).join(v);
  return out;
};

function selectPaths(menu) {
  const list = [...menu].sort();
  const business = list.filter((p) => !p.startsWith('/k8s/'));
  const k8s = list.filter((p) => p.startsWith('/k8s/'));
  const byKind = new Map();
  for (const p of k8s) {
    const kind = p.includes(':name')
      ? 'detail'
      : p.includes('/edit')
        ? 'edit'
        : p.startsWith('/k8s/cr/')
          ? 'cr'
          : 'res';
    const resKey = p
      .split('/')
      .filter(Boolean)
      .slice(-1)[0]
      .replace(':name', '')
      .replace(':version', 'v1');
    const key = kind + '|' + resKey;
    if (!byKind.has(key)) byKind.set(key, p);
  }
  const perKind = { res: [], detail: [], edit: [], cr: [] };
  for (const [key, p] of byKind) perKind[key.split('|')[0]].push(p);
  const cap = (arr, n) => arr.sort().slice(0, n);
  return {
    business,
    res: cap(perKind.res, 22),
    detail: cap(perKind.detail, 8),
    edit: cap(perKind.edit, 4),
    cr: cap(perKind.cr, 4),
  };
}

let paths;
if (PATHS_ARG) {
  paths = PATHS_ARG.split(',')
    .map((s) => s.trim())
    .filter(Boolean);
} else {
  const sel = selectPaths(menuO.size >= menuR.size ? menuO : menuR);
  paths = [...sel.business, ...sel.res, ...sel.detail, ...sel.edit, ...sel.cr];
}
if (LIMIT > 0) paths = paths.slice(0, LIMIT);
console.error('待对拍路径 ' + paths.length + ' 条');

const raw = [];
for (const p of paths) {
  const [o, r] = await Promise.all([
    fingerprint(pO, ORIG, resolve(p, subsO)),
    fingerprint(pR, REPL, resolve(p, subsR)),
  ]);
  raw.push({ path: p, o, r });
  console.error(
    '  ' + p + '  o=' + o.structured.length + ' r=' + r.structured.length,
  );
}

// 壳层词剔除：在**两侧**都高频出现的标签 = 菜单/页头/弹窗等公共壳 ⇒ 不算页面语义
const freq = new Map();
for (const it of raw) {
  for (const t of new Set([
    ...it.o.structured,
    ...it.o.lineLabels,
    ...it.r.structured,
    ...it.r.lineLabels,
  ])) {
    freq.set(t, (freq.get(t) || 0) + 1);
  }
}
const shellCut = Math.max(2, Math.floor(raw.length * 0.35));
const shell = new Set(
  [...freq.entries()].filter(([, c]) => c >= shellCut).map(([t]) => t),
);
console.error('壳层高频词 ' + shell.size + ' 个（阈值 ' + shellCut + ' 次）');

/**
 * 标签归一：去掉首尾标点/空白（原版表格里常有「， 名称空间」这种带逗号的串）。
 */
function normLabel(s) {
  return String(s ?? '')
    .replace(/^[\s，,。.：:；;、/|\-]+/, '')
    .replace(/[\s，,。.：:；;、/|\-]+$/, '')
    .trim();
}

const pages = raw.map((it) => {
  // ⚠️ 标签集 = 结构位 ∪ 可见中文行。
  //   只用结构位会**偏置**：Element UI 2 与 Element Plus 的标记不同
  //   （原版把「上传文件 / 准备导入：」放在普通文本节点里，复刻放在 .el-* 里），
  //   两侧各抓到一半 ⇒ 比出来的差异一半是标记差异、不是语义差异。
  const oS = [...new Set([...it.o.structured, ...it.o.lineLabels])].filter(
    (t) => !shell.has(t),
  );
  const rS = [...new Set([...it.r.structured, ...it.r.lineLabels])].filter(
    (t) => !shell.has(t),
  );
  const os = new Set(oS.map(normLabel).filter(Boolean));
  const rs = new Set(rS.map(normLabel).filter(Boolean));
  // 拼接串兜底：原版常把几个相邻标签渲染成一串（如 apply+create+delete），
  // 而复刻是分开的 ⇒ 用「拼起来包含」判定等价，避免假红。
  const rJoined = [...rs].sort().join('');
  const oJoined = [...os].sort().join('');
  /**
   * 覆盖判定：完全一致 ① ／ 原版把几个标签拼成了一串（如 apply+create+delete）
   * 而复刻是分开的 ⇒ ② 可被复刻的标签**分段拼出** ③ 拼接串包含。
   */
  const segmentable = (label, other) => {
    if (label.length < 4) return false;
    const pieces = [...other].filter((x) => x.length >= 2);
    const n = label.length;
    const best = new Array(n + 1).fill(-1);
    best[0] = 0;
    for (let i = 0; i < n; i++) {
      if (best[i] < 0) continue;
      for (const piece of pieces) {
        if (!label.startsWith(piece, i)) continue;
        const count = best[i] + 1;
        if (count > best[i + piece.length]) best[i + piece.length] = count;
      }
    }
    return best[n] >= 2;
  };
  const covered = (label, other, joined) =>
    other.has(label) ||
    segmentable(label, other) ||
    (label.length >= 4 && joined.includes(label));
  const missing = [...os].filter((t) => !covered(t, rs, rJoined));
  const extra = [...rs].filter((t) => !covered(t, os, oJoined));
  const shared = [...os].filter((t) => covered(t, rs, rJoined));
  return {
    path: it.path,
    origTitle: it.o.title,
    replTitle: it.r.title,
    origLabels: [...os].sort(),
    replLabels: [...rs].sort(),
    missing,
    extra,
    coverage: os.size === 0 ? 1 : Number((shared.length / os.size).toFixed(3)),
    origTextLen: it.o.textLen,
    replTextLen: it.r.textLen,
    origSample: it.o.sample,
    replSample: it.r.sample,
    origErrors: it.o.errors,
    replErrors: it.r.errors,
  };
});

const summary = {
  orig: ORIG,
  repl: REPL,
  menu: {
    orig: menuO.size,
    repl: menuR.size,
    onlyOrig: [...menuO].filter((x) => !menuR.has(x)),
    onlyRepl: [...menuR].filter((x) => !menuO.has(x)),
  },
  shellWords: shell.size,
  pages: pages.length,
  pagesWithMissing: pages.filter((p) => p.missing.length > 0).length,
  lowCoverage: pages
    .filter((p) => p.coverage < 0.75)
    .map((p) => ({
      path: p.path,
      coverage: p.coverage,
      missing: p.missing,
      extra: p.extra,
    }))
    .sort((a, b) => a.coverage - b.coverage),
  titleDiff: pages
    .filter((p) => p.origTitle !== p.replTitle)
    .map((p) => ({ path: p.path, orig: p.origTitle, repl: p.replTitle })),
  pages,
};
if (!QUIET) console.log(JSON.stringify(summary, null, 2));
if (OUT) {
  writeFileSync(OUT, JSON.stringify(summary, null, 2));
  console.error('已写出 ' + OUT);
}

// ---------- 棘轮基线 ----------
const BASELINE = arg('baseline', '');
const UPDATE = arg('update-baseline', '');
const baselineObj = { generatedAt: new Date().toISOString(), pages: {} };
for (const p of pages) {
  baselineObj.pages[p.path] = {
    coverage: p.coverage,
    missing: p.missing,
    origLabelCount: p.origLabels.length,
  };
}
if (UPDATE) {
  writeFileSync(UPDATE, JSON.stringify(baselineObj, null, 2));
  console.error('基线已更新 → ' + UPDATE);
}

let gateFailed = false;
const problems = [];
if (BASELINE) {
  let base = null;
  try {
    base = JSON.parse(readFileSync(BASELINE, 'utf8'));
  } catch (error) {
    console.error('基线读取失败：' + String(error));
    gateFailed = true;
  }
  if (base) {
    const cur = new Map(pages.map((p) => [p.path, p]));
    const basePages = base.pages ?? {};
    for (const [path, b] of Object.entries(basePages)) {
      const c = cur.get(path);
      if (!c) {
        problems.push(path + '：本轮未采到（页面消失或探针失联）');
        continue;
      }
      if (c.coverage < b.coverage - 0.0001) {
        problems.push(
          path +
            '：语义覆盖率回退 ' +
            b.coverage +
            ' → ' +
            c.coverage +
            '；缺失标签：' +
            c.missing.slice(0, 6).join('、'),
        );
      }
    }
    for (const p of pages) {
      if (!basePages[p.path] && p.coverage < 0.5) {
        problems.push(
          p.path +
            '：基线外的新页面且覆盖率仅 ' +
            p.coverage +
            '；缺失标签：' +
            p.missing.slice(0, 6).join('、'),
        );
      }
    }
    gateFailed = problems.length > 0;
  }
}

await browser.close();

if (gateFailed) {
  console.error('\nSEMANTICS_GATE_FAIL（' + problems.length + ' 条）：');
  for (const p of problems) console.error('  - ' + p);
  process.exit(1);
}
if (BASELINE) {
  const low = pages.filter((p) => p.coverage < 0.5).map((p) => p.path);
  console.log(
    'SEMANTICS_GATE_OK（' +
      pages.length +
      ' 页：语义覆盖率无回退；已知低覆盖页 ' +
      low.length +
      ' 条，见台账）',
  );
}
