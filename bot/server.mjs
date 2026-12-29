// Serves Fight Room and the recorded sessions from this computer. Every private address needs the key.
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { isIP } from 'node:net';
import { networkInterfaces } from 'node:os';
import { basename, extname, resolve, sep } from 'node:path';
import { finished } from './progress.mjs';

const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ogg': 'audio/ogg', '.txt': 'text/plain; charset=utf-8' };

export function homeAddress() {
  const all = Object.values(networkInterfaces()).flat().filter(a => a.family === 'IPv4' && !a.internal).map(a => a.address);
  return all.find(a => a.startsWith('192.168.')) || all.find(a => /^(10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a)) || null;
}

function sendFile(req, res, path) {
  const size = statSync(path).size, headers = { 'Content-Type': TYPES[extname(path).toLowerCase()] || 'application/octet-stream', 'Accept-Ranges': 'bytes' };
  // Browsers seek inside a recording by asking for part of it.
  const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
  let start = 0, end = size - 1;
  if (range) {
    start = Number(range[1]); end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start > end) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); res.end(); return; }
    headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  }
  res.writeHead(range ? 206 : 200, { ...headers, 'Content-Length': Math.max(0, end - start + 1) });
  if (req.method === 'HEAD' || !size) { res.end(); return; }
  createReadStream(path, { start, end }).on('error', () => res.destroy()).pipe(res);
}

export function sessionView(store, session) {
  const base = `../bot/${store.key}/${session.id}`, link = (kind, name) => `${base}/${kind}/${encodeURIComponent(name)}`;
  const files = store.logs(session).map(p => ({ name: basename(p), url: link('log', basename(p)) }));
  if (existsSync(store.path(session.id, 'comms.json'))) files.push({ name: 'comms.json', url: `${base}/comms.json` });
  const audio = session.tracks.filter(t => existsSync(store.path(session.id, t.file))).map(t => ({ name: t.name, url: link('voice', t.file) }));
  const sessions = store.list().filter(s => s.state === 'ready').map(s => ({ id: s.id, startedAt: s.startedAt }));
  const coach = (session.maps || []).filter(m => existsSync(store.path(session.id, `coach-${m.n}.json`))).map(({ n }) => {
    const made = end => existsSync(store.path(session.id, `coach-${n}.${end}`)) ? link('coach', `${n}.${end}`) : null;
    return { n, map: store.report(session.id, n)?.map || '', json: made('json'), audio: made('ogg'), times: made('times.json') };
  });
  return { id: session.id, state: session.state, files, audio, coach, sessions };
}

// Keeps the page's connection open and sends every change down it.
function sendLive(req, res, progress) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
  const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
  send('all', progress.all());
  const leave = progress.watch(send), beat = setInterval(() => send('beat', 0), 10_000);
  res.on('close', () => { leave(); clearInterval(beat); });
}

export function serve({ store, site, port, homeNetwork, live = new Map() }) {
  const root = resolve(site);
  const server = createServer((req, res) => {
    const end = code => { res.writeHead(code, { 'Content-Type': 'text/plain' }); res.end(code === 404 ? 'Not found' : 'Not allowed'); };
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    try {
      // A web page elsewhere can point its own domain at this computer. Only plain addresses are answered.
      const host = (req.headers.host || '').replace(/:\d+$/, '');
      if (host !== 'localhost' && !isIP(host)) return end(403);
      if (req.method !== 'GET' && req.method !== 'HEAD') return end(405);
      const parts = new URL(req.url, 'http://localhost').pathname.split('/').slice(1).map(decodeURIComponent);
      if (parts[0] === 'bot') {
        const [, key, id, kind, name] = parts;
        if (key !== store.key) return end(404);
        const session = id === 'latest' ? store.list().find(s => s.state === 'ready') : store.get(id);
        if (!session) return end(404);
        if (!kind) { res.writeHead(200, { 'Content-Type': TYPES['.json'] }); res.end(JSON.stringify(sessionView(store, session))); return; }
        if (kind === 'live') {
          const progress = live.get(session.id) || (session.state === 'ready' && finished(session, store.transcript(session.id), store.logs(session).length));
          return progress ? sendLive(req, res, progress) : end(404);
        }
        const path = kind === 'comms.json' ? store.path(session.id, 'comms.json')
          : kind === 'voice' ? session.tracks.some(t => t.file === name) && store.path(session.id, name)
          : kind === 'coach' ? /^\d+\.(json|ogg|times\.json)$/.test(name) && store.path(session.id, `coach-${name}`)
          : kind === 'log' ? store.log(session, name) : null;
        return path && existsSync(path) ? sendFile(req, res, path) : end(404);
      }
      let path = resolve(root, `./${parts.join('/')}`);
      if (path !== root && !path.startsWith(root + sep)) return end(404);
      if (existsSync(path) && statSync(path).isDirectory()) path = resolve(path, 'index.html');
      return existsSync(path) ? sendFile(req, res, path) : end(404);
    } catch { if (!res.headersSent) end(404); else res.destroy(); }
  });
  return new Promise((done, fail) => {
    server.once('error', fail);
    server.listen(port, homeNetwork ? '0.0.0.0' : '127.0.0.1', () => done(server));
  });
}

export const roomLink = (store, port, id, host = '127.0.0.1') => `http://${host}:${port}/room/#bot=${store.key}/${id}`;
export const livePage = (store, port, id, host = '127.0.0.1') => `http://${host}:${port}/live/#bot=${store.key}/${id}`;
export const coachPage = (store, port, id, n, host = '127.0.0.1') => `http://${host}:${port}/coach/#bot=${store.key}/${id}/${n}`;
