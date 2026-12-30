// The Award Voting pages in a real browser: every row is in the page, search
// finds a row that starts hidden, closed seasons open with one tap, and Back
// returns to the same place. Needs Playwright:  node test/phone.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const DOCS = path.join(import.meta.dirname, '..', 'docs');
const read = (f) => fs.readFileSync(path.join(DOCS, f), 'utf8');
let failed = 0;
const ok = (name, pass, detail) => { console.log((pass ? 'ok    ' : 'FAIL  ') + name + (pass ? '' : '  ' + JSON.stringify(detail))); if (!pass) failed++; };

const blocks = ['index', 'players', 'outlets', 'reporter', 'player', 'outlet'].map((f) => read(f + '.html').match(/\/\/ ---- KEEP[\s\S]*?end KEEP ----/)?.[0]);
ok('the KEEP block is the same in the six pages', blocks[0] && blocks.every((b) => b === blocks[0]));

const server = http.createServer((req, res) => {
  const f = path.join(DOCS, decodeURIComponent(req.url.split('?')[0]));
  if (!f.startsWith(DOCS) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': f.endsWith('.json') ? 'application/json' : 'text/html' });
  res.end(fs.readFileSync(f));
});
await new Promise((r) => server.listen(0, r));
const base = `http://localhost:${server.address().port}/`;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
await page.route(/^https:/, (r) => (r.request().resourceType() === 'image'
  ? r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="30" height="20"/>' }) : r.abort()));
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const open = async (u, sel) => { await page.goto('about:blank'); await page.goto(base + u); await page.waitForSelector(sel); };
const cards = () => page.evaluate(() => { const c = [...document.getElementById('cards').children]; return { all: c.length, shown: c.filter((x) => !x.hidden).length, y: Math.round(scrollY), more: document.getElementById('more50').textContent }; });

for (const [f, key] of [['index.html', 'voter'], ['players.html', 'player'], ['outlets.html', 'outlet']]) {
  const data = JSON.parse(read(`data/${{ voter: 'reporters', player: 'players', outlet: 'outlets' }[key]}.json`));
  await open(f, '#cards .card');
  let c = await cards();
  ok(`${f}: all ${data.length} rows in the page, 50 shown`, c.all === data.length && c.shown === 50 && c.more === `Show 50 more of ${data.length}`, c);
  const hidden = await page.evaluate(() => document.querySelector('#cards .card[hidden]:last-child .nm a').firstChild.textContent);
  await page.fill('#q', hidden);
  ok(`${f}: search finds a row that starts hidden (${hidden})`, await page.locator('#cards .card:visible .nm', { hasText: hidden }).count() > 0);
  await page.fill('#q', '');
  await page.click('#more50');
  await page.evaluate(() => document.querySelectorAll('#cards .card')[70].scrollIntoView({ block: 'center' }));
  c = await cards();
  await page.evaluate(() => document.querySelectorAll('#cards .card')[70].querySelector('.nm a').click());
  await page.waitForSelector('h1');
  await page.goBack(); await page.waitForSelector('#cards .card'); await page.waitForTimeout(700);
  const d = await cards();
  ok(`${f}: Back shows the same rows at the same place`, d.shown === 100 && Math.abs(d.y - c.y) < 5, [c, d]);
}
for (const [u, one, link] of [['reporter.html?v=chris-broussard', '.pick', '.pname'], ['player.html?p=giannis-antetokounmpo', '.grid-chip', 'a'], ['outlet.html?o=espn', '.pk', 'a']]) {
  await open(u, '.sz-b button');
  const f = u.split('?')[0];
  const n = await page.evaluate((s) => { const e = [...document.querySelectorAll(s)]; return { all: e.length, shown: e.filter((x) => x.offsetParent).length, wide: document.documentElement.scrollWidth, closed: document.querySelectorAll('.old').length, buttons: document.querySelectorAll('.sz-b button').length }; }, one);
  ok(`${f}: the other seasons are in the page, closed, a button for each`, n.shown < n.all / 2 && n.closed === n.buttons && n.wide === 390, n);
  await page.locator('.sz-b button').nth(4).click();
  const row = page.locator('.old.on ' + one).first();
  ok(`${f}: one tap opens a season`, await row.isVisible());
  await row.scrollIntoViewIfNeeded();
  const y = await page.evaluate(() => Math.round(scrollY));
  await row.locator(link).first().click();
  await page.waitForURL((x) => !String(x).endsWith(u)); await page.waitForSelector('h1');
  await page.goBack(); await page.waitForSelector('.sz-b button'); await page.waitForTimeout(700);
  ok(`${f}: Back keeps it open, same place`, await page.locator('.old.on').count() === 1 && Math.abs(await page.evaluate(() => scrollY) - y) < 5, y);
  await page.setViewportSize({ width: 1280, height: 900 });
  ok(`${f}: desktop shows every season`, await page.evaluate((s) => [...document.querySelectorAll(s)].every((x) => x.offsetParent) && !document.querySelector('.sz').offsetParent, one));
  await page.setViewportSize({ width: 390, height: 844 });
}
ok('no script errors', !errors.length, errors);
await browser.close(); server.close();
process.exit(failed ? 1 : 0);
