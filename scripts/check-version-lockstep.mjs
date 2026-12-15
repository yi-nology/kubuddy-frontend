#!/usr/bin/env node
/**
 * 版本锁轨门禁：前端根 package.json 的 version **不得落后于** kubuddy-service 的最新 Release。
 *
 * 为什么需要它（2026-12-14 实测事故）：
 *   登录页的「检测到新版本」提示拿**构建期注入的前端版本**（VITE_APP_VERSION ← 根 package.json）
 *   去比 kubuddy-service 的最新 Release tag；前端停在 0.3.1、服务端连发 0.3.2→0.3.8 共 7 版
 *   没人抬前端 ⇒ 0.3.8 > 0.3.1 恒成立 ⇒ 提示**常驻**。
 *   README 写明「三个仓版本同轨」，但此前没有任何强制门禁 ⇒ 一天之内漂了 7 个版本。
 *
 * 判据：
 *   · 只判**落后**（frontend < service）。前端超前不算错（可能先发版）。
 *   · 两者都没有 Release / 拿不到最新 Release ⇒ 跳过（无从比较，不误红）。
 *   · 拿 Release 失败（网络/限流）⇒ **判红**：门禁不能被静默绕过。
 *     确需绕过时显式给 VERSION_LOCKSTEP_SKIP=1（例如服务端 Release 页临时不可用）。
 *
 * 限流：匿名 GitHub API 在共享出口 IP 上只有 40 次/小时；CI 里传 GITHUB_TOKEN
 *   （Actions 自带，5000 次/小时）即可，本地跑则回落匿名。
 *
 * 用法：
 *   node scripts/check-version-lockstep.mjs
 *   VERSION_LOCKSTEP_SKIP=1 node scripts/check-version-lockstep.mjs   # 显式跳过
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SERVICE_REPO = 'yi-nology/kubuddy-service';
const LATEST_URL = `https://api.github.com/repos/${SERVICE_REPO}/releases/latest`;

/** 版本号归一：去 v 前缀与空白。 */
const normalize = (v) =>
  String(v ?? '')
    .trim()
    .replace(/^v/i, '');

/** 只比数字段，缺位当 0。返回 1 = a 新、-1 = a 旧、0 = 相同。 */
function compare(a, b) {
  const pa = normalize(a)
    .split('.')
    .map((p) => Number.parseInt(p, 10) || 0);
  const pb = normalize(b)
    .split('.')
    .map((p) => Number.parseInt(p, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d > 0 ? 1 : -1;
  }
  return 0;
}

async function fetchLatestRelease() {
  const headers = { Accept: 'application/vnd.github+json' };
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  if (token) headers.Authorization = `Bearer ${token}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(LATEST_URL, { headers, signal: controller.signal });
    if (res.status === 404) return { none: true }; // 服务端还没有任何 Release
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return { tag: String(data?.tag_name ?? '').trim() };
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  if (process.env.VERSION_LOCKSTEP_SKIP === '1') {
    console.log('⚠️  VERSION_LOCKSTEP_SKIP=1 —— 显式跳过版本锁轨检查');
    return;
  }

  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  const frontend = normalize(pkg.version);

  let latest = null;
  let lastErr = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await fetchLatestRelease();
      if (r.none) {
        console.log(`ℹ️  ${SERVICE_REPO} 尚无 Release，无从比较 ⇒ 跳过`);
        return;
      }
      latest = r.tag;
      break;
    } catch (error) {
      lastErr = error;
      if (attempt < 3) await new Promise((r) => setTimeout(r, attempt * 1500));
    }
  }

  if (latest === null) {
    console.error(
      `❌ 取不到 ${SERVICE_REPO} 的最新 Release：${lastErr?.message ?? lastErr}`,
    );
    console.error(
      '   门禁不能被静默绕过。若确认是服务端 Release 页临时不可用，',
    );
    console.error(
      '   显式执行 VERSION_LOCKSTEP_SKIP=1 node scripts/check-version-lockstep.mjs',
    );
    process.exit(1);
  }

  const service = normalize(latest);
  if (!service) {
    console.log('ℹ️  服务端最新 Release tag 为空，无从比较 ⇒ 跳过');
    return;
  }

  console.log(
    `前端 package.json = ${frontend} ｜ ${SERVICE_REPO} 最新 Release = ${service}`,
  );

  if (compare(frontend, service) < 0) {
    console.error(`❌ 前端版本落后于服务端（${frontend} < ${service}）`);
    console.error(
      '   后果：登录页「检测到新版本」提示会常驻（比较对象就是这两个值）。',
    );
    console.error(
      `   修法：按 README「三个仓版本同轨」把所有 package.json 抬到 ${service}，`,
    );
    console.error(
      '   再重新构建部署 —— 版本号是构建期注入的，不重编不会生效。',
    );
    process.exit(1);
  }

  console.log('✅ 版本锁轨通过（前端未落后于服务端）');
}

main().catch((error) => {
  console.error('❌', error?.stack ?? error);
  process.exit(1);
});
