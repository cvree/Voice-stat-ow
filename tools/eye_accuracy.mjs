// How far off is the eye tracker? Calibrates on a few pictures with known gaze points and tests on others, with the site's own code.
//   node tools/eye_accuracy.mjs <faces.jsonl> [--only text] [--width cm] [--height cm] [--away cm] [--runs n]
// Each line of the file: {"x":0..1,"y":0..1 (screen fractions, y down),"id":"...","w":640,"h":480,"L":[478*3 landmarks],"M":[16],"R":[48*28 grey],"G":[48*28 grey]}.
// The pictures and that file stay out of this repository.
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { fit, predict, check, featuresOf, ZONES, zoneAt } from '../site/eyes/gaze.js';

const args = process.argv.slice(2), file = args.shift(), opt = (k, d) => { const i = args.indexOf('--' + k); return i < 0 ? d : args[i + 1]; };
if (!file) { console.error('Give the file of faces.'); process.exit(1); }
const only = opt('only', ''), width = +opt('width', 81.67), height = +opt('height', 38.33), away = +opt('away', 63), runs = +opt('runs', 20), aspect = width / height;
let seed = 1; const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const shuffled = list => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

const faces = [];
for await (const line of createInterface({ input: createReadStream(file) })) {
  const r = JSON.parse(line); if (!r.L || !r.id.includes(only)) continue;
  const landmarks = []; for (let i = 0; i < 478; i++) landmarks.push({ x: r.L[i * 3], y: r.L[i * 3 + 1], z: r.L[i * 3 + 2] });
  const all = featuresOf({ landmarks, matrix: r.M, pixels: [r.R, r.G], width: r.w, height: r.h }), plain = featuresOf({ landmarks, matrix: r.M, width: r.w, height: r.h });
  faces.push({ x: r.x, y: r.y, sets: { 'face model only': plain.slice(2, 6), 'iris found in the picture': all.slice(2, 6), 'with geometry': all.slice(0, 15), 'everything (the site)': all } });
}
const GRID = [[0.5, 0.5]]; for (const y of [0.08, 0.5, 0.92]) for (const x of [0.05, 0.35, 0.65, 0.95]) GRID.push([x, y]);
const from = (list, x, y) => list.map(f => [Math.hypot(f.x - x, (f.y - y) / aspect), f]).sort((a, b) => a[0] - b[0]);
console.log(`${faces.length} faces, ${runs} random calibrations`);
for (const extra of [0, 40]) for (const name of Object.keys(faces[0].sets)) {
  seed = 7; const errors = [], zone = { n: 0, hit: 0 }, hud = { n: 0, hit: 0 }, means = [];
  for (let k = 0; k < runs; k++) {
    const used = new Set();
    for (const [x, y] of GRID) used.add(from(faces, x, y).filter(([, f]) => !used.has(f)).slice(0, 12)[Math.floor(rand() * 12)][1]);
    const rest = shuffled(faces.filter(f => !used.has(f))), as = f => ({ x: f.x, y: f.y, features: f.sets[name] });
    const model = fit([...used, ...rest.slice(0, extra)].map(as)), test = rest.slice(extra, extra + 300);
    const c = check(model, test.map(as), { aspect }); means.push(c.mean); errors.push(...c.points.map(p => p.error));
    for (const f of test) { const real = zoneAt(f.x, f.y); if (!real) continue; const p = predict(model, f.sets[name]), said = zoneAt(p.x, p.y, ZONES, 0.05); zone.n++; if (said === real) zone.hit++; if (real !== 'middle') { hud.n++; if (said === real) hud.hit++; } }
  }
  errors.sort((a, b) => a - b); const m = errors.reduce((a, b) => a + b, 0) / errors.length, q = p => errors[Math.floor(p * errors.length)];
  const degrees = v => Math.atan(v * width / away) * 180 / Math.PI;
  console.log(`${extra ? '13 dots + 40 moving' : '13 dots            '}  ${name.padEnd(26)} mean ${(m * 100).toFixed(1)}% of width = ${(m * width).toFixed(1)} cm = ${degrees(m).toFixed(1)} deg, middle ${(q(0.5) * 100).toFixed(1)}%, 9 in 10 under ${(q(0.9) * 100).toFixed(1)}%, right zone ${(100 * zone.hit / zone.n).toFixed(0)}%, HUD zones ${(100 * hud.hit / hud.n).toFixed(0)}% of ${hud.n}`);
}
