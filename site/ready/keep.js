// Every write of sleep and heart data goes through here, one after the other, so that Delete is never overtaken by an import or a strap.
import { beatsWithout, mergeBeats, mergeReady, withoutSource } from './nights.js';

export function keeper({ all, clear, get, put, remove }) {
  let last = Promise.resolve();
  const inTurn = work => { const mine = last.then(work); last = mine.catch(() => {}); return mine; };
  return {
    /** All of an import or none of it: when it is stopped or the browser is full, what was there before comes back. */
    add: ({ source, ready, beats }, signal) => inTurn(async () => {
      const undo = [];
      const change = async (kind, id, make) => { signal?.throwIfAborted(); const old = await get(kind, id); undo.push([kind, id, old]); await put(kind, make(old)); };
      try {
        for (const r of ready) await change('ready', r.id, old => mergeReady(old, r));
        for (const [day, points] of beats) await change('beats', day, old => mergeBeats(old, day, source, points));
        signal?.throwIfAborted();
      } catch (e) { for (const [kind, id, old] of undo.reverse()) await (old ? put(kind, old) : remove(kind, id)); throw e; }
      return { nights: ready.filter(r => r.sleep).length, days: ready.length, beats: beats.size };
    }),
    forget: source => inTurn(async () => {
      for (const [kind, without] of [['ready', withoutSource], ['beats', beatsWithout]]) for (const r of await all(kind)) {
        const left = without(r, source);
        if (!left) await remove(kind, r.id); else if (left.source !== r.source) await put(kind, left);
      }
    }),
    wipe: () => inTurn(async () => { await clear('ready'); await clear('beats'); await remove('settings', 'ready'); })
  };
}
