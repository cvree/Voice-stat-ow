// The coach. Takes one map of comms, with or without its ScrimTime log, and says what to keep, what to fix and what each player does next.
// Every number is a count of chances and hits. Nothing here grades a voice, a mood or a person.
import { heroAt } from '../room/log.js';
import { readCall } from '../room/calls.js';
import { review, ultLabel } from '../room/grade.js';
import { ROLE, ULT_NAME, buildWords, plain } from '../room/words.js';
import { readFight, tidy } from './fightcall.js';

export const RULES = { early: 3, warnFrom: 20, answer: 8, gap: 14, window: 10, clear: .7, least: 5, down: 10, noTime: 2 };
export const PARTS = { what: 'What', when: 'When', where: 'Where', if: 'What if' };

// Words that are an ultimate only when that hero is in the match.
const LOOSE = new Set(['window', 'sun', 'tree', 'cage', 'mines', 'walls', 'rush', 'fox', 'copy', 'ray', 'bomb', 'spree', 'surge', 'mines', 'ball', 'cat', 'queen', 'junk', 'ash', 'lu', 'cas', 'bob', 'tire', 'dragons', 'override', 'coal', 'hudson', 'demon', 'doom', 'echo', 'venture', 'weaver', 'soldier', 'ram']);
// The words right before an ultimate that make it the speaker's own. "I'm watching blade" does not.
const MINE = /\b(?:(?:my|i have|i've got|i'll use|i'll save|i'm (?:saving|using|popping|holding))(?: (?:a|the|no|my))?|i'm|i got) $/;
const THEIRS = /\b(they|their|they've|he|she|he's|she's|enemy|kill|focus|dive|shoot|start on|go on|has|dead|careful|watch)\b/, FRIEND = /^ (?:me|you|us|on (?:me|you|us))\b/;

const COMMON = /^(?:main|left|right|high|low|top|bottom|point|cart|choke|corner|side|flank|site|room|bridge|gate|play|fight|hold|take|push|kite|walk|back|swing|open|jump|dive|move|when|what|where|with|wait|then|they|their|just|this|that|have|call|first|next|last|good|nice|team|tank|support|heal|speed|start|stay|come|look|kill|focus|and|the|you|one|two|for|not|all|can|see|yes|now|get|let|lets|out|win|won)$/;
const share = l => l.length ? l.filter(Boolean).length / l.length : 0;
const round = x => Math.round(x * 100) / 100;
const list = a => a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`;

/* ---------- Without a log: who is playing what, and when the fights were ---------- */

export function hearHeroes(segments, words) {
  const seen = new Map(), mine = new Map(), foe = new Set(), ours = new Set();
  const lines = segments.map(s => ({ ...s, text: tidy(s.text) }));
  const add = (map, key, n = 1) => map.set(key, (map.get(key) || 0) + n);
  for (const pass of [0, 1]) for (const s of lines) for (const part of s.text.split(/[.;!?,]+/)) {
    const ults = [...part.matchAll(words.ultRe)], heroes = [...part.matchAll(words.heroRe)];
    for (const [hits, map, ult] of [[ults, words.ults, true], [heroes, words.heroes, false]]) for (const m of hits) {
      const hero = map.get(m[1]), own = ult && MINE.test(part.slice(0, m.index)), after = part.slice(m.index + m[0].length);
      // The first pass takes the words that can only mean one thing. The second takes the rest if that hero has come up.
      if (pass === 0 ? LOOSE.has(m[1]) && !own : !LOOSE.has(m[1]) || !seen.has(hero)) continue;
      add(seen, hero);
      if (own) { add(mine, `${s.speaker}\n${hero}`); ours.add(hero); }
      else if (ult && FRIEND.test(after) || /\b(?:our|heal|pocket) $/.test(part.slice(0, m.index))) ours.add(hero);
      else if (THEIRS.test(part)) foe.add(hero);
    }
  }
  const playing = {};
  for (const [key, n] of mine) { const [who, hero] = key.split('\n'); if (!playing[who] || n > playing[who].n) playing[who] = { hero, n }; }
  const all = [...seen.keys()], theirs = new Set(all.filter(h => !ours.has(h) || foe.has(h)));
  return { ours: new Set(all.filter(h => ours.has(h) || !foe.has(h))), theirs, foe: new Set([...foe].filter(h => !ours.has(h))), playing: Object.fromEntries(Object.entries(playing).map(([w, p]) => [w, p.hero])) };
}

// What the team says about a fight after it. A plain result beats a mood, and mixed moods are no result.
const WON = /\b(we won|we win|won (?:that|it|this|the fight))\b/, LOST = /\b(it's lost|its lost|we lost|lost (?:it|that|this|the fight)|fight's lost)\b/;
const GOOD = /\bnice\b(?! try)|\b(clean|good fight|good job|well played)\b/, BAD = /\b(reset|regroup|get out|all dead|don't stagger|back out)\b/;
function heardResult(lines) {
  const plain = lines.findLast(c => WON.test(c.said) || LOST.test(c.said));
  if (plain) return WON.test(plain.said);
  const good = lines.some(c => GOOD.test(c.said)), bad = lines.some(c => BAD.test(c.said) && !c.fight.if);
  return good === bad ? null : good;
}

// A fight sounds like short, quick calls. Kills and outcomes are only what the team said about them.
export function hearFights(calls) {
  const loud = calls.filter(c => {
    const words = c.said.split(' ').length;
    if (c.read.planning && words > 5 || words > 9) return false;
    return ['engage', 'target', 'reset', 'ult react', 'peel'].some(t => c.read.tags.has(t)) || c.read.dead.length || /\bi'm (?:dead|1|one|low)\b/.test(c.said);
  });
  const groups = [];
  for (const c of loud) {
    const last = groups.at(-1);
    if (last && c.start - last.end <= RULES.gap) { last.end = Math.max(last.end, c.end); last.calls.push(c); }
    else groups.push({ start: c.start, end: c.end, calls: [c] });
  }
  const fights = groups.filter(g => g.calls.length >= 3 || g.calls.length === 2 && g.calls.some(c => c.read.tags.has('engage') || c.read.tags.has('reset')));
  return fights.map((g, i) => {
    const next = fights[i + 1]?.start ?? Infinity;
    const after = calls.filter(c => c.start > g.start + 3 && c.start <= Math.min(g.end + 12, next - 1));
    return { number: i + 1, start: g.start, end: g.end, setupStart: i ? fights[i - 1].end : 0, won: heardResult(after) };
  });
}

/* ---------- Jobs ---------- */

const MOVES = { Reinhardt: 'swings', Winston: 'jumps', 'D.Va': 'flies in', Doomfist: 'jumps', 'Wrecking Ball': 'rolls in', Zarya: 'uses bubble', Orisa: 'spins in', Mauga: 'charges', Hazard: 'leaps', 'Junker Queen': 'shouts', Ramattra: 'goes Nemesis', Roadhog: 'hooks' };
// Short words players use on voice.
const CALLED = { Reinhardt: 'Rein', Cassidy: 'Cass', Brigitte: 'Brig', Kiriko: 'Kiri', Baptiste: 'Bap', Zenyatta: 'Zen', 'Wrecking Ball': 'Ball', 'Junker Queen': 'Queen', Ramattra: 'Ram', Sojourn: 'Soj', 'Soldier: 76': 'Soldier', Widowmaker: 'Widow', Symmetra: 'Sym', Lifeweaver: 'Weaver', Torbjörn: 'Torb', Roadhog: 'Hog', Doomfist: 'Doom', 'Jetpack Cat': 'Cat' };
const called = h => CALLED[h] || h, ultOf = (h, other = 'my ult') => ULT_NAME[h] && ULT_NAME[h] !== 'ult' ? ULT_NAME[h] : other;
const cap = s => s[0].toUpperCase() + s.slice(1);

function phrases(hero, theirs) {
  const foes = [...theirs], tank = foes.find(h => ROLE[h] === 'tank'), heal = foes.find(h => ROLE[h] === 'support');
  return { mine: hero ? ultOf(hero) : 'my ult', cue: tank ? `${called(tank)} ${MOVES[tank] || 'steps up'}` : 'they walk through', target: heal ? called(heal) : 'their support', ult: called(foes.find(h => ROLE[h] === 'damage') || foes[0] || '') };
}

export const JOBS = {
  when: { weight: 1, title: 'Say what you wait for', does: 'named the moment to go', why: 'A plan without a moment means five people start at five times.', say: p => `When ${p.cue}, we go ${p.target}.` },
  where: { weight: .95, title: 'Say where you fight', does: 'named the place', why: 'Pick the place before the fight and nobody has to decide it during one.', say: () => 'Fight main. Kite back to the corner.' },
  warn: { weight: .95, title: 'Warn them 3 seconds early', does: 'came with a warning', why: 'Three seconds is enough to stop, hide and follow you in.', say: p => `${p.late ? cap(p.mine) : 'Going'} in three, two, one.` },
  if: { weight: .85, title: 'Say plan B', does: 'said what to do if it goes wrong', why: 'Decide it now and it is a reaction later, not an argument.', say: p => `If ${p.target} isn't there, we back up and go again.` },
  prompt: { weight: .8, title: 'Ask when nobody calls it', does: 'asked or made the call', why: 'You do not need the plan. You only need to ask for it.', say: () => 'Where do we want this one?' },
  own: { weight: .75, title: 'Say your ult is up', does: 'told the team', why: 'Nobody can plan around an ult they do not know about.', say: p => `I have ${p.mine}.` },
  answer: { weight: .75, title: 'Answer when you are named', does: 'answered the caller', why: 'The caller needs to know you heard it. One word is enough.', say: () => 'Got it.' },
  track: { weight: .55, title: 'Sum up their ults after a fight', does: 'said what they used or still have', why: 'One short list. Close is good enough, so skip the exact numbers.', say: p => `They used two. ${p.ult ? `${p.ult} still has it.` : 'Tank still has it.'}` },
  speak: { weight: .5, title: 'One useful line before every fight', does: 'said something the team could use', why: 'Your spot, your ult or what you need. One line.', say: p => `I'm holding side. ${cap(p.mine)} soon.` },
  lead: { weight: .45, title: 'Add one part of the plan', does: 'added to the plan', why: 'You already keep the team informed. Now say what, when, where or what if.', say: p => `When ${p.cue}, I use ${p.mine}.` }
};
export const TEAM_JOBS = {
  full: { weight: 1, title: 'Three of the four before every fight', does: 'had three or more parts', why: 'What, when, where, what if.' },
  clear: { weight: .95, title: 'One voice when it starts', does: 'had one clear voice at the start', why: 'If three people talk at once, nobody is heard.' },
  loop: { weight: .9, title: 'Answer the plan', does: 'got an answer or were followed', why: 'If nobody answers, the caller does not know who is coming.' },
  second: { weight: .9, title: 'Lost one? Call the next one first', does: 'had a new plan after a lost fight', why: 'Reset fully, then say the second plan before anyone walks out.' },
  sum: { weight: .55, title: 'Someone sums up their ults', does: 'had a summary of their ults', why: 'It takes one line between fights.' }
};

// A breath in the middle of a sentence splits it in the transcript: "If Quill dies," and "we back out."
function joined(segments) {
  const out = [], last = new Map();
  for (const s of segments) {
    const before = last.get(s.speaker);
    if (before && s.start - before.end < 1.2 && /[,\w]$/.test(before.text.trim()) && /^[a-z]/.test(s.text.trim())) { before.end = s.end; before.text = `${before.text.trim()} ${s.text.trim()}`; continue; }
    const mine = { ...s };
    out.push(mine); last.set(s.speaker, mine);
  }
  return out;
}
function mostPlayed(log, player) {
  const time = {};
  player.heroes.forEach((h, i) => { time[h.hero] = (time[h.hero] || 0) + (player.heroes[i + 1]?.at ?? log.end) - h.at; });
  return Object.entries(time).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
}

// Only words that take it back. Laughing is not one of them: "haha okay, we play main" is still a plan.
const JOKE = /\b(?:jk|kidding|joking)\b/;
// What an answer can sound like. "No" and "one sec" tell the caller as much as "copy" does.
const REPLY = /^(?:(?:oh|uh|um|ah|haha\w*|lol|lmao|yo|hey|wait|sorry)[ ,.!]+)*(?:ok|okay|yep|yeah|yes|yup|copy|got it|gotcha|bet|sure|on it|with you|heard|say less|sounds good|alright|all right|mhm|roger|understood|will do|can do|i got you|got you|(?:just )?(?:one|1|a|two|2) sec(?:ond)?s?|hold on|wait|nope|nah|no(?=$|[,.!]| (?:i|i'm|we|not|can't|sorry|way)\b)|not (?:ready|yet)|(?:i )?(?:can't|cannot|don't have|do not have)|i'm not ready)\b/;
const PRAISE = /\b(?:nice|good|great|well|gg|thanks|thank you|love|sorry|my bad|unlucky)\b/;
const DO = 'please|wait|come|go|open|play|hold|take|use|save|keep|peel|watch|look|start|follow|help|stay|get|pop|be|jump|dive|swing|push|kite|peek|back|speed|heal|pocket|mark|cover|block|kill|focus|set up|rotate|don\'t|do', SO = '(?:(?:ok|okay|so|and|then|hey|yo|alright|but|also|now) )*';
const ASKED = new RegExp(`^ (?:you|can|could|when|if|on|with|your|first|then|${DO})\\b`), OPENS = new RegExp(`^${SO}(?:[a-z]+ and )?$`), TOLD = new RegExp(`^${SO}(?:${DO})\\b|\\b(?:you|your|please)\\b`);
const DONE_TO = /\b(?:peel|peeling|heal|healing|save|saving|help|helping|pocket|nano|speed|follow|bubble|watch|cover|kill|focus|for|on|with|behind|to|near|at|and|than|like|got|off) $/;
// Is this line talking to that player? "Kiriko, come top" and "Quill open main" are. "Kiriko died" and "I'll peel Kiriko" only mention them.
export function asks(said, name) {
  const at = new RegExp(`\\b(?:${name})\\b`);
  return said.split(/[.;!?,]+/).some(part => {
    const s = part.trim(), m = s.match(at);
    if (!m || PRAISE.test(s)) return false;
    const before = s.slice(0, m.index), after = s.slice(m.index + m[0].length).replace(/^ and [a-z]+(?= |$)/, '');
    if (OPENS.test(before)) return !after || ASKED.test(after);
    if (/\b(?:want|need|let) $/.test(before)) return /^(?: to)? [a-z]/.test(after);
    // At the end it is a name being called, unless something is done to them: "hold main Quill", not "heal Quill".
    return !after && TOLD.test(before) && !DONE_TO.test(before);
  });
}

/**
 * Reads one map: every call, every fight with what was said before it, and each player's chances and hits.
 * segments: [{ speaker, start, end, text }] in recording seconds.
 * game: { log, charge, roster, team, offset } when there is a log that lines up.
 * span: { from, to } in recording seconds, when the log covers more than was recorded.
 */
export function listen({ segments, game = null, span = null, slang = {}, names = {} }) {
  const words = buildWords(game?.log.players.flatMap(p => p.heroes.map(h => h.hero)) || [], slang);
  const offset = game?.offset || 0, back = t => round(t - offset);
  const sorted = joined(segments.filter(s => s.text).sort((a, b) => a.start - b.start));
  let R = null, calls, fights, theirs, heroOf;
  if (game) {
    R = review({ ...game, words, segments: sorted });
    calls = R.calls.map(c => ({ ...c, voice: c.speaker, read: c }));
    const foes = game.log.players.filter(p => p.team !== game.team);
    theirs = new Set(foes.map(p => mostPlayed(game.log, p)));
    heroOf = voice => { const c = calls.find(c => c.voice === voice && c.player), p = c && game.log.players.find(p => p.name === c.player); return p ? mostPlayed(game.log, p) : null; };
    // A fight nobody recorded is not a fight nobody called.
    fights = R.fights.filter(f => !span || back(f.start) - 15 >= span.from && back(f.start) <= span.to);
  } else {
    const heard = hearHeroes(sorted, words);
    theirs = heard.foe;
    heroOf = voice => heard.playing[voice] || null;
    calls = sorted.map((s, i) => { const own = heroOf(s.speaker); return { ...s, id: `c${i + 1}`, voice: s.speaker, who: names[s.speaker] || s.speaker, read: readCall(s, { ours: heard.ours, theirs: heard.theirs, own }, words) }; });
  }
  for (const c of calls) { c.said = tidy(c.text); c.fight0 = c.fight; c.fight = readFight(c.text, c.read); }
  if (!game) fights = hearFights(calls);
  // A joke is no plan and no answer. It asks nothing of anyone.
  for (const c of calls) c.ack = Boolean(c.read.ack) || REPLY.test(c.said);
  for (const c of calls) if (JOKE.test(c.said)) { c.joke = true; c.ack = false; c.fight = { parts: [], count: false, commit: false, ask: false }; c.read = { ...c.read, ack: false, claims: [], ults: [], targets: [] }; }
  const voices = [...new Set(calls.map(c => c.voice))];
  const nameOf = voice => calls.find(c => c.voice === voice).who;
  const quote = c => c && ({ voice: c.voice, who: c.who, hero: game && c.hero || heroOf(c.voice), text: c.text, from: back(c.start), to: back(c.end) });

  /* Every fight, and what was said before it. */
  const all = fights.map((f, i) => {
    const until = f.start - .3, last = fights[i - 1];
    const setup = calls.filter(c => {
      if (c.start >= until || c.start < f.setupStart) return false;
      // The first ten seconds after a fight still belong to it, unless someone is already planning.
      return !last || c.start > last.end + 10 || c.fight.parts.length > 0 && !c.read.tags.has('reset') || c.read.claims.length > 0;
    });
    const parts = Object.fromEntries(Object.keys(PARTS).map(k => [k, setup.filter(c => c.fight[k]).sort((a, b) => b.fight.parts.length - a.fight.parts.length || a.start - b.start)[0] || null]));
    const count = Object.values(parts).filter(Boolean).length;
    const lead = setup.filter(c => c.fight.parts.length && c.start <= f.start - RULES.early).sort((a, b) => b.fight.parts.length - a.fight.parts.length || a.start - b.start)[0] || null;
    const during = calls.filter(c => c.start >= until && c.start <= f.end + 2);
    const early = calls.filter(c => c.start < f.start + 5 && c.end > f.start - 5);
    const over = early.map(c => early.filter(o => Math.min(o.end, c.start + .8) - Math.max(o.start, c.start) > .2)).find(o => new Set(o.map(c => c.voice)).size >= 3) || null;
    return { ...f, setup, parts, count, lead, during, over };
  });

  const played = voices.map(voice => {
    const mine = calls.filter(c => c.voice === voice), player = mine.find(c => c.player)?.player || null, hero = heroOf(voice);
    return { voice, who: nameOf(voice), player, hero, away: [], chances: Object.fromEntries(Object.keys(JOBS).map(k => [k, []])) };
  });
  for (const p of played) measure(p);

  // Nobody has a chance in a fight they were not there for. With a full log that is clear. Without one, a voice that is
  // missing for the first or last three fights of the map came late or had left.
  function away(p, f, i) {
    if (game?.log.hasDamage && p.player) return !game.log.events.some(e => e.at >= f.start - 30 && e.at <= f.end && (e.player === p.player || e.victim?.player === p.player) && e.type !== 'player_stat');
    const mine = calls.filter(c => c.voice === p.voice), first = all.findIndex(f => f.end >= mine[0].start), last = all.findLastIndex(f => f.setupStart <= mine.at(-1).end);
    return first >= 3 && i < first || last >= 0 && i > last && last < all.length - 3;
  }
  // Waiting to respawn when it was said. Only the log knows.
  function down(p, at) {
    const died = game && p.player && game.log.events.findLast(e => e.type === 'kill' && e.victim.player === p.player && e.at <= at && at - e.at < RULES.down);
    return Boolean(died) && !game.log.events.some(e => e.type === 'mercy_rez' && e.victim.player === p.player && e.at >= died.at && e.at <= at);
  }

  function measure(p) {
    const add = (key, f, hit, call, more) => p.chances[key].push({ fight: f.number, hit: Boolean(hit), ...(call && { call }), ...more });
    // Two players who share a first word share nothing: "Rook" could be either.
    const first = q => new Set([q.who, q.voice].map(n => plain(n).split(/[^a-z0-9]+/)[0]));
    const alias = [...first(p)].filter(n => n.length > 2 && !COMMON.test(n) && !played.some(q => q !== p && first(q).has(n)));
    all.forEach((f, i) => {
      if (away(p, f, i)) { p.away.push(f.number); return; }
      const hero = game && p.player ? heroAt(game.log, p.player, f.start) : p.hero;
      const mine = f.setup.filter(c => c.voice === p.voice);
      const led = mine.filter(c => c.fight.parts.length);
      if (led.length) for (const k of ['when', 'where', 'if']) { const c = led.find(c => c.fight[k]); add(k, f, c, c || led[0]); }

      const go = f.during.concat(f.setup.filter(c => c.start > f.start - 6)).sort((a, b) => a.start - b.start)
        .find(c => c.voice === p.voice && c.start <= f.start + 4 && (c.read.tags.has('engage') && !c.read.planning && c.said.split(' ').length < 8 || hero && c.read.ults.some(u => u.hero === hero && u.intent === 'use') && c.start > f.start - 3));
      if (go) {
        // A count from anyone warns the whole team.
        const first = calls.find(c => c.start < go.start && go.start - c.start <= RULES.warnFrom && go.start - c.start >= RULES.early - .5 && (c.fight.count || c.voice === p.voice && (c.fight.when || c.read.timing || c.read.ults.some(u => u.intent !== 'hold'))));
        add('warn', f, first || go.fight.count, first || go);
        if (!first && go.read.ults.length) p.ultLate = true;
      }
      if (game && p.player) {
        const ready = game.charge.at(p.player, Math.max(0, f.t0 - 5));
        if (ready?.ready) { const c = mine.find(c => c.read.claims.some(x => x.side === 'ours' && x.hero === hero) || c.read.ults.some(u => u.hero === hero)); add('own', f, c, c); }
      }
      const others = f.setup.filter(c => c.voice !== p.voice && c.fight.parts.length);
      // Their Rein is not our Rein, and "when Rein swings" is not a request.
      const byHero = c => !theirs.has(hero) && !c.read.targets.includes(hero) && !(c.fight.when || '').includes(plain(called(hero))) && asks(c.said, `${plain(called(hero))}|${plain(hero)}`);
      const calling = others.filter(c => hero && (c.read.ults.some(u => u.hero === hero) || byHero(c)) || alias.some(a => asks(c.said, a)));
      if (calling.length) {
        const reply = n => calls.find(c => c.voice === p.voice && c.start >= n.start && c.start - n.end <= RULES.answer && (c.ack || c.fight.parts.length || c.fight.commit || c.read.ults.length || c.read.claims.some(x => x.side === 'ours')));
        // Two callers can both name you. An answer to either one is an answer.
        const named = calling.find(reply) || calling[0], c = reply(named);
        // Doing it is an answer too: the ult they asked for, used before the fight was over.
        const did = !c && game && p.player && calling.find(n => n.read.ults.some(u => u.hero === hero && u.intent !== 'hold') && game.log.events.some(e => e.type === 'ultimate_start' && !e.copied && e.player === p.player && e.at >= n.start && e.at <= f.end));
        // Nobody owes an answer while dead, or in the last seconds before it starts.
        if (c || did || calling.some(n => f.start - n.end >= RULES.noTime && !down(p, n.end))) add('answer', f, c || did, c || did || named, { to: did || named, ...(c ? { after: Math.max(0, c.start - named.end) } : did && { acted: true }) });
      }
      if (!others.some(c => c.start < f.start - 8)) { const c = mine.find(c => c.fight.ask || c.fight.parts.length); add('prompt', f, c, c); }
      if (i) { const c = calls.find(c => c.voice === p.voice && c.start > all[i - 1].end - 2 && c.start < f.start - 3 && c.read.claims.some(x => x.side === 'theirs')); add('track', all[i - 1], c, c); }
      const useful = mine.find(c => c.fight.parts.length || c.fight.commit || c.read.claims.length || c.read.ults.length || c.read.targets.length);
      add('speak', f, useful, useful);
      add('lead', f, led[0], led[0] || useful);
    });
  }

  /* Did anyone take up the plan? A teammate can answer it, or just do it. Only what can be heard or read in the log counts. */
  const loop = all.flatMap(f => {
    const plans = f.setup.filter(c => c.read.ults.some(u => u.hero !== heroOf(c.voice)) || c.fight.parts.length > 1 || c.read.planning && c.read.targets.length);
    // One caller can take three lines to say one plan. An answer to any of them counts.
    return [...new Set(plans.map(c => c.voice))].map(voice => {
      const mine = plans.filter(c => c.voice === voice), by = mine.map(c => picked(c, f)).find(Boolean);
      const replies = plan => calls.filter(x => x.voice !== voice && x.start >= plan.start && x.start - plan.end <= RULES.answer && (x.ack || x.fight.commit || x.fight.parts.length > 0));
      const plan = mine.find(c => replies(c).length), heard = Boolean(plan);
      return { fight: f.number, voice, how: heard ? 'answered' : by ? 'followed' : 'none', plan: plan || mine.at(-1), plans: mine, replies: plan ? replies(plan) : [], by, quote: quote(mine.at(-1)) };
    });
  });
  const team = { full: [], clear: [], loop: [], second: [], sum: [] };
  all.forEach((f, i) => {
    team.full.push({ fight: f.number, hit: f.count >= 3 });
    team.clear.push({ fight: f.number, hit: !f.over });
    for (const l of loop) if (l.fight === f.number) team.loop.push({ fight: f.number, hit: l.how !== 'none' });
    if (all[i - 1]?.won === false) team.second.push({ fight: f.number, hit: Boolean(f.lead) });
    if (i) team.sum.push({ fight: all[i - 1].number, hit: f.setup.some(c => c.read.claims.some(x => x.side === 'theirs')) });
  });

  /* Fights a player set up: their call came early, someone else acted on it, and the team got the better of it. */
  const setups = all.flatMap(f => {
    if (f.won === false) return [];
    const firstKill = f.kills?.[0]?.victim;
    if (game ? firstKill?.team === game.team || f.won !== true : f.won !== true) return [];
    const good = f.setup.filter(c => c.start <= f.start - RULES.early && (c.fight.what || c.fight.when || c.fight.where)).map(c => ({ c, by: picked(c, f) })).filter(x => x.by).sort((a, b) => b.c.fight.parts.length - a.c.fight.parts.length || a.c.start - b.c.start)[0];
    return good ? [{ fight: f.number, ...quote(good.c), followed: good.by, lead: round(f.start - good.c.start) }] : [];
  });
  function picked(c, f) {
    if (game) {
      const kill = f.kills.find(k => c.read.targets.includes(k.victim.hero) && k.team === game.team && k.player !== c.who);
      if (kill && f.kills.indexOf(kill) === 0) return { who: kill.player, did: `got ${called(kill.victim.hero)} first` };
      const used = c.read.ults.filter(u => u.intent !== 'hold').map(u => game.log.events.find(e => e.type === 'ultimate_start' && e.team === game.team && e.player !== c.who && e.hero === u.hero && e.at >= f.start - 12 && e.at <= f.end)).find(Boolean);
      if (used) return { who: used.player, did: `used ${ultOf(used.hero, 'an ult')} on it` };
    }
    const answer = calls.find(x => x.voice !== c.voice && x.start >= c.start && x.start - c.end <= RULES.answer && (x.ack || x.fight.commit));
    return answer ? { who: answer.who, did: 'answered it' } : null;
  }

  return { game, R, calls, fights: all, theirs, played, loop, team, setups, back, quote };
}

/**
 * One map's debrief. Takes what listen() takes, and past: earlier reports from this team, oldest first.
 * jobs: { voice: { key, picked } or null } keeps the jobs this map already gave out, for when it is coached again.
 */
export function coach({ past = [], map = '', jobs: given = {}, ...input }) {
  past = past.filter(r => Array.isArray(r?.players) && r.team);
  const { game, R, calls, fights: all, theirs, played, loop, team, setups, back, quote } = listen(input);

  /* Progress: a job stays until it is a habit, and is checked again on every map. */
  const recent = (key, voice, now) => [...past.flatMap(r => (voice ? r.players.find(p => p.voice === voice)?.bits?.[key] : r.team.bits?.[key]) || []), ...now].slice(-RULES.window);
  const bits = chances => Object.fromEntries(Object.entries(chances).filter(([, c]) => c.length).map(([k, c]) => [k, c.map(x => x.hit ? 1 : 0)]));
  const done = b => b.length >= RULES.least && share(b) >= RULES.clear;
  const enough = Math.min(3, Math.max(2, Math.ceil(all.length / 3)));

  function choose(table, chances, voice, taken, skip = () => false) {
    const of = r => voice ? r.players.find(p => p.voice === voice) : r.team;
    const seen = past.filter(r => of(r) && r.fights?.length), last = of(seen.at(-1) || { players: [], team: {} })?.job;
    // A job with no chances two maps in a row is dropped, so nobody is stuck with one that never comes up.
    const idle = last && !(chances[last.key] || []).length && last.here?.n === 0 && last.kept;
    const held = last && !idle ? last.key : null;
    let finished = null;
    const make = (key, kept) => { const b = recent(key, voice, bits(chances)[key] || []); return { key, kept, hits: b.filter(Boolean).length, n: b.length, bits: b, here: { hits: (chances[key] || []).filter(c => c.hit).length, n: (chances[key] || []).length } }; };
    const g = voice && Object.hasOwn(given, voice) ? given[voice] : undefined;
    if (held && table[held]) { const job = make(held, true); if (g === undefined ? !done(job.bits) : g?.key === held) return { job, finished }; finished = { key: held, title: table[held].title, hits: job.hits, n: job.n }; }
    if (g !== undefined) { if (g) taken.add(g.key); return { job: g && make(g.key, !g.picked), finished }; }
    const open = Object.keys(table).filter(k => k !== last?.key && !skip(k)).map(k => { const b = recent(k, voice, bits(chances)[k] || []); return { k, n: b.length, need: b.length < enough || share(b) >= RULES.clear ? 0 : (1 - share(b)) * table[k].weight }; }).filter(o => o.need > .1).sort((a, b) => b.need - a.need);
    const pick = open.find(o => !taken.has(o.k)) || open[0];
    if (!pick) return { job: null, finished };
    taken.add(pick.k);
    return { job: make(pick.k, false), finished };
  }
  // One person sums up the ults: whoever already does it most.
  const tracker = [...played].sort((a, b) => b.chances.track.filter(c => c.hit).length - a.chances.track.filter(c => c.hit).length || (ROLE[b.hero] === 'support') - (ROLE[a.hero] === 'support'))[0]?.voice;
  const loud = [...played].sort((a, b) => calls.filter(c => c.voice === b.voice).length - calls.filter(c => c.voice === a.voice).length)[0]?.voice;
  const taken = new Set(), say = p => ({ ...phrases(p.hero, theirs), late: p.ultLate });
  const order = [...played].sort((a, b) => b.chances.when.length - a.chances.when.length);
  const jobs = new Map(order.map(p => [p.voice, all.length ? choose(JOBS, p.chances, p.voice, taken, k => k === 'track' && p.voice !== tracker || k === 'prompt' && p.voice !== loud || k === 'lead' && share(p.chances.speak.map(x => x.hit)) < RULES.clear) : { job: null, finished: null }]));
  const players = played.map(p => {
    const { job, finished } = jobs.get(p.voice), mine = setups.filter(s => s.voice === p.voice);
    const strong = Object.entries(p.chances).filter(([k, c]) => k !== job?.key && k !== 'speak' && k !== 'lead' && c.length >= 2 && share(c.map(x => x.hit)) >= .6).sort((a, b) => share(b[1].map(x => x.hit)) * b[1].length - share(a[1].map(x => x.hit)) * a[1].length)[0];
    const missed = job && p.chances[job.key].find(c => !c.hit), did = strong && strong[1].findLast(c => c.hit && c.call);
    return {
      voice: p.voice, who: p.who, hero: p.hero,
      job: job && { ...job, title: JOBS[job.key].title, why: JOBS[job.key].why, does: JOBS[job.key].does, say: JOBS[job.key].say(say(p)), missed: missed ? { fight: missed.fight, quote: quote(missed.call) || null } : null },
      finished, keep: strong ? { key: strong[0], does: JOBS[strong[0]].does, hits: strong[1].filter(c => c.hit).length, n: strong[1].length, quote: quote(did?.call) || null } : null,
      setups: mine.length, bits: bits(p.chances)
    };
  });
  const teamPick = all.length ? choose(TEAM_JOBS, team, null, new Set()) : { job: null, finished: null };
  const teamJob = teamPick.job && { ...teamPick.job, title: TEAM_JOBS[teamPick.job.key].title, why: TEAM_JOBS[teamPick.job.key].why, does: TEAM_JOBS[teamPick.job.key].does };

  /* One fight to be proud of, one to fix. */
  const won = all.filter(f => f.won === true), lost = all.filter(f => f.won === false);
  const bestOf = [...won].filter(f => f.lead).sort((a, b) => b.count - a.count || b.lead.fight.parts.length - a.lead.fight.parts.length || Boolean(b.lead.fight.when) - Boolean(a.lead.fight.when) || a.number - b.number)[0];
  const best = bestOf && { fight: bestOf.number, count: bestOf.count, parts: Object.keys(PARTS).filter(k => bestOf.parts[k]), quote: quote(bestOf.lead) };
  const fixOf = f => {
    const miss = Object.keys(PARTS).filter(k => !f.parts[k]);
    const ult = R?.ults.uses.find(u => u.fight === f.number && !u.warned && u.deaths >= 2);
    if (f.over) { const talk = [...new Set(f.over.map(c => c.who))]; return { rank: 4, kind: 'clear', text: `${list(talk)} all talked at once as it started.`, say: 'One voice. Everyone else, just listen.', clip: { voice: null, voices: [...new Set(f.over.map(c => c.voice))], from: back(Math.min(...f.over.map(c => c.start))), to: back(Math.min(Math.min(...f.over.map(c => c.start)) + 6, Math.max(...f.over.map(c => c.end)))) } }; }
    if (!f.lead && f.count) return { rank: 3, kind: 'late', text: 'The plan came too late.', say: 'Same plan, ten seconds earlier.', clip: quote(Object.values(f.parts).find(Boolean)) };
    if (!f.lead) return { rank: 3, kind: 'quiet', text: 'Nobody said a plan before it started.', say: 'Where do we want this one?' };
    if (ult) return { rank: 2.5, kind: 'ult', text: `Nobody warned about ${ultLabel(ult.hero)}. ${ult.deaths} of you died to what came next.`, say: `${called(ult.hero)} still has ${ultOf(ult.hero, 'ult')}. Play apart.` };
    if (miss.includes('when')) return { rank: 2, kind: 'when', text: `${f.lead.who} had a plan, but nobody said what to wait for.`, say: JOBS.when.say(phrases(null, theirs)), clip: quote(f.lead) };
    if (miss.length) return { rank: 1, kind: miss[0], text: `Nobody said ${miss[0] === 'if' ? 'what to do if it went wrong' : miss[0] === 'where' ? 'where to fight' : 'what you were doing'}.`, say: miss[0] === 'if' ? JOBS.if.say(phrases(null, theirs)) : JOBS.where.say(), clip: quote(f.lead) };
    return { rank: 0 };
  };
  const ASK = { clear: 'whose call should that have been', quiet: 'who speaks first next time', late: 'what were we waiting for', ult: 'what told us it was coming', when: 'what could we have waited for', where: 'where did each of us think we were fighting', if: 'what did we do once it went wrong', what: 'what were we trying to do' };
  const pool = (lost.length ? lost : all.filter(f => f.won === null)).map(f => ({ fight: f.number, ...fixOf(f) })).filter(f => f.rank).sort((a, b) => b.rank - a.rank || a.fight - b.fight);
  const fix = pool[0] && (({ rank, clip = null, ...rest }) => ({ ...rest, ask: `${cap(ASK[rest.kind])}?`, clip }))(pool[0]);
  const decided = all.filter(f => f.won !== null), some = decided.filter(f => f.count >= 3), few = decided.filter(f => f.count < 3), wins = l => l.filter(f => f.won).length;

  const ready = f => Object.fromEntries([['ours', game.team], ['theirs', R.foe]].map(([side, name]) => [side, game.log.players.filter(p => p.team === name && game.charge.at(p.name, Math.max(0, f.t0 - 5))?.ready).map(p => heroAt(game.log, p.name, f.start))]));
  const report = {
    format: 'voice-stat-coach', version: 1, map: map || game?.log.map || '', source: game ? 'log' : 'voice', lines: calls.length,
    fights: all.map(f => ({ number: f.number, from: back(f.start), to: back(f.end), won: f.won, count: f.count, ...(game && { ready: ready(f) }), parts: Object.fromEntries(Object.keys(PARTS).map(k => [k, quote(f.parts[k]) || null])) })),
    won: won.length, lost: lost.length,
    split: some.length >= 2 && few.length >= 2 ? { full: { won: wins(some), n: some.length }, less: { won: wins(few), n: few.length } } : null,
    best: best || null, fix: fix || null, setups, players, theirs: [...theirs],
    loop: { n: loop.length, answered: loop.filter(l => l.how === 'answered').length, followed: loop.filter(l => l.how === 'followed').length, open: loop.filter(l => l.how === 'none').map(({ fight, quote }) => ({ fight, quote })) },
    team: { job: teamJob, finished: teamPick.finished, bits: bits(team) }
  };
  report.script = script(report);
  return report;
}

/* ---------- What the coach says out loud ---------- */

const NUMBER = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const number = n => NUMBER[n] || String(n);
const times = (n, word) => `${number(n)} ${word}${n === 1 ? '' : 's'}`;
export const spoken = name => name.replace(/[_.\-\d]+/g, ' ').replace(/\s+/g, ' ').trim() || name;

/** Parts in order: { say } is the coach, { clip } is the player's own voice from the recording. about: what the page shows meanwhile. */
export function script(r) {
  const out = [], add = (say, about = null) => out.push({ say, about });
  const usable = q => q && Number.isFinite(q.from) && q.to > q.from && q.to - q.from < 9;
  const clip = (q, about) => usable(q) && out.push({ clip: { voice: q.voice ?? null, ...(q.voices && { voices: q.voices }), from: Math.max(0, round(q.from - .15)), to: round(q.to + .25), text: q.text || '' }, about });
  // Two players called zz4 and zz5 keep their numbers. Names are read the same way everywhere.
  const names = r.players.map(p => p.who), read = who => names.filter(n => spoken(n) === spoken(who)).length > 1 ? who.replace(/[_.\-]+/g, ' ') : spoken(who);
  const aloud = text => [...names].sort((a, b) => b.length - a.length).reduce((t, n) => t.replaceAll(n, read(n)), text);
  if (!r.fights.length) { add("I couldn't hear any fights on this map. Keep calling it, and I'll try again next map.", { show: 'start' }); return out; }
  const heard = r.source === 'voice';
  add(`${heard ? `I heard ${times(r.fights.length, 'fight')}.` : `${cap(times(r.fights.length, 'fight'))}.`} ${heard ? r.won ? `It sounded like you won ${number(r.won)}.` : '' : `You won ${number(r.won)}.`}`.trim(), { show: 'start' });
  if (r.best?.quote) {
    add(`Fight ${number(r.best.fight)} is the one to copy. ${read(r.best.quote.who)} called it early.`, { show: 'fight', fight: r.best.fight, voice: r.best.quote.voice });
    clip(r.best.quote, { show: 'fight', fight: r.best.fight, voice: r.best.quote.voice });
  }
  if (r.fix) {
    const crowd = r.fix.clip?.voice === null && usable(r.fix.clip), about = { show: 'fix', fight: r.fix.fight };
    add(`Fight ${number(r.fix.fight)} is the one to fix. ${crowd ? 'Listen.' : aloud(r.fix.text)}`, about);
    clip(r.fix.clip, about);
    if (crowd) add(aloud(r.fix.text), about);
    add(`Next time, say this: ${r.fix.say}`, { show: 'fix', fight: r.fix.fight });
  }
  for (const p of r.players) if (p.finished) add(`${read(p.who)}, time for the next job. ${p.finished.title}: ${number(p.finished.hits)} of the last ${number(p.finished.n)}.`, { show: 'player', voice: p.voice });
  const busy = r.players.filter(p => p.job);
  if (busy.length) add('One job each for the next map.', { show: 'jobs' });
  for (const p of busy) add(`${read(p.who)}. ${p.job.title}.${p.job.kept && p.job.here.n ? ` This map, ${number(p.job.here.hits)} of ${number(p.job.here.n)}.` : ''}`, { show: 'player', voice: p.voice });
  if (r.team.job) add(`All of you: ${r.team.job.title[0].toLowerCase()}${r.team.job.title.slice(1)}. I'll check after the next one.`, { show: 'team' });
  // The team talks last. A debrief works better when the players say why.
  if (r.fix) add(`Now you talk. Fight ${number(r.fix.fight)}: ${r.fix.ask[0].toLowerCase()}${r.fix.ask.slice(1)}`, { show: 'fix', fight: r.fix.fight });
  return out;
}
