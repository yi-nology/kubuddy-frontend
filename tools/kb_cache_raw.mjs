#!/usr/bin/env node
/**
 * 接口层抓 cluster-cache 原始响应文本（不走浏览器）：登录拿 token 后直连。
 * 用来核对落库对象 JSON 的字段序、metadata.managedFields、":null" 计数。
 *
 * env：SIDE=orig|ours  BASE  CLUSTER  OUT  RES= pods,services,...  NS=kuboard
 */
import { readFileSync, writeFileSync } from 'node:fs';

const credFile =
  process.env.SIDE === 'orig'
    ? 'kubuddy-admin-kb-orig.env'
    : 'kubuddy-admin.env';
const txt = readFileSync(process.env.HOME + '/.kb-local/' + credFile, 'utf8');
const PASS = (txt.match(/^KUBUDDY_ADMIN_PASSWORD=(.*)$/m) || [])[1] || '';
const BASE = process.env.BASE;
const CLUSTER = process.env.CLUSTER;
const NS = process.env.NS || 'kuboard';
const RES = (process.env.RES || 'pods,services,configmaps,deployments').split(
  ',',
);
const OUT = process.env.OUT || '/tmp/cache.json';
const DOMAIN = process.env.SIDE === 'orig' ? 'kuboard' : 'kubuddy';

const login = await fetch(BASE + '/api/login.' + DOMAIN + '.cn/v4/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    username: 'admin',
    password: Buffer.from(PASS).toString('base64'),
    userSource: 'dao',
  }),
});
const loginText = await login.text();
let token = '';
try {
  token = JSON.parse(loginText)?.data?.accessToken || '';
} catch {}
console.log(
  'login',
  login.status,
  'token',
  token ? token.slice(0, 12) + '…' : '(none)',
);

const out = { base: BASE, cluster: CLUSTER, ns: NS, res: {} };
for (const r of RES) {
  const url =
    BASE +
    '/api/cluster.' +
    DOMAIN +
    '.cn/v4/cluster-cache?pageNum=1&pageSize=10&apiGroup=&resource=' +
    r +
    '&namespaced=true&clusterIdNamespaces=' +
    encodeURIComponent(CLUSTER + '/' + NS);
  const res = await fetch(url, {
    headers: { Authorization: 'Bearer ' + token },
  });
  const t = await res.text();
  out.res[r] = t;
}
writeFileSync(OUT, JSON.stringify(out));
const summary = {};
for (const [k, t] of Object.entries(out.res)) {
  summary[k] = {
    len: t.length,
    managedFields: (t.match(/managedFields/g) || []).length,
    colonNull: (t.match(/:null/g) || []).length,
    head: t.slice(0, 60),
  };
}
console.log(JSON.stringify(summary, null, 1));
