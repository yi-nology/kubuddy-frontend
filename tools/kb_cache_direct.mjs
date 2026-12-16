#!/usr/bin/env node
/**
 * 抓 cluster-cache/direct（直连 apiserver 的原文）用于核对「嵌套字段序 = apiserver 原序」。
 * env：SIDE=orig|ours BASE CLUSTER NS RES OUT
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
const RES = process.env.RES || 'pods';
const OUT = process.env.OUT || '/tmp/direct.json';
const DOMAIN = process.env.SIDE === 'orig' ? 'kuboard' : 'kubuddy';

const loginText = await (
  await fetch(BASE + '/api/login.' + DOMAIN + '.cn/v4/login', {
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
const apiVersion =
  RES === 'pods' || RES === 'services' || RES === 'configmaps'
    ? 'v1'
    : 'apps/v1';
const url =
  BASE +
  '/api/cluster.' +
  DOMAIN +
  '.cn/v4/cluster-cache/direct?clusterId=' +
  CLUSTER +
  '&apiVersion=' +
  encodeURIComponent(apiVersion) +
  '&resource=' +
  RES +
  '&namespace=' +
  encodeURIComponent(NS) +
  '&limit=5';
const res = await fetch(url, { headers: { Authorization: 'Bearer ' + token } });
const t = await res.text();
writeFileSync(OUT, t);
console.log(res.status, t.length, t.slice(0, 200));
