import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
function load(p) {
  const c = {};
  for (const l of readFileSync(p, 'utf8').split('\n')) {
    if (l.startsWith('#') || !l.includes('=')) continue;
    const [k, ...r] = l.split('=');
    c[k.trim()] = r.join('=').trim();
  }
  return c;
}
const ORIG = 'http://10.60.226.43:30895',
  REPL = 'http://10.60.226.43:30893';
const credO = load(join(homedir(), '.kb-local/kubuddy-admin-kb-orig.env'));
const credR = load(join(homedir(), '.kb-local/kubuddy-admin.env'));
async function token(base, c) {
  const res = await fetch(base + '/api/login.kuboard.cn/v4/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: c.KUBUDDY_ADMIN_USER,
      password: Buffer.from(c.KUBUDDY_ADMIN_PASSWORD, 'utf8').toString(
        'base64',
      ),
      userSource: 'dao',
    }),
  });
  const b = await res.json();
  return b?.data?.accessToken || '';
}
const tO = await token(ORIG, credO),
  tR = await token(REPL, credR);
async function hit(base, t, label, path, body) {
  const r = await fetch(base + path, {
    method: 'PUT',
    headers: {
      Authorization: 'Bearer ' + t,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const tx = await r.text();
  console.log(
    label,
    '| HTTP',
    r.status,
    '|',
    tx.slice(0, 220).replace(/\s+/g, ' '),
  );
}
const uid = '00000009999'; // 不存在的 uid ⇒ 不会改到任何真实用户
for (const b of [{ spec: {} }, {}, { metadata: null }]) {
  await hit(
    ORIG,
    tO,
    'ORIG PUT users/' + uid + ' ' + JSON.stringify(b),
    `/api/auth.kuboard.cn/v4/users/${uid}`,
    b,
  );
  await hit(
    REPL,
    tR,
    'REPL PUT users/' + uid + ' ' + JSON.stringify(b),
    `/api/auth.kuboard.cn/v4/users/${uid}`,
    b,
  );
}
