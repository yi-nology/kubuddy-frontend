#!/usr/bin/env node
/** 诊断 13093 登录页在浏览器里的实际状态。 */
import { chromium } from 'playwright';
const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 1 ? process.argv[i + 1] : d;
};
const BASE = arg('base').replace(/\/$/, '');
const EXE = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ executablePath: EXE, headless: true });
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 950 },
  locale: 'zh-CN',
});
const page = await ctx.newPage();
const errs = [];
page.on('response', (r) => {
  if (r.status() >= 400) errs.push(r.status() + ' ' + r.url().slice(0, 120));
});
page.on('pageerror', (e) => errs.push('PAGEERROR ' + String(e).slice(0, 200)));
await page
  .goto(BASE + '/login', { waitUntil: 'domcontentloaded', timeout: 60000 })
  .catch((e) => console.log('goto err:', String(e).slice(0, 80)));
await page.waitForTimeout(6000);
const d = await page.evaluate(() => ({
  url: location.href,
  title: document.title,
  bodyLen: document.body ? document.body.innerText.length : -1,
  bodyHead: document.body
    ? document.body.innerText.trim().replace(/\s+/g, ' ').slice(0, 200)
    : '',
  inputs: document.querySelectorAll('input').length,
  scripts: document.querySelectorAll('script').length,
  html: document.documentElement.outerHTML.slice(0, 400),
}));
console.log(JSON.stringify(d, null, 1));
console.log('errors:', errs.slice(0, 8));
await browser.close();
