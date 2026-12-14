import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
const creds = {};
for (const l of readFileSync(
  join(homedir(), '.kb-local/kubuddy-admin.env'),
  'utf8',
).split('\n')) {
  if (l.startsWith('#') || !l.includes('=')) continue;
  const [k, ...r] = l.split('=');
  creds[k.trim()] = r.join('=').trim();
}
const BASE = 'http://10.60.226.43:30893';
const res = await fetch(BASE + '/api/login.kuboard.cn/v4/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    username: creds.KUBUDDY_ADMIN_USER,
    password: Buffer.from(creds.KUBUDDY_ADMIN_PASSWORD, 'utf8').toString(
      'base64',
    ),
    userSource: 'dao',
  }),
});
const b = await res.json();
const t = b.data.accessToken;
const r = await fetch(
  BASE + '/api/login.kuboard.cn/v4/login-menu?clusterId=a1nexfdjki68',
  { headers: { Authorization: 'Bearer ' + t } },
);
const j = await r.json();
const paths = [];
const walk = (n) => {
  for (const x of n || []) {
    if (x.path) paths.push(x.path);
    if (x.children) walk(x.children);
  }
};
walk(j.data?.menus || []);
console.log('total paths', paths.length);
console.log(
  paths
    .filter((p) => /validatingadmissionpolicies|configmaps|pods\b/.test(p))
    .slice(0, 8)
    .join('\n'),
);
