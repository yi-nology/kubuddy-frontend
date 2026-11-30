#!/usr/bin/env node
/**
 * 部署新鲜度对账：后端服务的静态目录（kubuddy/public）是否与**最新构建**一致。
 *
 * ⚠️ 为什么必须有这一步（2026-11-30 发现）：
 *   · 后端服务的是 kubuddy/public（不是 apps/web-ele/dist）；
 *   · 前端门禁的浏览器步骤测的是**服务里那份**资产；
 *   · 而门禁只做「构建」不做「部署」（部署是 tools/deploy_fe.sh 的职责）
 *     ⇒ 源码改了但没部署 ⇒ 门禁全绿，测的却是**旧资产** ⇒ **假绿**。
 *   ⇒ 构建后必须对账：public 与最新构建不一致 ⇒ 门禁直接红，并提示先部署。
 *
 * 判据：比较 index.html 的 sha256（它引用带哈希的 chunk 名 ⇒ 内容变则它必变）。
 *
 * 用法：node tools/kb_deploy_freshness.mjs [--dist apps/web-ele/dist] [--public /path/to/public]
 * 退出码：0 = 一致；1 = 不一致（假绿风险）。
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : def;
}

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WORKSPACE = process.env.KUBUDDY_WORKSPACE ?? resolve(REPO_ROOT, '..');
const SERVICE_DIR =
  process.env.KUBUDDY_SERVICE_DIR ?? resolve(WORKSPACE, 'kubuddy-service');

const DIST = resolve(arg('dist', resolve(REPO_ROOT, 'apps/web-ele/dist')));
const PUBLIC = resolve(
  arg(
    'public',
    process.env.KUBUDDY_PUBLIC ??
      process.env.KUBOARD_PUBLIC ??
      resolve(SERVICE_DIR, 'public'),
  ),
);

function sha(file) {
  if (!existsSync(file)) return '';
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

const a = sha(resolve(DIST, 'index.html'));
const b = sha(resolve(PUBLIC, 'index.html'));

if (!a) {
  console.error(
    '构建产物不存在：' +
      resolve(DIST, 'index.html') +
      '（先跑 pnpm build:ele）',
  );
  process.exit(1);
}
if (!b) {
  console.error('部署目录不存在：' + resolve(PUBLIC, 'index.html'));
  process.exit(1);
}
if (a === b) {
  console.log(
    'OK：部署目录与最新构建一致（index.html sha=' + a.slice(0, 16) + '）',
  );
  process.exit(0);
}
console.error('部署目录与最新构建**不一致** ⇒ 门禁验的是旧资产（假绿）');
console.error('  构建：' + a);
console.error('  部署：' + b);
console.error('⇒ 先跑 tools/deploy_fe.sh（构建+部署唯一入口）再跑本门禁');
process.exit(1);
