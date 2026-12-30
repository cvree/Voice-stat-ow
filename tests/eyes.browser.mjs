// Films a made-up map in Chromium and breaks it in every way a player can. Not part of npm test, because it needs Playwright:
//   NODE_PATH=$(npm root -g) node tests/eyes.browser.mjs [name of one case]
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = fileURLToPath(new URL('../site/', import.meta.url)), only = process.argv[2];
const TYPE = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2', '.wasm': 'application/wasm' };
// Stands in for engine.js: an eye that always finds the dot.
const ENGINE = `import{mouseSample,toScreen}from'./kit.js';import{here}from'./dom.js';export const CAMERA={video:true};
export async function createTracker({onSample,onState}){let b;const p={x:.5,y:.47},tick=()=>{const d=document.querySelector('.dot:not(.pop)')?.getBoundingClientRect(),t=d?{x:d.left/innerWidth,y:d.top/innerHeight}:{x:.5,y:.5};p.x+=(t.x-p.x)*.6;p.y+=(t.y-p.y)*.6;onSample(mouseSample(toScreen(p,here()),performance.now()))};
const t={start(){b=setInterval(tick,30)},stop(){clearInterval(b)},close(){clearInterval(b)}};globalThis.__break=()=>{clearInterval(b);onState('error')};return t}
export async function analyse(){const out=[];for(let t=0;t<30000;t+=66)out.push(mouseSample({x:.5,y:.5},t));return out}`;
const server = createServer(async (q, a) => {
  let p = new URL(q.url, 'http://x').pathname; if (p.endsWith('/')) p += 'index.html';
  try { const body = p === '/eyes/engine.js' ? ENGINE : await readFile(join(root, p)); a.writeHead(200, { 'Content-Type': TYPE[extname(p)] || 'application/octet-stream' }); a.end(body); } catch { a.writeHead(404); a.end(); }
}).listen(0); await new Promise(done => server.once('listening', done));
const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });

async function open(pick = 0) {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' })).newPage(); page.setDefaultTimeout(60000);
  page.on('pageerror', e => { console.log('page error', e.message); process.exitCode = 1; });
  await page.addInitScript(pick => {
    window.cams = []; window.games = []; const md = navigator.mediaDevices, ask = md.getUserMedia.bind(md); md.getUserMedia = async o => { const s = await ask(o); cams.push(...s.getTracks()); return s; };
    md.getDisplayMedia = async () => { await new Promise(r => setTimeout(r, pick)); const c = document.createElement('canvas'), g = c.getContext('2d'); let k = 0; setInterval(() => { g.fillStyle = `hsl(${k++},80%,50%)`; g.fillRect(0, 0, 300, 150); }, 50); const s = c.captureStream(20); games.push(...s.getTracks()); return s; };
  }, pick);
  await page.goto(`http://127.0.0.1:${server.address().port}/eyes/`);
  const press = name => page.locator('#view').getByRole('button', { name, exact: true }).click();
  const now = () => page.evaluate(async () => { const { vault } = await import('./vault.js'), { all } = await import('../player/store.js'); return { lab: !document.getElementById('lab').hidden, h2: document.querySelector('#view h2')?.textContent, sign: document.getElementById('sign').textContent, cams: cams.filter(t => t.readyState === 'live').length, games: games.filter(t => t.readyState === 'live').length, films: (await vault.list()).map(m => [m.cam > 0, m.game > 0]), maps: (await all('eyes')).length }; });
  const until = text => page.waitForFunction(t => document.querySelector('#view h2')?.textContent === t, text);
  return { page, press, now, until };
}
async function toMap(x) { await x.page.click('#start'); await x.press('Next'); await x.press('Next'); await x.press('Go'); await x.press('See it live'); await x.page.mouse.move(300, 300); await x.press('Record a map'); await x.page.check('#lab input[type=checkbox]'); }
async function filming(x) { await toMap(x); await x.press('Start'); await x.until('Go play'); await x.page.waitForTimeout(4500); }
const unplug = x => x.page.evaluate(() => { const t = cams.at(-1); t.stop(); t.dispatchEvent(new Event('ended')); });

