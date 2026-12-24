// Joins what was said to what the log shows, then counts. No language model produces any number here.
import { heroAt } from './log.js';
import { readCall } from './calls.js';
import { ULT_NAME } from './words.js';

export const RULES = { percentRight: 10, percentClose: 20, etaRight: 5, etaClose: 10, usedMemory: 45, warnAt: 85, targetWindow: 8, engageWindow: 10, resetWindow: 12, confirmWindow: 6, answerWindow: 3, minSample: 5 };

const overlapOf = (a, b) => Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start));
export const ultLabel = hero => ULT_NAME[hero] && ULT_NAME[hero] !== 'ult' ? `${hero} ${ULT_NAME[hero]}` : `${hero} ult`;

/**
 * session: { log, charge, words, segments, roster, team, offset, edits }
 * offset: seconds to add to transcript time to land on log time.
 * edits: { [callId]: { skip?: true, side?: 'ours' | 'theirs' } }
 */
export function review(session) {
  const { log, charge, words, roster, team, offset = 0, edits = {} } = session;
  const foe = log.teams.find(t => t !== team);
  const heroesOf = (t, at) => new Set(log.players.filter(p => p.team === t).map(p => heroAt(log, p.name, at)));
  const holder = (side, hero, at) => log.players.find(p => p.team === (side === 'ours' ? team : foe) && heroAt(log, p.name, at) === hero)?.name || null;

  const calls = session.segments
    .map((s, i) => ({ ...s, id: `c${i + 1}`, start: s.start + offset, end: s.end + offset }))
    .filter(s => s.end > -30 && s.start < log.end + 20)
    .sort((a, b) => a.start - b.start)
    .map(s => {
      const id = s.id, player = roster[s.speaker] || null;
      const lineup = { ours: heroesOf(team, s.start), theirs: heroesOf(foe, s.start), own: player ? heroAt(log, player, s.start) : null };
      const read = readCall(s, lineup, words);
      const edit = edits[id] || {};
      if (edit.side) for (const c of read.claims) { c.side = edit.side; c.sure = true; }
      return { ...s, id, player, who: player || s.speaker, hero: lineup.own, ...read, skipped: Boolean(edit.skip) };
    });
  const live = calls.filter(c => !c.skipped);

  const fights = log.fights.map(f => ({ ...f, won: f.winner === null ? null : f.winner === team, ourDeaths: f.deaths[team], theirDeaths: f.deaths[foe] }));
  for (const c of calls) {
    const f = fights.find(x => c.start <= x.end + 10 && c.start >= x.setupStart) || null;
    c.fight = f?.number || null;
    c.phase = !f ? 'setup' : c.start < f.start - 1 ? 'setup' : c.start <= f.end ? 'fight' : 'after';
    // Ten seconds after a fight belongs to that fight; a plan said later belongs to the next one.
    if (f && c.phase === 'after' && (c.planning || c.claims.length || c.tags.has('ult plan'))) {
      const next = fights.find(x => x.number === f.number + 1);
      if (next) c.planFor = next.number;
    }
  }
  const starts = log.events.filter(e => e.type === 'ultimate_start' && !e.copied);
  const ults = gradeUlts();
  const plans = fights.map(gradePlan);
  const results = gradeCalls();
  const comms = breakdown();
  return { calls, fights, ults, plans, results, comms, debrief: debrief(), foe, team };

  function gradeUlts() {
    const claims = [];
    for (const c of live) for (const claim of c.claims) {
      const at = c.start + (c.end - c.start) * claim.offset;
      const entry = { ...claim, call: c.id, who: c.who, at, text: c.text, ...judge(claim, at) };
      // Saying the same thing twice in a breath is one call. A number beats a vaguer version of it.
      const prior = claims.findIndex(x => x.who === c.who && x.hero === claim.hero && x.side === claim.side && at - x.at < 6);
      if (prior < 0) claims.push(entry);
      else if (claim.state === 'percent' && claims[prior].state !== 'percent') claims[prior] = entry;
    }
    const uses = starts.filter(e => e.team === foe).map(e => {
      const cycle = charge.cycles.find(c => c.player === e.player && c.used === e.t);
      // A warning counts when it was said since the last fight (or in the last 45 seconds), not two fights ago.
      const last = fights.findLast(f => f.end < e.at && e.at - f.end > 1 && !(e.at >= f.start && e.at <= f.end));
      const from = Math.max(Math.min(last?.end ?? 0, e.at - 45), e.at - (e.t - (cycle?.ready ?? e.t)) - 30);
      const warned = claims.filter(x => x.side === 'theirs' && x.hero === e.hero && x.at < e.at && x.at >= from && (x.state === 'ready' || x.state === 'soon' || x.state === 'eta' || x.state === 'next' || x.state === 'percent' && x.value >= RULES.warnAt));
      const deaths = log.events.filter(k => k.type === 'kill' && k.victim.team === team && k.at >= e.at && k.at <= e.at + 8).length;
      const fight = fights.find(f => e.at >= f.start - 12 && e.at <= f.end + 5);
      return { hero: e.hero, player: e.player, at: e.at, warned: warned[0] || null, lead: warned[0] ? e.at - warned[0].at : null, deaths, fight: fight?.number || null };
    });
    const people = new Map();
    for (const x of claims) {
      if (x.side !== 'theirs') continue;
      const p = people.get(x.who) || { who: x.who, claims: [], first: 0 };
      p.claims.push(x); people.set(x.who, p);
    }
    for (const u of uses) if (u.warned && people.has(u.warned.who)) people.get(u.warned.who).first++;
    const trackers = [...people.values()].map(p => ({ ...p, ...tally(p.claims) })).sort((a, b) => b.graded - a.graded);
    // Players read their own charge off the HUD, so those calls check the rebuilt charge itself.
    const own = claims.filter(x => x.side === 'ours' && x.state === 'percent' && x.truth !== null && x.truth !== undefined && holder('ours', x.hero, x.at) === x.who);
    return { claims, uses, trackers, team: tally(claims.filter(x => x.side === 'theirs')), check: { n: own.length, error: own.length ? own.reduce((s, x) => s + Math.abs(x.value - x.truth), 0) / own.length : null } };
  }

  function judge(claim, at) {
    const player = holder(claim.side, claim.hero, at);
    if (!claim.sure || !player) return { verdict: 'unsure', note: player ? 'Both teams have this hero and the line does not say which.' : 'Nobody was on this hero at the time.' };
    const t = log.clock.toGame(at), s = charge.at(player, t);
    if (!s) return { verdict: 'unsure', note: 'No charge record for this player yet.' };
    const lastUse = starts.findLast(e => e.player === player && e.at <= at + 1);
    const since = lastUse ? at - lastUse.at : Infinity;
    const truth = s.active ? 0 : s.pct === null ? null : Math.round(s.pct);
    const where = truth === null ? 'not up yet' : `${truth}%`;
    const later = s.eta ? `, up ${Math.round(s.eta)}s later` : '';
    const out = (verdict, note, more = {}) => ({ verdict, note, truth, basis: s.basis, player, eta: s.eta, ...more });
    switch (claim.state) {
      case 'percent': {
        if (truth === null || s.basis === 'estimated' || s.basis === 'time only') return out('unsure', s.cycle.swapped ? 'They had just swapped hero, and the log does not say how much charge carried over.' : s.basis === 'time only' ? 'This log has no damage or healing rows, so the exact % is unknown.' : 'It never came up again in this map, so the exact % is unknown.', { truth: null });
        const miss = claim.value - truth, size = Math.abs(miss);
        return out(size <= RULES.percentRight ? 'right' : size <= RULES.percentClose ? 'close' : 'wrong',
          size < 1 ? `It was ${truth}%.` : `It was ${truth}%. ${Math.round(size)} ${miss > 0 ? 'high' : 'low'}.`, { miss });
      }
      case 'eta': {
        if (s.ready) return out('wrong', 'It was already up.', { danger: claim.side === 'theirs' });
        if (s.eta === null) return out('unsure', 'It never came up again in this map.');
        const gap = claim.value - s.eta, size = Math.abs(gap);
        return out(size <= RULES.etaRight ? 'right' : size <= RULES.etaClose ? 'close' : 'wrong', `It came up in ${Math.round(s.eta)}s.`, { seconds: gap });
      }
      case 'ready':
        if (s.ready) return out('right', 'It was up.');
        if (s.active) return out('close', 'It was already being used.');
        if (s.eta !== null && s.eta <= 5) return out('close', `It came up ${Math.round(s.eta)}s later.`);
        return out('wrong', since < RULES.usedMemory ? `It was used ${Math.round(since)}s before.` : `It was ${where}${later}.`);
      case 'soon':
        if (s.ready) return out('close', 'It was already up.');
        if (truth === null && s.eta === null) return out('unsure', 'No charge record to check this against.');
        return out((truth ?? 0) >= 70 || s.eta !== null && s.eta <= 20 ? 'right' : (truth ?? 0) >= 55 ? 'close' : 'wrong', `It was ${where}${later}.`);
      case 'next': {
        const fight = fights.find(f => f.start > at);
        if (!fight) return out('unsure', 'There was no next fight.');
        const wait = s.ready ? 0 : s.eta;
        const ok = wait !== null && at + wait <= fight.end;
        return out(ok ? 'right' : 'wrong', ok ? `It was up for fight ${fight.number}.` : `It was not up in fight ${fight.number}.`);
      }
      case 'absent':
        return s.ready ? out('wrong', 'They had it.', { danger: claim.side === 'theirs' }) : out('right', truth === null ? 'They did not have it.' : `It was ${where}.`);
      case 'used':
        if (s.ready) return out('wrong', 'It was up at that moment.', { danger: claim.side === 'theirs' });
        return since <= RULES.usedMemory ? out('right', `It was used ${Math.round(Math.max(0, since))}s before.`) : out('wrong', lastUse ? `The last use was ${Math.round(since)}s before.` : 'It had not been used yet.');
      default: return out('unsure', '');
    }
  }

  function tally(list) {
    const n = v => list.filter(x => x.verdict === v).length;
    const pct = list.filter(x => x.miss !== undefined);
    return {
      right: n('right'), close: n('close'), wrong: n('wrong'), unsure: n('unsure'), graded: list.length - n('unsure'), danger: list.filter(x => x.danger).length,
      percentCalls: pct.length, averageMiss: pct.length ? pct.reduce((s, x) => s + Math.abs(x.miss), 0) / pct.length : null, bias: pct.length ? pct.reduce((s, x) => s + x.miss, 0) / pct.length : null
    };
  }

  function gradePlan(f) {
    const setup = live.filter(c => (c.planFor === f.number || c.fight === f.number && c.phase === 'setup' && !c.planFor) && c.start < f.start + 1);
    // A name shouted in the last three seconds is a callout, not a plan.
    const early = setup.filter(c => c.start < f.start - 3);
    const step = (key, label, test) => { const c = setup.find(test); return { key, label, done: Boolean(c), who: c?.who || null, call: c?.id || null, text: c?.text || null }; };
    const planned = c => c.ults.length || c.targets.length || c.tags.has('engage') || c.planning;
    const steps = [
      step('theirs', 'Their ults', c => c.claims.some(x => x.side === 'theirs')),
      step('ours', 'Our ults', c => c.claims.some(x => x.side === 'ours')),
      step('plan', 'Ult plan', c => c.ults.length),
      step('target', 'First target', c => c.targets.length && early.includes(c)),
      step('timing', 'When we go', c => c.timing && planned(c)),
      step('exit', 'Way out', c => c.exit),
      step('confirm', 'Someone confirmed', c => c.ack && setup.some(p => p !== c && p.who !== c.who && planned(p) && c.start >= p.start && c.start - p.end <= RULES.confirmWindow))
    ];
    const core = steps.filter(s => ['plan', 'target', 'timing'].includes(s.key) && s.done);
    const caller = core.map(s => setup.find(c => c.id === s.call)).sort((a, b) => a.start - b.start)[0] || null;

    const window = e => e.at >= (setup[0]?.start ?? f.start - 12) && e.at <= f.end + 3;
    const used = (hero, t) => starts.find(e => e.team === t && e.hero === hero && window(e) && e.at >= f.start - 12);
    const jobs = [];
    const seen = new Set();
    for (const c of early) {
      for (const hero of c.targets) {
        if (jobs.some(j => j.kind === 'target')) break; // The first named target is the plan; later ones are follow-ups.
        const deaths = f.kills.filter(k => k.victim.team === foe);
        const place = deaths.findIndex(k => k.victim.hero === hero);
        jobs.push({ kind: 'target', label: `Kill ${hero} first`, call: c.id, who: c.who, done: place === 0, note: place === 0 ? 'First kill of the fight.' : place > 0 ? `Died, but ${place + 1}${place === 1 ? 'nd' : place === 2 ? 'rd' : 'th'}.` : 'Survived the fight.' });
      }
      for (const u of c.ults) {
        const k = `${u.hero}`;
        if (seen.has(k)) continue; seen.add(k);
        const name = ultLabel(u.hero), hit = used(u.hero, team);
        if (u.intent === 'answer' && f.kills && holder('theirs', u.to, f.start)) {
          const trigger = used(u.to, foe);
          const reply = trigger && starts.find(e => e.team === team && e.hero === u.hero && e.at >= trigger.at - 1 && e.at <= trigger.at + RULES.answerWindow);
          jobs.push({ kind: 'answer', label: `${name} answers ${ultLabel(u.to)}`, call: c.id, who: c.who, done: trigger ? Boolean(reply) : null, note: !trigger ? 'They never used it.' : reply ? `Answered in ${Math.max(0, reply.at - trigger.at).toFixed(1)}s.` : hit && hit.at > trigger.at ? `Came ${(hit.at - trigger.at).toFixed(1)}s after it.` : hit ? 'Used too early.' : 'Never used.' });
        } else if (u.intent === 'hold') jobs.push({ kind: 'hold', label: `Hold ${name}`, call: c.id, who: c.who, done: !hit, note: hit ? 'It was used anyway.' : 'Held.' });
        else jobs.push({ kind: 'use', label: `Use ${name}`, call: c.id, who: c.who, done: Boolean(hit), note: hit ? (hit.at < f.start ? 'Used to start the fight.' : `Used ${Math.round(hit.at - f.start)}s in.`) : 'Never used.' });
      }
    }
    const gradable = jobs.filter(j => j.done !== null);
    const count = side => log.players.filter(p => p.team === side).filter(p => charge.at(p.name, f.t0 - .1)?.ready).length;
    return {
      fight: f.number, steps, ticked: steps.filter(s => s.done).length, planned: core.length > 0, caller: caller?.who || null, callId: caller?.id || null,
      jobs, followed: gradable.length ? gradable.filter(j => j.done).length / gradable.length >= .8 : null, doneJobs: gradable.filter(j => j.done).length, gradable: gradable.length,
      won: f.won, ready: { ours: count(team), theirs: count(foe) }, setup: setup.map(c => c.id)
    };
  }

  function gradeCalls() {
    const out = [];
    for (const c of live) {
      const f = fights.find(x => x.number === c.fight);
      if (f && c.phase === 'fight') for (const hero of new Set(c.targets)) {
        const recent = out.findLast(r => r.kind === 'target' && r.hero === hero && c.start - r.at < 5);
        if (recent) continue;
        const kill = log.events.find(e => e.type === 'kill' && e.victim.team === foe && e.victim.hero === hero && e.at >= c.start - .5 && e.at <= c.end + RULES.targetWindow);
        out.push({ kind: 'target', hero, call: c.id, who: c.who, at: c.start, text: c.text, worked: Boolean(kill), note: kill ? `${hero} died ${kill.at - c.start < 1 ? 'right away' : `${(kill.at - c.start).toFixed(1)}s later`}.` : `${hero} did not die in ${RULES.targetWindow}s.` });
      }
      if (c.tags.has('engage') && !out.some(r => r.kind === 'engage' && c.start - r.at < 8)) {
        const kill = log.events.find(e => e.type === 'kill' && e.at >= c.start && e.at <= c.end + RULES.engageWindow);
        if (kill) out.push({ kind: 'engage', call: c.id, who: c.who, at: c.start, text: c.text, worked: kill.victim.team === foe, note: kill.victim.team === foe ? `We got the next kill (${kill.victim.hero}).` : `We lost ${kill.victim.hero} first.` });
      }
      if (c.tags.has('reset') && f && c.phase !== 'setup' && !out.some(r => r.kind === 'reset' && c.start - r.at < 8)) {
        const lost = log.events.filter(e => e.type === 'kill' && e.victim.team === team && e.at > c.end && e.at <= c.end + RULES.resetWindow).length;
        out.push({ kind: 'reset', call: c.id, who: c.who, at: c.start, text: c.text, worked: lost === 0, note: lost ? `${lost} more died after the call.` : 'Nobody else died.' });
      }
    }
    return out;
  }

  function breakdown() {
    const names = [...new Set(live.map(c => c.who))];
    const seconds = c => c.end - c.start;
    const total = live.reduce((s, c) => s + seconds(c), 0) || 1;
    const people = names.map(who => {
      const mine = live.filter(c => c.who === who);
      const mix = {};
      for (const c of mine) for (const t of c.tags) mix[t] = (mix[t] || 0) + 1;
      const phase = { setup: 0, fight: 0, after: 0 };
      for (const c of mine) phase[c.phase] += seconds(c);
      return { who, player: mine[0].player, hero: mine.find(c => c.hero)?.hero || null, calls: mine.length, seconds: mine.reduce((s, c) => s + seconds(c), 0), share: mine.reduce((s, c) => s + seconds(c), 0) / total, mix, phase, untagged: mine.filter(c => !c.tags.size).length };
    }).sort((a, b) => b.seconds - a.seconds);
    const key = c => ['engage', 'reset', 'target', 'ult plan', 'ult track'].some(t => c.tags.has(t));
    const buried = live.filter(key).map(c => {
      const over = live.filter(o => o.who !== c.who && overlapOf(o, c) > 0);
      return { call: c, over, share: Math.min(1, over.reduce((s, o) => s + overlapOf(o, c), 0) / Math.max(.1, seconds(c))) };
    }).filter(b => b.share >= .6);
    const orders = live.filter(c => c.tags.has('engage') || c.tags.has('reset') || c.tags.has('ult plan'));
    const answered = orders.filter(c => live.some(o => o.who !== c.who && o.ack && o.start >= c.start && o.start - c.end <= RULES.confirmWindow)).length;
    const quiet = fights.map(f => ({ fight: f.number, silent: !live.some(c => c.start >= f.start - 12 && c.start <= f.start) }));
    return { people, buried, orders: orders.length, answered, quietStarts: quiet.filter(q => q.silent).map(q => q.fight), total };
  }

  function debrief() {
    const picks = [];
    const add = (fight, title, why, ask) => { if (fight && !picks.some(p => p.fight === fight)) picks.push({ fight, title, why, ask }); };
    const lost = plans.filter(p => p.won === false);
    const missed = ults.uses.filter(u => !u.warned && u.deaths >= 2).sort((a, b) => b.deaths - a.deaths || b.at - a.at)[0];
    if (missed) add(missed.fight, `Nobody warned about ${ultLabel(missed.hero)}`, `${missed.deaths} of us died within 8 seconds of it.`, 'What told us it was coming, and whose job is it to say so?');
    const danger = ults.claims.find(c => c.danger && fights.some(f => f.won === false && c.at < f.end && c.at >= f.setupStart));
    if (danger) add(fights.find(f => c0(danger, f))?.number, `${danger.who} said they didn't have ${ultLabel(danger.hero)}`, danger.note, 'Did that call change what we did?');
    const good = lost.filter(p => p.followed === true).sort((a, b) => b.gradable - a.gradable)[0];
    if (good) add(good.fight, 'The plan was followed and still lost', `${good.doneJobs} of ${good.gradable} jobs done.`, 'Was it the wrong plan, or the right plan at the wrong time?');
    const broken = lost.filter(p => p.followed === false && !picks.some(x => x.fight === p.fight)).sort((a, b) => b.gradable - a.gradable)[0];
    if (broken) add(broken.fight, 'The plan was called but not followed', `${broken.doneJobs} of ${broken.gradable} jobs done.`, 'Did everyone hear it?');
    const none = lost.find(p => !p.planned);
    if (none) add(none.fight, 'No plan before the fight', 'Nobody named a target, an ult plan or a timing.', 'Who should have spoken first?');
    const win = plans.filter(p => p.won && p.followed).sort((a, b) => b.ticked - a.ticked || b.gradable - a.gradable)[0];
    const chosen = picks.slice(0, 3);
    if (win) chosen.push({ fight: win.fight, title: 'This one went to plan', why: `${win.doneJobs} of ${win.gradable} jobs done, fight won.`, ask: 'What made this easy to follow?', good: true });
    return chosen;
  }
  function c0(claim, f) { return claim.at >= f.setupStart && claim.at < f.end; }
}

