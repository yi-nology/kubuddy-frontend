#!/usr/bin/env node
/**
 * 接口层深对：集群载荷（ISSUE-123）与授权目录（ISSUE-099）。
 * 轻量（纯 HTTP，无浏览器），用于网络极慢时仍可复现的对拍。
 */
import { readFileSync } from 'node:fs';

const CRED = process.env.HOME + '/.kb-local/';
function pass(file) {
  const txt = readFileSync(CRED + file, 'utf8');
  return (txt.match(/^KUBUDDY_ADMIN_PASSWORD=(.*)$/m) || [])[1] || '';
}

const SIDES = [
  { side: 'orig', base: 'http://10.10.10.22:30896', domain: 'kuboard' },
  { side: 'mine', base: 'http://10.10.10.22:30893', domain: 'kubuddy' },
];

async function req(base, path, opts = {}) {
  const url = base + path;
  for (let i = 1; i <= 3; i += 1) {
    try {
      const res = await fetch(url, {
        ...opts,
        signal: AbortSignal.timeout(90000),
      });
      const text = await res.text();
      return { status: res.status, text };
    } catch (e) {
      if (i === 3) return { status: 0, text: String(e.message || e) };
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
}

async function login(s) {
  const body = JSON.stringify({
    username: 'admin',
    password: Buffer.from(pass('kubuddy-admin-kb-orig.env')).toString('base64'),
    userSource: 'dao',
  });
  const r = await req(s.base, '/api/login.' + s.domain + '.cn/v4/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  });
  let token = '';
  try {
    token = JSON.parse(r.text)?.data?.accessToken || '';
  } catch {}
  return token;
}

function flatKeys(obj, prefix = '', out = []) {
  if (obj === null || typeof obj !== 'object') return out;
  if (Array.isArray(obj)) {
    if (obj.length > 0) flatKeys(obj[0], prefix + '[]', out);
    return out;
  }
  for (const [k, v] of Object.entries(obj)) {
    const p = prefix ? prefix + '.' + k : k;
    out.push(p);
    flatKeys(v, p, out);
  }
  return out;
}

const result = { sides: {} };
for (const s of SIDES) {
  const token = await login(s);
  const out = { tokenOk: Boolean(token) };
  const headers = { Authorization: 'Bearer ' + token };
  const sc = await req(
    s.base,
    '/api/cluster.' + s.domain + '.cn/v4/cluster-cache/select-cluster',
    { headers },
  );
  let clusters = [];
  try {
    clusters = JSON.parse(sc.text)?.data || [];
  } catch {}
  out.clusterCount = clusters.length;
  const first = clusters[0];
  out.cluster = first ? { uid: first.uid, name: first.name } : null;
  if (first) {
    const d = await req(
      s.base,
      '/api/cluster.' +
        s.domain +
        '.cn/v4/cluster/' +
        encodeURIComponent(first.uid),
      { headers },
    );
    out.detailStatus = d.status;
    try {
      const env = JSON.parse(d.text);
      out.clusterKeys = flatKeys(env?.data || {}).filter(
        (k) => k.startsWith('status') || k.startsWith('spec'),
      );
      out.statusKeys = flatKeys(env?.data?.status || {});
    } catch {
      out.detailSnippet = (d.text || '').slice(0, 200);
    }
  }
  const cat = await req(
    s.base,
    '/api/auth.' + s.domain + '.cn/v4/authority-option/catalog?type=kuboard',
    { headers },
  );
  out.catalogStatus = cat.status;
  try {
    const env = JSON.parse(cat.text);
    const nodes = env?.data || [];
    const walk = (list, acc) => {
      for (const n of list || []) {
        acc.push(String(n?.title ?? n?.key ?? ''));
        walk(n?.children, acc);
      }
      return acc;
    };
    const all = walk(nodes, []);
    out.catalogTop = nodes.map((n) => n?.title || n?.key);
    out.catalogLeaves = all.length;
    out.catalogSample = all.slice(0, 60);
  } catch {
    out.catalogSnippet = (cat.text || '').slice(0, 200);
  }
  result.sides[s.side] = out;
}

const o = result.sides.orig || {};
const m = result.sides.mine || {};
result.diff = {
  statusOnlyOrig: (o.statusKeys || []).filter(
    (k) => !(m.statusKeys || []).includes(k),
  ),
  statusOnlyMine: (m.statusKeys || []).filter(
    (k) => !(o.statusKeys || []).includes(k),
  ),
  catalogTopSame: JSON.stringify(o.catalogTop) === JSON.stringify(m.catalogTop),
  catalogLeaves: { orig: o.catalogLeaves, mine: m.catalogLeaves },
};
console.log(JSON.stringify(result, null, 2));
