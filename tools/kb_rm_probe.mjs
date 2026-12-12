#!/usr/bin/env node
/**
 * KuBuddy —— 资源全景图「页面语义指纹」实拍探针（原版 / 复刻同口径）。
 *
 * 口径要点：
 *   1. 结构无关：两侧都是 Element Plus，但类名不同 ⇒ 只取**通用语义**
 *      （控件文本 / 标签 / 提示 / 勾选态 / 弹层内容 / 画布节点数），
 *      类名仅在**前缀匹配**意义上使用（source/relation/group/node/edge/tree）。
 *   2. 弹层必须**打开后**再采：数据源选择器、关系类别选择器默认收起，
 *      它们的结构差异正是对拍的重点。
 *   3. 深链参数：--path 直接带 sources/relCats；clusterId 用 --cluster 指定，
 *      缺省则从集群列表页自动取第一个可访问集群的 id（两侧集群 uid 可能不同）。
 *
 * 用法:
 *   KB_PASS=xxx node tools/kb_rm_probe.mjs --base http://10.60.226.43:30893 \
 *     --side mine --out /tmp/rm_mine.json
 */
import { writeFileSync } from 'node:fs';

import { chromium } from 'playwright';

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : def;
}

const BASE = (arg('base', 'http://127.0.0.43:30893') || '').replace(/\/$/, '');
const SIDE = arg('side', 'mine');
const OUT = arg('out', '');
const USER = arg('user', 'admin');
const PASS = process.env.KB_PASS || '';
const SOURCES = arg(
  'sources',
  'pods,deployments,statefulsets,daemonsets,replicasets,persistentvolumeclaims,services,ingresses,configmaps,secrets',
);
const RELCATS = arg(
  'relcats',
  'owner,selector,reference,rbac,gateway,storage,config',
);
/** --namespaces：指定命名空间子集（两侧同子集 ⇒ 规模可比、节点落在视口内）。 */
const NAMESPACES = arg('namespaces', '');
const CLUSTER = arg('cluster', '');
const SETTLE = Number(arg('settle', '9000'));
const SHOT = arg('shot', '');

/** --exe：指定浏览器可执行文件（本机 playwright 与缓存浏览器版本不一致时用）。 */
const EXE = arg('exe', '');
const browser = await chromium.launch({
  headless: true,
  ...(EXE ? { executablePath: EXE } : {}),
});
const ctx = await browser.newContext({
  viewport: { width: 1600, height: 1000 },
  locale: 'zh-CN',
  extraHTTPHeaders: { 'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8' },
});
const page = await ctx.newPage();

const consoleErrors = [];
page.on('console', (m) => {
  if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 160));
});
const apiCalls = [];
let clusterListJson = null;
page.on('request', (r) => {
  const u = r.url();
  if (u.includes('/api/')) apiCalls.push(u.replace(BASE, '').split('?')[0]);
});
page.on('response', async (resp) => {
  const u = resp.url();
  if (!/\/api\/cluster\.kuboard\.cn\/v4\/cluster(\?|$)/.test(u)) return;
  try {
    clusterListJson = await resp.json();
  } catch {
    clusterListJson = null;
  }
});

const norm = (s) => (s || '').replace(/\s+/g, ' ').trim();

