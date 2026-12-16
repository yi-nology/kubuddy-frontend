#!/usr/bin/env node
/**
 * 在复刻端触发「全量重新同步」（POST /api/cluster.kubuddy.cn/v4/cluster/{uid}/restart-full-sync?scope=all），
 * 然后轮询 cluster-cache 直到对象里不再含 managedFields（或超时）。
 *
 * env：BASE（默认 http://10.60.226.43:30893） CLUSTER（默认 a1nexfdjki68） NS（默认 kuboard）
 *      RES（默认 pods） OUT（可选，抓一份 cache raw）
 */
import { readFileSync, writeFileSync } from 'node:fs';

const BASE = process.env.BASE || 'http://10.60.226.43:30893';
const CLUSTER = process.env.CLUSTER || 'a1nexfdjki68';
const NS = process.env.NS || 'kuboard';
const RES = process.env.RES || 'pods';
const OUT = process.env.OUT || '';
const credFile = 'kubuddy-admin.env';

const txt = readFileSync(process.env.HOME + '/.kb-local/' + credFile, 'utf8');
const PASS = (txt.match(/^KUBUDDY_ADMIN_PASSWORD=(.*)$/m) || [])[1] || '';

const loginText = await (
  await fetch(BASE + '/api/login.kubuddy.cn/v4/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: 'admin',
      password: Buffer.from(PASS).toString('base64'),
      userSource: 'dao',
    }),
  })
).text();
let token = '';
try {
  token = JSON.parse(loginText)?.data?.accessToken || '';
} catch {}
if (!token) {
  console.error('登录失败:', loginText.slice(0, 200));
  process.exit(1);
}
console.log('登录成功 token', token.slice(0, 12) + '…');

const restart = await fetch(
  BASE +
    '/api/cluster.kubuddy.cn/v4/cluster/' +
    CLUSTER +
    '/restart-full-sync?scope=all',
  { method: 'POST', headers: { Authorization: 'Bearer ' + token } },
);
console.log(
  'restart-full-sync:',
  restart.status,
  (await restart.text()).slice(0, 300),
);

const cacheUrl =
  BASE +
  '/api/cluster.kubuddy.cn/v4/cluster-cache?pageNum=1&pageSize=10&apiGroup=&resource=' +
  RES +
  '&namespaced=true&clusterIdNamespaces=' +
  encodeURIComponent(CLUSTER + '/' + NS);

let last = '';
for (let i = 0; i < 40; i++) {
  await new Promise((r) => setTimeout(r, 3000));
  const r = await fetch(cacheUrl, {
    headers: { Authorization: 'Bearer ' + token },
  });
  const t = await r.text();
  const mf = (t.match(/managedFields/g) || []).length;
  const cn = (t.match(/:null/g) || []).length;
  const head = (() => {
    try {
      const j = JSON.parse(t);
      const d = j?.data?.list?.[0]?.data;
      return d ? Object.keys(d).join(',') : '(empty)';
    } catch {
      return '(err)';
    }
  })();
  last = t;
  console.log(
    `[${i + 1}] HTTP ${r.status} len=${t.length} managedFields=${mf} :null=${cn} top=${head}`,
  );
  if (mf === 0 && cn === 0 && t.length > 50) break;
}
if (OUT) writeFileSync(OUT, last);
