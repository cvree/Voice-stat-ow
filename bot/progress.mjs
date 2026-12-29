// What is happening to one scrim right now, for the Live page and the Discord message.
// Stages: recording, waiting, model, voices, writing, ready, failed.
const QUIET = 0.6; // A shorter gap than this is the same piece of talking.
const EVERY = 400;

export class Progress {
  constructor({ id, channel = '', startedAt, names = [], stage = 'waiting', now = Date.now }) {
    Object.assign(this, { id, channel, startedAt, stage, now });
    this.people = names.map(blank);
    this.lines = [];
    this.model = null; this.turn = null; this.length = 0; this.percent = 0; this.logs = 0; this.error = '';
    this.gone = new Set(); // Names of people who took their voice back.
    this.watchers = new Set(); this.wakers = new Set();
    this.kept = []; // Lines from maps that were written down earlier.
    this.since = now(); this.writingSince = null; this.timer = null;
  }
  person(name) {
    let p = this.people.find(p => p.name === name);
    if (!p) this.people.push(p = blank(name));
    return p;
  }

  // Recording: what each player's file has heard so far. The clock is seconds into the recording.
  hear(tracks, clock) {
    this.length = clock;
    this.people = tracks.map(({ name, track }) => Object.assign(this.person(name), {
      blocks: track.voice, talking: track.voice.length > 0 && clock - track.voice.at(-1)[1] < QUIET, packets: track.packets, lost: track.lost
    }));
    this.changed();
  }
  // Someone who agreed and never spoke has nothing to write down.
  stop(names) { this.people = this.people.filter(p => names.includes(p.name)); for (const p of this.people) p.talking = false; this.go('waiting'); }
  go(stage) {
    if (this.stage !== stage) { this.stage = stage; this.since = this.now(); }
    this.changed(true);
  }

  // Maps that were coached during the scrim are written already.
  keep(lines) {
    this.kept = lines;
    this.lines = [...lines];
    for (const p of this.people) p.lines = 0;
    for (const l of lines) this.person(l.who).lines++;
    for (const p of this.people) if (p.lines) Object.assign(p, { blocks: this.before(p.name), at: this.before(p.name).at(-1)[1], found: true });
    this.changed(true);
  }
  before(name) { return this.kept.filter(l => l.who === name).map(l => [l.start, l.end]); }

  // One event from tools/transcribe.py --progress.
  apply(e) {
    const gone = this.gone.has(e.who);
    if (gone && (e.type === 'voice' || e.type === 'line')) return;
    if (e.type === 'model') { this.model = { name: e.name, state: e.state, done: e.done || 0, total: e.total || 0, device: e.device || this.model?.device || '' }; this.go('model'); }
    else if (e.type === 'listen') { this.turn = gone ? null : e.who; this.go('voices'); }
    else if (e.type === 'voice') {
      Object.assign(this.person(e.who), { blocks: [...this.before(e.who), ...e.blocks], at: this.before(e.who).at(-1)?.[1] || 0, found: true, finished: !e.blocks.length });
      this.length = Math.max(this.length, e.length);
      this.changed();
    }
    else if (e.type === 'turn') { this.turn = gone ? null : e.who; this.writingSince ??= this.now(); this.go('writing'); }
    else if (e.type === 'line') {
      const line = { who: e.who, start: e.start, end: e.end, text: e.text };
      this.person(e.who).lines++;
      this.lines.push(line);
      this.send('line', line);
    }
    else if (e.type === 'read') {
      const p = this.people.find(p => p.name === e.who);
      if (p) { if (e.at === null) p.finished = true; else p.at = e.at; }
      this.percent = e.percent;
      this.changed();
    }
    else if (e.type === 'restart') {
      this.lines = [...this.kept]; this.percent = 0; this.writingSince = null;
      for (const p of this.people) Object.assign(p, { at: 0, lines: this.before(p.name).length, found: false, finished: false });
      this.send('all', this.all());
    }
  }
  ready(logs) { this.logs = logs; this.percent = 100; this.turn = null; for (const p of this.people) p.finished = true; this.go('ready'); }
  fail(error) { this.error = error; this.turn = null; this.go('failed'); }
  // Someone took their voice back.
  drop(name) {
    this.gone.add(name);
    this.people = this.people.filter(p => p.name !== name);
    this.lines = this.lines.filter(l => l.who !== name);
    this.kept = this.kept.filter(l => l.who !== name);
    if (this.turn === name) this.turn = null;
    this.send('all', this.all());
  }

  // Seconds left, measured from how fast this computer has gone so far. Null until that means something.
  left() {
    if (this.stage !== 'writing' || this.writingSince === null || this.percent < 10) return null;
    const spent = (this.now() - this.writingSince) / 1000;
    return spent < 5 ? null : Math.round(spent * (100 - this.percent) / this.percent);
  }
  state() {
    const { id, channel, startedAt, stage, model, turn, length, percent, logs, error } = this;
    return { id, channel, startedAt, stage, model, turn, length, percent, logs, error, left: this.left(), spent: Math.round((this.now() - this.since) / 1000), people: this.people };
  }
  all() { return { ...this.state(), lines: this.lines }; }

