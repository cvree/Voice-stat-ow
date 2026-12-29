// Everything a player keeps lives here, in this browser on this device. Nothing in this file talks to the network.
// Kinds: comms (one record per map), eyes (one per recording), ready (one per day), beats (heart rate, one per day), settings.
export const KINDS = ['comms', 'eyes', 'ready', 'beats', 'settings'];

let opening;
function open() {
  return opening ||= new Promise((resolve, reject) => {
    const ask = indexedDB.open('voice-stat-player', 1);
    ask.onupgradeneeded = () => { for (const kind of KINDS) ask.result.createObjectStore(kind, { keyPath: 'id' }); };
    ask.onsuccess = () => { ask.result.onversionchange = () => { ask.result.close(); opening = null; }; resolve(ask.result); };
    ask.onerror = () => { opening = null; reject(ask.error); };
  });
}

async function run(kind, mode, work) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const change = db.transaction(kind, mode), ask = work(change.objectStore(kind));
    change.oncomplete = () => resolve(ask?.result);
    change.onerror = change.onabort = () => reject(change.error);
  });
}

// Every record needs an id. Saving the same id again replaces it.
export const put = (kind, record) => run(kind, 'readwrite', s => s.put(record));
export const get = (kind, id) => run(kind, 'readonly', s => s.get(id));
export const all = kind => run(kind, 'readonly', s => s.getAll());
export const remove = (kind, id) => run(kind, 'readwrite', s => s.delete(id));
export const clear = kind => run(kind, 'readwrite', s => s.clear());
export async function clearAll() { for (const kind of KINDS) await clear(kind); }
