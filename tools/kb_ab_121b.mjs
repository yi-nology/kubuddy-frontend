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
async function hit(base, t, label, path, method = 'GET') {
  const r = await fetch(base + path, {
    method,
    headers: { Authorization: 'Bearer ' + t },
  });
  const tx = await r.text();
  console.log(
    label,
    '| HTTP',
    r.status,
    '|',
    tx.slice(0, 300).replace(/\s+/g, ' '),
  );
}
const cidO = 'a2mrz71m66f4',
  cidR = 'a1nexfdjki68';
await hit(
  ORIG,
  tO,
  'ORIG restart-full-sync 缺省',
  `/api/cluster.kuboard.cn/v4/cluster/${cidO}/restart-full-sync`,
  'POST',
);
await hit(
  REPL,
  tR,
  'REPL restart-full-sync 缺省',
  `/api/cluster.kuboard.cn/v4/cluster/${cidR}/restart-full-sync`,
  'POST',
);
await hit(
  ORIG,
  tO,
  'ORIG restart-full-sync scope=all',
  `/api/cluster.kuboard.cn/v4/cluster/${cidO}/restart-full-sync?scope=all`,
  'POST',
);
await hit(
  REPL,
  tR,
  'REPL restart-full-sync scope=all',
  `/api/cluster.kuboard.cn/v4/cluster/${cidR}/restart-full-sync?scope=all`,
  'POST',
);
