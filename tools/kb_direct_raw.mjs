import { readFileSync, writeFileSync } from 'node:fs';
const credFile =
  process.env.SIDE === 'orig'
    ? 'kubuddy-admin-kb-orig.env'
    : 'kubuddy-admin.env';
const txt = readFileSync(process.env.HOME + '/.kb-local/' + credFile, 'utf8');
const PASS = (txt.match(/^KUBUDDY_ADMIN_PASSWORD=(.*)$/m) || [])[1] || '';
const BASE = process.env.BASE;
const CLUSTER = process.env.CLUSTER;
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
const token = (JSON.parse(await login.text()) || {}).data?.accessToken || '';
const url =
  BASE +
  '/api/cluster.' +
  DOMAIN +
  '.cn/v4/cluster-cache/direct?clusterId=' +
  CLUSTER +
  '&apiVersion=v1&resource=pods&namespaced=true&namespace=' +
  (process.env.NS || 'kuboard') +
  '&name=' +
  (process.env.NAME || 'kb-image-import');
const r = await fetch(url, { headers: { Authorization: 'Bearer ' + token } });
const t = await r.text();
writeFileSync(process.env.OUT || '/tmp/direct.json', t);
console.log('status', r.status, 'len', t.length);
console.log(t.slice(0, 600));
