// Packs Fight Room into one HTML file that opens without a server.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const room = resolve(dirname(fileURLToPath(import.meta.url)), '../site/room');
const out = resolve(process.argv[2] || resolve(room, '../../../deliverables/fight-room.html'));
const read = name => readFile(resolve(room, name), 'utf8');
const names = ['log', 'charge', 'words', 'calls', 'import', 'grade', 'demo', 'room'];
// Each module keeps its own scope; exports are handed on through one object.
const modules = await Promise.all(names.map(async name => {
  const exported = [];
  const body = (await read(`${name}.js`))
    .replace(/^import \{([^}]+)\} from '\.\/([a-z]+)\.js';$/gm, (_, list, from) => `const {${list}} = $m.${from};`)
    .replace(/^export (function|const) (\w+)/gm, (_, kind, id) => { exported.push(id); return `${kind} ${id}`; });
  return `$m.${name} = (() => {\n${body}\nreturn { ${exported.join(', ')} };\n})();`;
}));
const mark = Buffer.from(await read('../assets/mark.svg')).toString('base64');
const html = (await read('index.html'))
  .replace(/<link rel="stylesheet"[^>]+>/, () => '<style>PLACEHOLDER</style>').replace('PLACEHOLDER', await read('room.css'))
  .replace(/\s*<script type="module"[^>]+><\/script>/, '')
  .replaceAll('../assets/mark.svg', `data:image/svg+xml;base64,${mark}`)
  .replace('<a class="home" href="../" aria-label="Voice Stat - OW home">', '<a class="home" href="#main">')
  .replace('</body>', () => `<script type="module">\nconst $m = {};\n${modules.join('\n').replaceAll('</script', '<\\/script')}\n</script>\n</body>`);
await mkdir(dirname(out), { recursive: true });
await writeFile(out, html);
console.log(`Fight Room in one file: ${out}`);