// Finds how far the voice recording sits from the log by lining up spoken hero and ult names with kills and ults.
export function findOffset({ log, segments, words, range = [-300, 300] }) {
  const events = log.events.filter(e => e.type === 'kill' || e.type === 'ultimate_start')
    .map(e => ({ at: e.at, hero: e.type === 'kill' ? e.victim.hero : e.hero, kind: e.type }));
  const plainText = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const mentions = [];
  for (const s of segments) {
    const text = plainText(s.text);
    for (const m of text.matchAll(words.heroRe)) mentions.push({ at: s.start, hero: words.heroes.get(m[1]), kind: 'kill' });
    for (const m of text.matchAll(words.ultRe)) mentions.push({ at: s.start, hero: words.ults.get(m[1]), kind: 'ultimate_start' });
  }
  const step = .5, size = Math.round((range[1] - range[0]) / step) + 1;
  const score = new Float64Array(size);
  const weight = {};
  for (const e of events) weight[e.kind + e.hero] = (weight[e.kind + e.hero] || 0) + 1;
  for (const m of mentions) {
    const best = new Map();
    for (const e of events) {
      if (e.hero !== m.hero || e.kind !== m.kind) continue;
      const centre = (e.at - m.at - range[0]) / step;
      for (let i = Math.max(0, Math.ceil(centre - 6)); i <= Math.min(size - 1, centre + 6); i++) {
        best.set(i, Math.max(best.get(i) || 0, (1 - Math.abs(i - centre) / 7) / Math.sqrt(weight[e.kind + e.hero])));
      }
    }
    for (const [i, v] of best) score[i] += v;
  }
  let top = 0;
  for (let i = 1; i < size; i++) if (score[i] > score[top]) top = i;
  let next = 0;
  for (let i = 0; i < size; i++) if (Math.abs(i - top) * step > 6) next = Math.max(next, score[i]);
  return { offset: Math.round((range[0] + top * step) * 10) / 10, strength: next ? score[top] / next : score[top] ? 9 : 0, mentions: mentions.length };
}
