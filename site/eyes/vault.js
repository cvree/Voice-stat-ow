// Where a map waits while it is being recorded. Every few seconds is its own small file on this device, so a long map never
// sits in memory and a crash loses only the last piece. Files in the browser's private folder, or IndexedDB without one.
const FOLDER = 'eyes-maps';

async function folder(make) { const root = await navigator.storage.getDirectory(); return root.getDirectoryHandle(FOLDER, { create: make }); }
async function files() {
  const top = await folder(true);
  if (!('createWritable' in FileSystemFileHandle.prototype)) throw new Error('read only');
  const at = (id, create = true) => top.getDirectoryHandle(id, { create });
  return {
    async add(id, name, data) { const w = await (await (await at(id)).getFileHandle(name, { create: true })).createWritable(); await w.write(data); await w.close(); },
    async read(id) { const out = {}; try { for await (const [name, h] of (await at(id, false)).entries()) if (h.kind === 'file') out[name] = await h.getFile(); } catch (e) { if (e.name !== 'NotFoundError') throw e; } return out; },
    async ids() { const out = []; for await (const [name, h] of top.entries()) if (h.kind === 'directory') out.push(name); return out; },
    async drop(id, part) {
      if (!part) return top.removeEntry(id, { recursive: true }).catch(gone);
      const d = await at(id, false).catch(gone); if (!d) return;
      const names = []; for await (const name of d.keys()) if (name.startsWith(part)) names.push(name);
      for (const name of names) await d.removeEntry(name).catch(gone);
    }
  };
}
const gone = e => { if (e.name !== 'NotFoundError') throw e; };

function table() {
  const db = new Promise((ok, no) => { const r = indexedDB.open('voice-stat-eyes-maps', 1); r.onupgradeneeded = () => r.result.createObjectStore('parts'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const run = async (mode, work) => { const t = (await db).transaction('parts', mode), r = work(t.objectStore('parts')); return new Promise((ok, no) => { t.oncomplete = () => ok(r?.result); t.onerror = t.onabort = () => no(t.error); }); };
  const span = (id, part = '') => IDBKeyRange.bound(`${id}/${part}`, `${id}/${part}\uffff`);
  return {
    add: (id, name, data) => run('readwrite', s => s.put(data instanceof Blob ? data : new Blob([data]), `${id}/${name}`)),
    async read(id) { const [keys, values] = await Promise.all([run('readonly', s => s.getAllKeys(span(id))), run('readonly', s => s.getAll(span(id)))]); return Object.fromEntries(keys.map((k, i) => [k.slice(id.length + 1), values[i]])); },
    async ids() { return [...new Set((await run('readonly', s => s.getAllKeys())).map(k => k.split('/')[0]))]; },
    drop: (id, part) => run('readwrite', s => s.delete(span(id, part)))
  };
}

let chosen;
const store = () => chosen ||= files().catch(() => table());

export const vault = {
  async note(id, meta) { await (await store()).add(id, 'about.json', JSON.stringify(meta)); },
  async part(id, kind, n, blob) { await (await store()).add(id, `${kind}-${String(n).padStart(5, '0')}`, blob); },
  /** All pieces of one recording as one file. The browser reads it from disk as it plays. */
  async film(id, kind, type) { const all = await (await store()).read(id), parts = Object.keys(all).filter(n => n.startsWith(`${kind}-`)).sort().map(n => all[n]); return parts.length ? new Blob(parts, { type: type || 'video/webm' }) : null; },
  async list() {
    const s = await store(), out = [];
    for (const id of await s.ids()) {
      const all = await s.read(id), names = Object.keys(all); let about = null;
      try { about = JSON.parse(await all['about.json'].text()); } catch { /* cut off before the first note */ }
      out.push({ id, about, cam: names.filter(n => n.startsWith('cam-')).length, game: names.filter(n => n.startsWith('game-')).length, bytes: names.reduce((n, k) => n + all[k].size, 0) });
    }
    return out;
  },
  async drop(id, kind) { await (await store()).drop(id, kind && `${kind}-`); }
};

/** Records a stream straight into the vault. stop() resolves when the last piece is safe. */
export function film(stream, { id, kind, bits, onFail }) {
  const type = ['video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find(t => MediaRecorder.isTypeSupported(t));
  const r = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: bits });
  let n = 0, line = Promise.resolve(), bytes = 0, failed = null;
  const started = new Promise((ok, no) => { r.onstart = () => ok(performance.now()); r.onerror = e => { failed = e.error || e; no(failed); onFail?.(failed); }; });
  started.catch(() => {});
  r.ondataavailable = e => { if (!e.data.size) return; const i = n++; bytes += e.data.size; line = line.then(() => failed || vault.part(id, kind, i, e.data)).catch(error => { if (!failed) { failed = error; onFail?.(error); } }); };
  const ended = new Promise(ok => { r.onstop = ok; });
  r.start(4000);
  return { type: type || r.mimeType, started, get bytes() { return bytes; }, async stop() { if (r.state !== 'inactive') r.stop(); await ended; await line; if (failed) throw failed; } };
}
