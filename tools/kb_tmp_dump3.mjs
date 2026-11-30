#!/usr/bin/env node
import { chromium } from 'playwright';
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const base = process.argv[2];
const path = process.argv[3];
const SEL = [
  'th',
  'button',
  '[class*="label"]',
  '[class*="Label"]',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'input[placeholder]',
  'textarea[placeholder]',
  '[role="columnheader"]',
].join(',');
const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
});
const ctx = await browser.newContext();
const page = await ctx.newPage();
await page.setViewportSize({ width: 1440, height: 900 });
await page
  .goto(base + '/login', { waitUntil: 'domcontentloaded' })
  .catch(() => {});
await page
  .evaluate(() => {
    try {
      localStorage.clear();
    } catch {}
  })
  .catch(() => {});
await page.goto(base + '/login', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1400);
await page
  .locator('input[type="text"], input:not([type])')
  .first()
  .fill('admin', { timeout: 15000 });
await page
  .locator('input[type="password"]')
  .first()
  .fill('Kuboard123', { timeout: 15000 });
await page
  .locator('button[type="submit"], button:has-text("登录")')
  .first()
  .click();
await page.waitForTimeout(3000);
const loginInfo = await page.evaluate(() => ({
  url: location.href,
  ls: Object.keys(localStorage).slice(0, 20),
}));
console.log('LOGIN:', JSON.stringify(loginInfo));
try {
  await page.goto(base + path, {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
} catch (err) {
  console.log('goto warn: ' + String(err).slice(0, 80));
}
await page.waitForTimeout(4000);
try {
  await page.waitForFunction(
    () => (document.body.innerText || '').trim().length > 20,
    { timeout: 15000 },
  );
} catch (err) {
  console.log('body wait warn: ' + String(err).slice(0, 60));
}
const data = await page.evaluate((sel) => {
  const out = {
    structured: [],
    lines: [],
    title: document.title,
    url: location.href,
  };
  document.querySelectorAll(sel).forEach((e) => {
    const clone = e.cloneNode(true);
    clone.querySelectorAll(sel).forEach((c) => c.remove());
    const t = (
      clone.innerText ||
      clone.textContent ||
      e.getAttribute('placeholder') ||
      ''
    ).trim();
    if (t)
      out.structured.push({
        tag: e.tagName.toLowerCase(),
        cls: (e.className && String(e.className).slice(0, 50)) || '',
        text: t.replace(/\s+/g, ' ').trim().slice(0, 60),
      });
  });
  out.lines = (document.body.innerText || '')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  return out;
}, SEL);
console.log('URL:', data.url);
console.log('TITLE:', data.title);
console.log('--- STRUCTURED (' + data.structured.length + ') ---');
for (const s of data.structured)
  console.log('  [' + s.tag + '.' + s.cls + '] ' + s.text);
console.log('--- LINES (first 120) ---');
for (const l of data.lines.slice(0, 120)) console.log('  ' + l.slice(0, 120));
await browser.close();