async function login() {
  // 慢链路容错：goto 加宽到 90s、等密码框真正可见再填、整轮登录最多重试 3 次
  // （2026-12-11 实测：瞬时抖动会让 30s goto / 20s fill 超时，重试即过）。
  for (let round = 1; round <= 3; round++) {
    await page
      .goto(BASE + '/login', { waitUntil: 'domcontentloaded', timeout: 90000 })
      .catch(() => {});
    // 上一轮其实已登录 ⇒ /login 会重定向到首页，永远等不到密码框 ⇒ 直接算成功。
    if (!/\/login/.test(page.url())) return page.url();
    await page
      .locator('input[type="password"]')
      .first()
      .waitFor({ state: 'visible', timeout: 400000 });
    await page.waitForTimeout(2000);
    const user = page.locator('input[type="text"], input:not([type])').first();
    const pass = page.locator('input[type="password"]').first();
    await user.fill(USER, { timeout: 60000 });
    await pass.fill(PASS, { timeout: 60000 });
    const btn = page
      .locator(
        'button[type="submit"], button:has-text("登录"), button:has-text("Login")',
      )
      .first();
    await btn.click({ timeout: 60000 });
    // 慢链路上登录 API + 跳转可能要 1 分钟+：等 URL **真正离开 /login**
    // （固定等 3s 会把「其实已登录」误判成失败 ⇒ 下一轮重开 /login 被重定向到首页）。
    await page
      .waitForURL((u) => !/\/login/.test(String(u)), { timeout: 180000 })
      .catch(() => {});
    if (!/\/login/.test(page.url())) return page.url();
    const msg = await page
      .locator('.el-message, [class*="error"]')
      .first()
      .innerText()
      .catch(() => '');
    console.error(
      '[login] 第 ' + round + ' 轮仍在 /login：' + norm(msg).slice(0, 80),
    );
    await page.waitForTimeout(3000);
  }
  throw new Error('登录失败（3 轮）');
}

