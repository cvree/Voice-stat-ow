// Plays a made-up scrim through the same steps the bot sends, sped up. It is the scrim Fight Room opens with.
import { demoSegments } from '../room/demo.js';

export function sample(send, wait = (fn, ms) => setTimeout(fn, ms)) {
  const all = demoSegments().map(s => ({ who: s.speaker, start: s.start, end: s.end, text: s.text }));
  const first = Math.min(...all.map(l => l.start)) - 6; // Skip the quiet before the map.
  for (const l of all) { l.start -= first; l.end -= first; }
  const length = Math.max(...all.map(l => l.end)) + 5, names = [...new Set(all.map(l => l.who))];
  const people = names.map(name => ({ name, blocks: [], at: 0, lines: 0, talking: false, found: false, finished: false, packets: 0, lost: 0 }));
  const state = { stage: 'recording', model: null, turn: null, length: 0, percent: 0, logs: 1, error: '', left: null, people };
  const blocksOf = (name, until) => all.filter(l => l.who === name && l.start < until).map(l => [l.start, Math.min(l.end, until)]);
  let over = false, timer = null;
  const pause = ms => new Promise(done => { timer = wait(done, ms); });
  const show = () => { if (!over) send('state', { ...state, people: people.map(p => ({ ...p })) }); };

  (async () => {
    send('all', { ...state, people: people.map(p => ({ ...p })), lines: [] });
    for (let i = 1; i <= 60 && !over; i++) {
      await pause(100);
      state.length = length * i / 60;
      for (const p of people) { p.blocks = blocksOf(p.name, state.length); p.talking = p.blocks.length > 0 && state.length - p.blocks.at(-1)[1] < 2; }
      show();
    }
    for (const p of people) p.talking = false;
    Object.assign(state, { stage: 'model', model: { name: 'small', state: 'load', done: 0, total: 0, device: 'cpu' } }); show();
    await pause(1300);
    state.stage = 'voices';
    for (const p of people) { if (over) return; state.turn = p.name; show(); await pause(350); p.found = true; show(); }
    state.stage = 'writing';
    const total = all.reduce((n, l) => n + l.end - l.start, 0), began = 30;
    let done = 0;
    // Like the real thing: the player furthest behind goes next, a few lines at a time.
    const todo = new Map(names.map(n => [n, all.filter(l => l.who === n)]));
    while ([...todo.values()].some(l => l.length)) {
      const p = people.filter(x => todo.get(x.name).length).sort((a, b) => a.at - b.at)[0], piece = todo.get(p.name).splice(0, 3);
      state.turn = p.name; show();
      await pause(850);
      if (over) return;
      for (const l of piece) { send('line', l); p.lines++; done += l.end - l.start; }
      p.at = piece.at(-1).end; p.finished = !todo.get(p.name).length;
      state.percent = Math.floor(100 * done / total); state.left = state.percent < 10 ? null : Math.round(began * (1 - done / total));
      show();
    }
    await pause(900);
    Object.assign(state, { stage: 'ready', turn: null, percent: 100 }); show();
  })();
  return () => { over = true; clearTimeout(timer); };
}
