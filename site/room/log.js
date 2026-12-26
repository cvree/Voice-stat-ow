// ScrimTime Workshop log reader.
// Row rules follow Parsertime's parseLogText (MIT, copyright 2024 lux.dev, github.com/luxdotdev/parsertime):
// coordinates keep their commas, a censored "****" event is a kill, and other starred fields are blanked.
export const FIGHT_GAP = 15;

export function splitFields(line) {
  const out = [];
  let field = '', depth = 0;
  for (const ch of line) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth <= 0) { out.push(field); field = ''; } else field += ch;
  }
  out.push(field);
  return out;
}

const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

function shape(f) {
  const who = i => ({ team: f[i], player: f[i + 1], hero: f[i + 2] });
  const t = num(f[1]);
  switch (f[0]) {
    case 'match_start': return { map: f[2], mode: f[3], teams: [f[4], f[5]] };
    case 'round_start': return { round: num(f[2]), score: [num(f[4]), num(f[5])] };
    case 'round_end': return { round: num(f[2]), score: [num(f[4]), num(f[5])] };
    case 'match_end': return { round: num(f[2]), score: [num(f[3]), num(f[4])] };
    case 'hero_spawn': return who(2);
    case 'hero_swap': return { ...who(2), from: f[5] };
    case 'objective_captured': return { round: num(f[2]), team: f[3] };
    case 'ultimate_charged': case 'ultimate_start': case 'ultimate_end':
      return { ...who(2), copied: Boolean(f[5] && f[5] !== '0') };
    case 'kill': {
      const victim = who(5);
      return { ...(f[2] === 'All Teams' ? victim : who(2)), victim, ability: f[8] };
    }
    case 'mercy_rez': return f.slice(1, 8).some(v => !v) ? null : { ...who(2), victim: who(5) };
    case 'damage': case 'healing': return { ...who(2), victim: who(5), amount: num(f[9]) };
    case 'player_stat': return { round: num(f[2]), ...who(3), taken: num(f[15]) };
    default: return Number.isFinite(t) ? {} : null;
  }
}

export function parseLog(text, filename = '') {
  const events = [];
  for (const raw of String(text).replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const m = raw.match(/^\[(\d+):(\d+):(\d+)\]\s*,?(.*)$/);
    if (!m) continue;
    const f = splitFields(m[4]).map((v, i) => i === 0 && v === '****' ? 'kill' : v.includes('*') ? '0' : v);
    const body = shape(f);
    if (body) events.push({ type: f[0], t: num(f[1]), wall: num(m[1]) * 3600 + num(m[2]) * 60 + num(m[3]), ...body });
  }
  const start = events.find(e => e.type === 'match_start');
  if (!start) throw new Error('This file has no match_start line, so it is not a ScrimTime log.');
  const clock = buildClock(events);
  for (const e of events) e.at = clock.toWall(e.t, e.segment);

  const players = new Map();
  for (const e of events) {
    if (e.type !== 'hero_spawn' && e.type !== 'hero_swap') continue;
    const p = players.get(e.player) || { name: e.player, team: e.team, heroes: [] };
    p.heroes.push({ at: e.at, t: e.t, hero: e.hero });
    players.set(e.player, p);
  }
  // Someone who joined before logging began still shows up in later rows.
  for (const e of events) if (e.player && e.hero && e.team !== 'All Teams' && !players.has(e.player)) {
    players.set(e.player, { name: e.player, team: e.team, heroes: [{ at: 0, t: 0, hero: e.hero }] });
  }
  const last = events[events.length - 1];
  const finish = events.findLast(e => e.type === 'match_end') || events.findLast(e => e.type === 'round_end');
  const log = {
    filename, map: start.map, mode: start.mode, teams: start.teams, events, clock,
    players: [...players.values()], end: last.at, score: finish?.score || null,
    rounds: events.filter(e => e.type === 'round_start').map(e => ({ round: e.round, at: e.at, t: e.t })),
    hasDamage: events.some(e => e.type === 'damage' || e.type === 'healing')
  };
  log.fights = findFights(log);
  return log;
}

// The bracket clock runs in real time but only to the second. match_time is exact but stops between rounds.
// Inside one unbroken stretch, real time = match_time + a constant, and every row narrows that constant.
function buildClock(events) {
  const segments = [];
  let seg = null;
  for (const e of events) {
    const d = e.wall - e.t;
    if (!seg || d > seg.hi + 1.5 || d < seg.lo - 1.5) {
      seg = { lo: d, hi: d, t0: e.t, t1: e.t, n: 0 };
      segments.push(seg);
    }
    seg.lo = Math.min(seg.lo, d); seg.hi = Math.max(seg.hi, d);
    seg.t1 = Math.max(seg.t1, e.t); seg.n++;
    e.segment = segments.length - 1;
  }
  for (const s of segments) {
    s.offset = (s.hi + s.lo + 1) / 2;
    s.at0 = s.t0 + s.offset; s.at1 = s.t1 + s.offset;
  }
  return {
    segments,
    toWall: (t, i) => t + segments[i].offset,
    toGame(at) {
      let best = segments[0].t0;
      for (const s of segments) {
        if (at < s.at0) break;
        best = Math.min(at - s.offset, s.t1);
      }
      return Math.max(0, best);
    }
  };
}

export function heroAt(log, player, at) {
  const p = log.players.find(x => x.name === player);
  if (!p) return null;
  let hero = p.heroes[0]?.hero || null;
  for (const h of p.heroes) if (h.at <= at) hero = h.hero;
  return hero;
}

// Same grouping as Parsertime: kills up to 15 seconds apart are one fight, so fight 4 here is fight 4 there.
export function findFights(log) {
  const fights = [];
  let fight = null;
  for (const e of log.events) {
    if (e.type !== 'kill' && e.type !== 'mercy_rez') continue;
    if (!fight || e.t - fight.t1 > FIGHT_GAP) {
      fight = { number: fights.length + 1, t0: e.t, t1: e.t, start: e.at, end: e.at, kills: [], rezzes: [] };
      fights.push(fight);
    }
    fight.t1 = e.t; fight.end = e.at;
    (e.type === 'kill' ? fight.kills : fight.rezzes).push(e);
  }
  fights.forEach((f, i) => {
    f.setupStart = i ? fights[i - 1].end : 0;
    f.round = log.rounds.findLast(r => r.at <= f.start)?.round || 1;
    f.deaths = Object.fromEntries(log.teams.map(team => [team,
      f.kills.filter(k => k.victim.team === team).length - f.rezzes.filter(r => r.victim.team === team).length]));
    const [a, b] = log.teams;
    f.winner = f.deaths[a] === f.deaths[b] ? null : f.deaths[a] < f.deaths[b] ? a : b;
  });
  return fights;
}