/** 页面语义快照（结构无关）。 */
async function snapshot() {
  return await page.evaluate(() => {
    const T = (el) =>
      (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
    const vis = (el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const q = (sel) => [...document.querySelectorAll(sel)].filter(vis);
    const uniq = (a) => [...new Set((a || []).filter(Boolean))];
    const clsHas = (kw) =>
      q('[class]').filter((e) =>
        String(e.className || '')
          .toLowerCase()
          .includes(kw),
      );
    const checked = (e) =>
      !!e.querySelector(
        '.el-checkbox__original:checked, input[type="checkbox"]:checked',
      ) || e.classList.contains('is-checked');
    return {
      url: location.pathname + location.search,
      title: document.title,
      textLen: (document.body.innerText || '').length,
      tags: uniq(q('.el-tag, [class*="badge"], [class*="count"]').map(T)),
      buttons: uniq(q('button').map(T)),
      buttonTitles: uniq(
        q('button[title]').map((e) => e.getAttribute('title')),
      ),
      placeholders: uniq(
        q('input[placeholder]').map((e) => e.getAttribute('placeholder')),
      ),
      selectValues: uniq(
        q(
          '.el-select__selected-item, .el-select__placeholder, .el-select__wrapper',
        ).map(T),
      ),
      checks: q('.el-checkbox').map((e) => ({
        label: T(e.querySelector('.el-checkbox__label') || e),
        checked: checked(e),
      })),
      alerts: uniq(q('.el-alert__title, .el-alert').map(T)),
      tabs: uniq(q('.el-tabs__item, [role="tab"]').map(T)),
      treeItems: uniq(
        q('[class*="tree"] [class*="label"], [class*="tree"] li').map(T),
      ),
      counts: {
        svgNodes: q(
          'svg g[class*="node"], svg g[class*="object"], svg g[class*="k8s"]',
        ).length,
        svgEdges: q('svg g[class*="edge"], svg path[class*="edge"], svg line')
          .length,
        svgGroups: q('svg g[class*="group"], svg [class*="group-box"]').length,
        htmlNodes: q(
          'div[class*="node"], [class*="vue-flow__node"], [class*="k8s-object"]',
        ).length,
        htmlEdges: q('[class*="vue-flow__edge"], [class*="edge"]').length,
        htmlGroups: q('[class*="vue-flow__group"], [class*="group-node"]')
          .length,
        flowNodes: q('div.vue-flow__node').length,
        flowGroups: q('div.vue-flow__node-group').length,
        svgTexts: uniq(q('svg text').map(T)).length,
        svgTextSample: uniq(q('svg text').map(T)).slice(0, 60),
        classNode: clsHas('node').length,
        classEdge: clsHas('edge').length,
        classGroup: clsHas('group').length,
      },
      visibleText: (document.body.innerText || '').slice(0, 20_000),
    };
  });
}

/** 打开一个弹层并采其内容（文本 + 勾选态）。 */
async function capturePopover(anchorText, label) {
  try {
    const trigger = page
      .locator('button, [class*="trigger"], [class*="picker"], .el-tag')
      .filter({ hasText: anchorText })
      .first();
    if (!(await trigger.isVisible({ timeout: 4000 }))) {
      return { label, opened: false, reason: 'no trigger' };
    }
    await trigger.click({ timeout: 6000 });
    await page.waitForTimeout(1200);
    const data = await page.evaluate(() => {
      const T = (el) =>
        (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
      const vis = (el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };
      const pops = [
        ...document.querySelectorAll(
          '.el-popover, [role="dialog"], [class*="popover"], [class*="popper"]',
        ),
      ].filter(vis);
      if (!pops.length) return null;
      // 命中关键词的面板优先（否则取最后一个）
      const kw = document.body.getAttribute('data-kb-probe-kw') || '';
      const hit = pops.find((p) => kw && (p.innerText || '').includes(kw));
      const pop = hit || pops[pops.length - 1];
      const q = (sel) => [...pop.querySelectorAll(sel)].filter(vis);
      const uniq = (a) => [...new Set((a || []).filter(Boolean))];
      const checked = (e) =>
        !!e.querySelector(
          '.el-checkbox__original:checked, input[type="checkbox"]:checked',
        ) || e.classList.contains('is-checked');
      return {
        text: (pop.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 2600),
        groups: uniq(q('[class*="group"]').map(T)).slice(0, 40),
        checks: q('.el-checkbox').map((e) => ({
          label: T(e.querySelector('.el-checkbox__label') || e),
          checked: checked(e),
        })),
        buttons: uniq(q('button').map(T)),
        tags: uniq(q('[class*="tag"], [class*="badge"]').map(T)),
        items: uniq(
          q('[class*="item"], [class*="source"], [class*="option"]').map(T),
        ).slice(0, 120),
      };
    });
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(500);
    return { label, opened: true, ...(data || { text: null }) };
  } catch (e) {
    return { label, opened: false, reason: String(e).slice(0, 120) };
  }
}

/** 打开某个 el-select，采集其下拉项（工具栏下拉：命名空间 / 状态 / 分组方式）。 */
async function captureSelect(anchorText, label) {
  try {
    const byPlaceholder = page
      .locator('.el-select:has(input[placeholder="' + anchorText + '"])')
      .first();
    const byText = page
      .locator('.el-select')
      .filter({ hasText: anchorText })
      .first();
    const sel = (await byPlaceholder.count()) > 0 ? byPlaceholder : byText;
    if (!(await sel.isVisible({ timeout: 4000 }))) {
      return { label, opened: false, reason: 'no select' };
    }
    await sel.click({ timeout: 6000 });
    await page.waitForTimeout(1200);
    const items = await page.evaluate(() => {
      const vis = (el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };
      const dd = [
        ...document.querySelectorAll(
          '.el-select-dropdown, .el-select__popper, [class*="dropdown"]',
        ),
      ]
        .filter(vis)
        .pop();
      const loose = [
        ...document.querySelectorAll(
          '[class*="select-dropdown__item"], [role="option"]',
        ),
      ]
        .filter(vis)
        .map((e) =>
          (e.innerText || e.textContent || '').replace(/\s+/g, ' ').trim(),
        )
        .filter(Boolean);
      if (loose.length) return loose;
      if (!dd) return [];
      const out = [
        ...dd.querySelectorAll('[class*="item"], li, [role="option"]'),
      ]
        .filter(vis)
        .map((e) =>
          (e.innerText || e.textContent || '').replace(/\s+/g, ' ').trim(),
        )
        .filter(Boolean);
      if (!out.length) {
        // 兜底：Element Plus 的 popper 可能挂在 body 下
        const pops = [
          ...document.querySelectorAll(
            '[class*="popper"], [class*="dropdown"]',
          ),
        ]
          .filter(vis)
          .pop();
        if (pops) {
          return [
            ...pops.querySelectorAll('[class*="item"], li, [role="option"]'),
          ]
            .filter(vis)
            .map((e) =>
              (e.innerText || e.textContent || '').replace(/\s+/g, ' ').trim(),
            )
            .filter(Boolean);
        }
      }
      return out;
    });
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(400);
    return { label, opened: true, items: [...new Set(items)] };
  } catch (e) {
    return { label, opened: false, reason: String(e).slice(0, 120) };
  }
}

/** 页内探测画布节点选择器：复刻是 SVG（g.rm-node），原版是 vue-flow 的 HTML div。 */
async function detectNodeSelector() {
  return await page.evaluate(() => {
    const svgs = [...document.querySelectorAll('svg')];
    let bestCls = '';
    let bestN = 0;
    for (const svg of svgs) {
      const gs = [...svg.querySelectorAll('g')].filter(
        (g) =>
          /(node|object|k8s)/i.test(String(g.getAttribute('class') || '')) &&
          !/group/i.test(String(g.getAttribute('class') || '')),
      );
      if (gs.length > bestN) {
        const cls = String(gs[0].getAttribute('class') || '')
          .split(/\s+/)
          .filter(Boolean)
          .find((c) => /node|object|k8s/i.test(c) && !/group/i.test(c));
        if (cls) {
          bestN = gs.length;
          bestCls = cls;
        }
      }
    }
    if (bestCls) return 'g.' + bestCls;
    const divs = [...document.querySelectorAll('div')].filter((d) => {
      const c = String(d.getAttribute('class') || '');
      const tok = c.split(/\s+/).filter(Boolean);
      return (
        tok.includes('vue-flow__node') ||
        tok.some((t) => /k8s-object|object-node/i.test(t))
      );
    });
    const dc = String((divs[0] || {}).getAttribute?.('class') || '')
      .split(/\s+/)
      .filter(Boolean)
      .find((c) => /vue-flow__node|k8s-object|object-node/i.test(c));
    return dc ? 'div.' + dc : '';
  });
}

/** 按 Kind 各右键一次，采集菜单项（原版菜单随 Kind 变化）。 */
async function captureContextMenusByKind(nodeSelector) {
  const out = [];
  try {
    if (!nodeSelector) return out;
    const loc = page.locator(nodeSelector);
    const total = await loc.count();
    const kinds = new Map();
    const want = [
      'Pod',
      'Deployment',
      'StatefulSet',
      'DaemonSet',
      'Service',
      'ConfigMap',
      'Secret',
      'Ingress',
      'HPA',
      'PVC',
    ];
    for (let i = 0; i < Math.min(total, 120); i += 1) {
      const t =
        (await loc
          .nth(i)
          .innerText({ timeout: 1000 })
          .catch(() => '')) || '';
      const norm = t.replace(/\s+/g, ' ').trim();
      const hit = want.find(
        (w) =>
          norm === w || norm.startsWith(w + ' ') || norm.startsWith(w + '\n'),
      );
      if (hit && !kinds.has(hit)) kinds.set(hit, i);
      if (kinds.size >= 6) break;
    }
    for (const [kind, idx] of kinds) {
      const box = await loc.nth(idx).boundingBox();
      if (!box) continue;
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, {
        button: 'right',
      });
      await page.waitForTimeout(700);
      const items = await page.evaluate(() => {
        const vis = (el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        };
        const menus = [
          ...document.querySelectorAll(
            '[role="menu"], .el-dropdown-menu, [class*="context-menu"], [class*="contextmenu"], [class*="node-menu"], .el-popper',
          ),
        ]
          .filter(
            (el) =>
              vis(el) &&
              !/el-menu|el-sub-menu/i.test(String(el.className || '')),
          )
          .filter(
            (el) =>
              el.getAttribute('role') !== 'menu' ||
              el.querySelector('[role="menuitem"]'),
          );
        if (!menus.length) return [];
        const m = menus[menus.length - 1];
        return [
          ...m.querySelectorAll(
            'li, [role="menuitem"], button, [class*="item"]',
          ),
        ]
          .filter(vis)
          .map((e) =>
            (e.innerText || e.textContent || '').replace(/\s+/g, ' ').trim(),
          )
          .filter(Boolean);
      });
      await page.keyboard.press('Escape').catch(() => {});
      await page.waitForTimeout(250);
      out.push({ kind, items: [...new Set(items)] });
    }
  } catch (e) {
    // 采集失败不致命
  }
  return out;
}

/** 在节点上右键，采集右键菜单（原版有 NodeContextMenu，复刻没有 ⇒ 关键判据）。 */
async function captureContextMenu(nodeSelector) {
  try {
    if (!nodeSelector) return { opened: false, reason: 'no node' };
    const box = await page.locator(nodeSelector).first().boundingBox();
    if (!box) return { opened: false, reason: 'no box' };
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, {
      button: 'right',
    });
    await page.waitForTimeout(900);
    const items = await page.evaluate(() => {
      const vis = (el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };
      const menus = [
        ...document.querySelectorAll(
          '[role="menu"], .el-dropdown-menu, [class*="context-menu"], [class*="contextmenu"]',
        ),
      ].filter(vis);
      if (!menus.length) return [];
      const m = menus.pop();
      return [
        ...m.querySelectorAll('li, [role="menuitem"], button, [class*="item"]'),
      ]
        .filter(vis)
        .map((e) =>
          (e.innerText || e.textContent || '').replace(/\s+/g, ' ').trim(),
        )
        .filter(Boolean);
    });
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(400);
    return { opened: items.length > 0, items: [...new Set(items)] };
  } catch (e) {
    return { opened: false, reason: String(e).slice(0, 140) };
  }
}

/** 点一个画布节点，抓详情抽屉。 */
async function captureDrawer() {
  try {
    // 节点元素：两侧类名不同（复刻 rm-node / 原版 KubeObjectNode）⇒ 页内探测
    const sel = await detectNodeSelector();
    if (!sel) return { opened: false, reason: 'no node element' };
    const loc = page.locator(sel);
    const total = await loc.count();
    if (total === 0)
      return { opened: false, reason: 'node selector empty: ' + sel };
    const vp = page.viewportSize();
    const vw = vp?.width ?? 1600;
    const vh = vp?.height ?? 1000;
    let picked = -1;
    for (let i = 0; i < Math.min(total, 80); i += 1) {
      const b = await loc.nth(i).boundingBox();
      if (!b) continue;
      if (
        b.x > 4 &&
        b.y > 4 &&
        b.x + b.width < vw - 4 &&
        b.y + b.height < vh - 4
      ) {
        picked = i;
        break;
      }
    }
    if (picked < 0) picked = 0;
    await loc.nth(picked).click({ timeout: 8000, force: true });
    await page.waitForTimeout(1400);
    const data = await page.evaluate(() => {
      const T = (el) =>
        (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
      const vis = (el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      };
      const q = (sel) => [...document.querySelectorAll(sel)].filter(vis);
      const uniq = (a) => [...new Set((a || []).filter(Boolean))];
      const cands = q(
        '.el-drawer, [class*="drawer"], [class*="detail"], [class*="panel"]',
      );
      if (!cands.length) return null;
      const dr = cands.sort(
        (a, b) => (b.innerText || '').length - (a.innerText || '').length,
      )[0];
      return {
        tabs: uniq(q('.el-tabs__item, [role="tab"]').map(T)),
        buttons: uniq(q('button').map(T)),
        text: (dr.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 2200),
        pageTail: (document.body.innerText || '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(-1800),
        // 兜底：原版抽屉在大图里点不中 ⇒ 从页面尾部文本解析抽屉页签与动作按钮
        parsed: (() => {
          const tail = (document.body.innerText || '')
            .replace(/\s+/g, ' ')
            .trim();
          const own = (dr.innerText || '').replace(/\s+/g, ' ').trim();
          const src = own.length >= 200 ? own : tail.slice(-2500);
          const names = ['元数据', '状态', 'YAML'];
          const tabs = names.filter((n) => src.includes(n));
          const rel = src.match(/相关\s*\(\d+\)/);
          if (rel) tabs.push(rel[0]);
          const acts = [
            '查看详情',
            '编辑',
            '复制 YAML',
            '重启',
            '伸缩',
            '查看日志',
            '进入终端',
          ].filter((a) => src.includes(a));
          return { tabs, actions: acts, src: src.slice(0, 600) };
        })(),
        labels: uniq(q('[class*="label"], dt, th').map(T)).slice(0, 60),
      };
    });
    await page.keyboard.press('Escape').catch(() => {});
    return { opened: true, ...(data || {}) };
  } catch (e) {
    return { opened: false, reason: String(e).slice(0, 140) };
  }
}

const result = { side: SIDE, base: BASE, capturedAt: new Date().toISOString() };

try {
  await login();
  result.loginUrl = page.url();

  let clusterId = CLUSTER;
  if (!clusterId) {
    // 自动取一个可访问集群（两侧集群 uid 可能不同 ⇒ 不能沿用对面的 id）
    try {
      await page.goto(BASE + '/k8s/cluster', { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(3000);
    } catch {
      /* 路由可能不同，忽略 */
    }
    const pick = (j) => {
      const items = (j && (j.data ? j.data.items || j.data : j.data)) || [];
      const arr = Array.isArray(items) ? items : [];
      for (const it of arr) {
        const id = it && (it.id || it.uid || it.clusterId);
        if (id) return String(id);
      }
      return '';
    };
    clusterId = pick(clusterListJson) || '';
    if (!clusterId) {
      const ids = await page
        .evaluate(() =>
          [...document.querySelectorAll('a[href]')]
            .map((a) => a.getAttribute('href') || '')
            .filter((h) => /\/cluster\/[A-Za-z0-9]{6,}/.test(h))
            .map((h) => (h.match(/\/cluster\/([A-Za-z0-9]{6,})/) || [])[1])
            .filter(Boolean),
        )
        .catch(() => []);
      clusterId = ids[0] || '';
    }
  }
  result.clusterId = clusterId;

  const target =
    BASE +
    '/k8s/resource-map?clusterId=' +
    clusterId +
    (NAMESPACES ? '&namespaces=' + NAMESPACES : '') +
    '&sources=' +
    SOURCES +
    '&relCats=' +
    RELCATS;
  await page.goto(target, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(SETTLE);

  result.page = await snapshot();
  result.sourcePicker = await capturePopover('数据源', '数据源');
  result.relationPicker = await capturePopover('关系类别', '关系类别');
  result.statusSelect = await captureSelect('状态', '状态');
  result.groupSelect = await captureSelect('分组方式', '分组方式');
  result.nodeSelector = await detectNodeSelector();
  result.drawer = await captureDrawer();
  result.contextMenu = await captureContextMenu(result.nodeSelector);
  result.contextMenusByKind = await captureContextMenusByKind(
    result.nodeSelector,
  );

  if (SHOT) {
    await page.goto(target, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(SETTLE);
    await page.screenshot({ path: SHOT, fullPage: false });
    result.shot = SHOT;
  }

  result.apiCalls = [...new Set(apiCalls)].slice(0, 60);
  result.consoleErrors = consoleErrors.slice(0, 8);
  if (OUT) {
    writeFileSync(OUT, JSON.stringify(result, null, 1));
    console.error('[' + SIDE + '] 已写出 ' + OUT);
  }
  console.log(
    JSON.stringify(
      {
        side: SIDE,
        clusterId,
        url: result.page?.url,
        tags: result.page?.tags,
        buttons: result.page?.buttons,
        sourcePicker: result.sourcePicker?.opened
          ? 'opened'
          : result.sourcePicker?.reason,
        relationPicker: result.relationPicker?.opened
          ? 'opened'
          : result.relationPicker?.reason,
        drawer: result.drawer?.opened ? 'opened' : result.drawer?.reason,
        nodeSelector: result.nodeSelector,
        contextMenu: result.contextMenu?.opened
          ? result.contextMenu.items
          : result.contextMenu?.reason,
        contextMenusByKind: result.contextMenusByKind,
        statusSelect: result.statusSelect?.items,
        groupSelect: result.groupSelect?.items,
        counts: result.page?.counts,
        errors: result.consoleErrors?.length,
      },
      null,
      1,
    ),
  );
} catch (e) {
  console.error('[' + SIDE + '] 失败：' + String(e).slice(0, 300));
  if (OUT)
    writeFileSync(
      OUT,
      JSON.stringify({ ...result, fatal: String(e).slice(0, 300) }, null, 1),
    );
  process.exitCode = 1;
} finally {
  await browser.close();
}