const cases = {
  async 'webcam lost while filming ends the map and the share, and keeps the map'() {
    const x = await open(); await filming(x); await unplug(x); await x.until('Where your eyes went'); const s = await x.now();
    assert.equal(s.games, 0); assert.equal(s.cams, 0); assert.equal(s.maps, 1); assert.deepEqual(s.films, [[false, true]], 'game film kept, webcam film gone');
  },
  async 'two presses on Start or Stop do one thing'() {
    const x = await open(); await toMap(x); await x.page.evaluate(() => { const b = [...document.querySelectorAll('#view button')].find(b => b.textContent === 'Start'); b.click(); b.click(); });
    await x.until('Go play'); assert.equal((await x.now()).games, 1); await x.page.waitForTimeout(4500);
    await x.page.evaluate(() => { const b = document.getElementById('stop'); b.click(); b.click(); b.click(); }); await x.until('Nine more dots');
    let s = await x.now(); assert.equal(s.lab, true); assert.equal(s.games, 0); assert.equal(s.cams, 1);
    await x.press('Go'); await x.until('Where your eyes went'); s = await x.now(); assert.equal(s.maps, 1); assert.equal(s.cams, 0);
  },
  async 'Stop while the screen picker is open drops the share'() {
    const x = await open(1500); await toMap(x); await x.press('Start'); await x.page.waitForTimeout(300); await x.page.click('#stop'); await x.page.waitForTimeout(2500); const s = await x.now();
    assert.deepEqual([s.lab, s.cams, s.games, s.films.length], [false, 0, 0, 0]);
  },
  async 'Stop during the nine dots drops everything'() {
    const x = await open(); await toMap(x); await x.press('Start'); await x.page.waitForTimeout(1500); await x.page.click('#stop'); await x.page.waitForTimeout(500); const s = await x.now(); assert.deepEqual([s.lab, s.cams, s.games, s.films.length], [false, 0, 0, 0]);
  },
  async 'dev tools cannot open while filming'() {
    const x = await open(); await filming(x); await x.page.keyboard.press('`'); assert.equal(await x.page.locator('#dev').isDisabled(), true); assert.equal(await x.page.locator('.dev').isVisible(), false); await x.page.keyboard.press('Escape');
    const s = await x.now(); assert.equal(s.h2, 'Go play'); assert.equal(s.cams, 1); await x.press('Map over'); await x.until('Nine more dots'); assert.equal(await x.page.locator('#dev').isDisabled(), false);
  },
  async 'a crashed reader says so and starts again, also before the second check'() {
    const x = await open(); await x.page.click('#start'); await x.until('You look good'); await x.page.evaluate(() => __break()); await x.until('The eye reader stopped'); assert.match((await x.now()).sign, /^Camera on/); await x.press('Start it again'); await x.until('You look good');
    await x.page.click('#stop'); await filming(x); await x.press('Map over'); await x.until('Nine more dots'); await x.page.evaluate(() => __break()); await x.until('The eye reader stopped'); await x.press('Start it again'); await x.until('Nine more dots'); await x.press('Go'); await x.until('Where your eyes went'); assert.equal((await x.now()).maps, 1);
  },
  async 'a map that cannot be saved keeps its film'() {
    const x = await open(); await filming(x); await x.page.evaluate(() => { const put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (...a) { if (this.name === 'eyes' && !window.room) throw new DOMException('full', 'QuotaExceededError'); return put.apply(this, a); }; });
    await x.press('Map over'); await x.press('Go'); await x.until('That did not work'); let s = await x.now(); assert.equal(s.maps, 0); assert.deepEqual(s.films, [[true, true]]);
    await x.page.evaluate(() => { window.room = true; }); await x.press('Try again'); await x.until('Where your eyes went'); s = await x.now(); assert.equal(s.maps, 1); assert.deepEqual(s.films, [[false, true]]);
  },
  async 'the screen size and dots are there on the next visit, on the same monitor'() {
    const x = await open(); await x.page.click('#start'); await x.press('Next'); await x.press('Next'); await x.press('Go'); await x.press('See it live'); await x.page.click('#stop'); await x.page.reload(); await x.page.waitForTimeout(500); await x.page.click('#start');
    await x.page.locator('#view').getByRole('button', { name: 'Quick check' }).waitFor();
  }
};
for (const [name, run] of Object.entries(cases)) { if (only && !name.includes(only)) continue; try { await run(); console.log('ok  ', name); } catch (e) { console.log('FAIL', name, '\n    ', e.message.slice(0, 500)); process.exitCode = 1; } }
await browser.close(); server.close();
