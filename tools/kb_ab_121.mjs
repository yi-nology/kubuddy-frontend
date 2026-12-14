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
console.log('tokens', tO.length, tR.length);
async function hit(base, t, label, path, method = 'GET', body = null) {
  const opt = { method, headers: { Authorization: 'Bearer ' + t } };
  if (body) {
    opt.headers['Content-Type'] = 'application/json';
    opt.body = JSON.stringify(body);
  }
  const r = await fetch(base + path, opt);
  const tx = await r.text();
  let j = null;
  try {
    j = JSON.parse(tx);
  } catch {}
  console.log(
    label,
    '| HTTP',
    r.status,
    '|',
    tx.slice(0, 260).replace(/\s+/g, ' '),
  );
  return { status: r.status, json: j };
}
// ① restart-full-sync 缺省 scope（上游默认 retryFailed）
const cidO = 'a2mrz71m66f4',
  cidR = 'a1nexfdjki68';
await hit(
  ORIG,
  tO,
  'ORIG restart-full-sync(缺省)',
  `/api/cluster.kuboard.cn/v4/restart-full-sync?clusterId=${cidO}`,
  'POST',
);
await hit(
  REPL,
  tR,
  'REPL restart-full-sync(缺省)',
  `/api/cluster.kuboard.cn/v4/restart-full-sync?clusterId=${cidR}`,
  'POST',
);
// ② 用户列表 accessState / accessStateDetail
const uO = await hit(
  ORIG,
  tO,
  'ORIG users',
  `/api/auth.kuboard.cn/v4/users?pageSize=3`,
);
const uR = await hit(
  REPL,
  tR,
  'REPL users',
  `/api/auth.kuboard.cn/v4/users?pageSize=3`,
);
const pick = (j) => {
  const l = j?.data?.list || [];
  return l.slice(0, 2).map((u) => ({
    name: u?.metadata?.name,
    status: u?.status,
    keys: Object.keys(u?.status || {}),
  }));
};
console.log('ORIG user status:', JSON.stringify(pick(uO.json)));
console.log('REPL user status:', JSON.stringify(pick(uR.json)));