  // Lines go out at once. Everything else is sent at most a few times a second.
  changed(atOnce = false) {
    if (atOnce) { clearTimeout(this.timer); this.timer = null; this.send('state', this.state()); return; }
    this.timer ??= setTimeout(() => { this.timer = null; this.send('state', this.state()); }, EVERY);
  }
  send(type, data) {
    for (const watcher of this.watchers) watcher(type, data);
    for (const wake of this.wakers) wake();
  }
  watch(fn) { this.watchers.add(fn); return () => this.watchers.delete(fn); }
}
const blank = name => ({ name, blocks: [], at: 0, lines: 0, talking: false, found: false, finished: false, packets: 0, lost: 0 });

// A scrim that was finished earlier, so its Live page still opens.
export function finished(session, comms, logs) {
  const p = new Progress({ id: session.id, channel: session.channel, startedAt: session.startedAt });
  for (const s of comms?.speakers || []) {
    const blocks = s.segments.map(x => [x.start, x.end]);
    Object.assign(p.person(s.name), { blocks, found: true, lines: s.segments.length });
    p.length = Math.max(p.length, ...blocks.slice(-1).map(b => b[1] + 5));
    p.lines.push(...s.segments.map(x => ({ who: s.name, start: x.start, end: x.end, text: x.text })));
  }
  p.ready(logs);
  return p;
}

/* ---------- The Discord message ---------- */
export const clock = s => { s = Math.max(0, Math.floor(s)); const m = Math.floor(s / 60) % 60, h = Math.floor(s / 3600); return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`; };
export const leftText = s => s === null ? '' : s < 50 ? 'under a minute left' : `about ${Math.round(s / 60) || 1} min left`;
const talked = p => p.blocks.reduce((n, [a, b]) => n + b - a, 0);
const written = p => p.finished ? 1 : p.blocks.length ? p.blocks.reduce((n, [a, b]) => n + Math.max(0, Math.min(b, p.at) - a), 0) / talked(p) : 0;
const bar = (share, size = 10) => '▰'.repeat(Math.round(share * size)) + '▱'.repeat(size - Math.round(share * size));
// Inside a code block only a backtick can break out.
const label = (name, width) => [...name.replace(/`/g, "'")].slice(0, width).join('').padEnd(width);
const table = rows => rows.length ? `\n\`\`\`\n${rows.join('\n')}\n\`\`\`` : '';

export function recordingText(p) {
  const width = Math.min(12, Math.max(4, ...p.people.map(x => x.name.length)));
  return table(p.people.slice(0, 20).map(x => {
    const broken = x.lost > 50 && x.lost > .02 * (x.packets + x.lost);
    return `${label(x.name, width)} ${broken ? 'sound is breaking up' : x.blocks.length ? `talked ${clock(talked(x))}` : 'nothing heard yet'}`;
  }));
}
export function writingText(p, { lines = false, plain = s => s } = {}) {
  const width = Math.min(12, Math.max(4, ...p.people.map(x => x.name.length)));
  if (p.stage === 'waiting') return '**Transcript** is next in line.';
  if (p.stage === 'model') {
    const m = p.model, mb = n => Math.round(n / 1e6);
    return m.state === 'download' ? `**Downloading the speech model.** This happens once.\n${m.total ? `${bar(m.done / m.total, 16)} ${mb(m.done)} of ${mb(m.total)} MB` : `${mb(m.done)} MB so far`}` : '**Starting the speech model.**';
  }
  if (p.stage === 'voices') return `**Finding who talked when.** ${p.people.filter(x => x.found).length} of ${p.people.length} players.`;
  if (p.stage === 'failed') return '**The transcript stopped.**';
  const head = p.stage === 'ready' ? `**Transcript written.** ${p.lines.length} lines.` : `**Writing the transcript: ${p.percent}%**${p.left() === null ? '' : `, ${leftText(p.left())}`}`;
  const rows = p.people.slice(0, 20).map(x => `${label(x.name, width)} ${bar(written(x))} ${x.lines} ${x.lines === 1 ? 'line' : 'lines'}`);
  const latest = lines && p.stage === 'writing' ? p.lines.slice(-3).map(l => `**${plain(l.who)}** ${plain(l.text)}`).join('\n').slice(0, 600) : '';
  return `${head}${table(rows)}${latest}`;
}

// Keeps one Discord message up to date. Discord limits edits, so it waits between them and skips edits that change nothing.
export function keepPosted(progress, edit, text, every = 5000) {
  let shown = null, timer = null, busy = Promise.resolve(), over = false;
  const push = () => { const now = text(); if (now === shown) return; shown = now; busy = busy.then(() => edit(now)).catch(() => {}); };
  const wake = () => { if (!over) timer ??= setTimeout(() => { timer = null; push(); }, every); };
  progress.wakers.add(wake);
  return async ({ last = true } = {}) => { over = true; clearTimeout(timer); progress.wakers.delete(wake); if (last) push(); await busy; };
}
