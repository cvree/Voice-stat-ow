// Turns transcript lines into tagged calls. Fixed rules only: the same line always gives the same answer.
import { plain } from './words.js';

const UNITS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const TENS = 'twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety';
const ONES = 'one|two|three|four|five|six|seven|eight|nine';

export function digits(text) {
  return text
    .replace(new RegExp(`\\b(${TENS})[- ](${ONES})\\b`, 'g'), (_, a, b) => UNITS[a] + UNITS[b])
    .replace(/\b(?:a |one )?hundred\b/g, '100')
    .replace(new RegExp(`\\b(${TENS}|ten|eleven|twelve|fifteen)\\b`, 'g'), w => UNITS[w]);
}

const ENEMY = /\b(they|they're|they've|their|theirs|them|enemy|enemies|he|she|he's|she's)\b/;
const OURS = /\b(i|i'm|i've|i'll|my|mine|we|we're|we've|we'll|our|ours|us|me|you|your|you're)\b/;
const RE = {
  used: /\b(used|popped|burned|burnt|spent|blew|wasted|traded|shattered)\b|\b(?<!back |get |pull )(out|gone|down)\b|\bno more\b|\bjust (ulted|used)\b/,
  later: /\b(?:will|they'll|he'll|she'll|should|gonna|going to) (?:\w+ )?have\b.*\b(?:next|this) (?:fight|one)\b|\bfor next fight\b/,
  maybe: /^(?:and |so |okay )?(?:if|when|once|unless)\b/,
  absent: /\b(no|not|don't|doesn't|dont|doesnt|without|zero|isn't|haven't|hasn't)\b/,
  soon: /\b(close|almost|nearly|soon|building|farming|about to|coming up)\b/,
  has: /\b(have|has|got|ready|up|online|full|watch|careful|holding|sitting on|respect|should have|probably has|will have)\b|'s up\b/,
  eta: /\bin (?:like |about |maybe )?(\d{1,2})\b(?!\s*%)|\b(\d{1,2}) (?:seconds|secs|sec)\b/,
  percent: /\b(\d{1,3})\s*(?:%|percent)|\b(\d{2,3})\b(?!\s*(?:seconds|secs|sec|m\b|meters))/,
  use: /\bin$|\b(first|on|use|using|pop|start with|open with|open on|lead with|go with|send|combo|then|on my|into)\b/,
  hold: /\b(save|saving|hold|holding|keep|keeping|don't use|dont use|do not use|bank)\b/,
  answer: /\b(for|on|into|answers?|counters?|trades? for|vs|against|when they)\b/,
  engage: /(?<!\b(?:no|not|don't|dont|never) )\b(let's go|lets go|we go|go go|go in|going in|go now|go on|going now|engage|engaging|speed in|speeding|speed me|on my (?:swing|go|call|jump|mark|dive)|jumping|diving|dive in|push now|we push|swing now|commit|all in|send it|go next|3 2 1|walk (?:them|in|up|with me)|in (?:3|three|two|2))\b|^\s*(?:and |okay |ok )?go\W*$/,
  leave: /\b(back up|pull back|get back|back out|backing|fall back|falling back|reset|regroup|get out|disengage|it's lost|its lost|fight's lost|lost fight|don't stagger|dont stagger|don't feed|wait for (?:five|5|all|us|me)|leave|leaving|don't go|dont go|stop going|give it|play back)\b/,
  ack: /^(?:ok|okay|yep|yeah|yes|copy|got it|gotcha|bet|sure|on it|with you|heard|say less|sounds good|i'm in|im in|ready|coming|good)\b/,
  weak: /\b(one|1|lit|low|half|anti|antid|anti'd|naded|slept|discorded|discord|cracked|critical|no health)\b/,
  aim: /\b(focus|kill|go|going|hit|look at|looking|target|shoot|jump|dive|diving|on|swap|burst|pinch|pick)\s+(?:on\s+|to\s+|for\s+)?(?:the\s+|their\s+|that\s+)?$/,
  peel: /\b(help|peel|on me|on us|turn on|turn around|behind us|save me|need heals|heal me)\b/,
  cooldown: /\b(suzu|nade|sleep|lamp|bubble|bubbles|hook|matrix|reflect|deflect|fade|grip|fortify|tp|recall|charge|hack|boop|sticky|lift|shield|cleanse|cooldowns?|cds)\b/,
  place: /\b(left|right|behind|flank|flanking|high ground|low ground|main|choke|stairs|corner|top|bottom|point|cart|payload|site|room|backline|spawn|window side|above|under)\b/,
  dead: /\b(dead|died|down|killed|got (?:him|her|them)|picked|dies|fell)\b/,
  plan: /\b(this fight|next fight|this one|next one|win con|win condition|we play|play for|plan|look for|let's|lets|first|then|after that|if they|when they|if we|once|win with|we want|start on)\b/,
  timing: /\b(on my|wait for my|when (?:i|they|we|he|she|you)|as soon as|after they|off (?:the|my|your)|in (?:3|three|5|five)|on (?:three|3)|once (?:i|they|we)|together)\b/,
  exit: /\bif\b.*\b(back|reset|leave|out|regroup|dies|die|lose|bad|fall|stop)\b|\b(otherwise|worst case|back to)\b/
};

const clauses = text => text.split(/[.;!?]+|,|\band then\b|\bbut\b/).map(s => s.trim()).filter(Boolean);
const find = (re, map, text) => [...text.matchAll(re)].map(m => ({ hero: map.get(m[1]), word: m[1], at: m.index, end: m.index + m[0].length }));

// Speech models often drop punctuation: "they have nano blade is 80 no rally" is three claims, not one.
function unrun(part, words) {
  const ults = find(words.ultRe, words.ults, part);
  const cuts = [];
  for (let i = 1; i < ults.length; i++) {
    const gap = part.slice(ults[i - 1].end, ults[i].at);
    const next = part.slice(ults[i].end, ults[i + 1]?.at), first = part.slice(ults[i - 1].end, ults[i].at).trim() === '';
    if (first && RE.percent.test(next) && /\b(have|has|got|used|no)\b/.test(part.slice(0, ults[i - 1].at))) { cuts.push(ults[i].at); continue; }
    if (![RE.percent, RE.has, RE.used, RE.absent, RE.soon, RE.eta].some(re => re.test(gap))) continue;
    const lead = [...gap.matchAll(/\b(they|their|he|she|no|not|don't|i|my|we|our|have|has|used)\b/g)];
    // Walk back over the words that open the next claim ("and they have", "no").
    let at = gap.length;
    for (const m of lead.reverse()) if (/^[a-z' ]*$/.test(gap.slice(m.index, at)) && at - m.index < 14) at = m.index; else break;
    cuts.push(ults[i - 1].end + at);
  }
  return cuts.length ? [0, ...cuts].map((c, i) => part.slice(c, cuts[i]).trim()).filter(Boolean) : [part];
}

/**
 * segment: { speaker, start, end, text }
 * lineup: { ours: Set<hero>, theirs: Set<hero>, own: hero | null } at the time it was said.
 */
export function readCall(segment, lineup, words) {
  const text = digits(plain(segment.text).replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim());
  const call = { tags: new Set(), claims: [], targets: [], ults: [], dead: [], timing: false, exit: false };
  let side = null, listed = null;
  let done = 0;

  for (const part of clauses(text).flatMap(c => unrun(c, words))) {
    const position = Math.max(0, text.indexOf(part, done)); done = position;
    const says = re => re.test(part);
    if (says(ENEMY)) side = 'theirs'; else if (says(OURS)) side = 'ours';
    let ults = find(words.ultRe, words.ults, part);
    let heroes = find(words.heroRe, words.heroes, part).filter(h => !ults.some(u => h.at >= u.at && h.end <= u.end));
    ults = ults.filter(u => !(u.word === 'bomb' && ults.some(o => o !== u && o.end >= u.end && o.at <= u.at)));
    const generic = /\bult(?:imate|s|ed)?\b/.test(part);

    // "bubble", "walls" and similar words only count when that hero is in the match.
    ults = ults.filter(u => lineup.ours.has(u.hero) || lineup.theirs.has(u.hero));
    const inPlay = h => lineup.ours.has(h) || lineup.theirs.has(h);
    const bare = part.replace(words.heroRe, ' ').replace(words.ultRe, ' ');
    const has = re => re.test(bare);

    const percentHit = bare.match(RE.percent);
    const percent = percentHit ? Number(percentHit[1] ?? percentHit[2]) : null;
    const etaHit = bare.match(RE.eta);
    const eta = etaHit ? Number(etaHit[1] ?? etaHit[2]) : null;
    const hold = has(RE.hold), counter = ults.length > 1 && RE.answer.test(part.slice(ults[0].end, ults[1].at));
    const combo = ults.length > 1 && !/[a-z0-9]/.test(bare.replace(/\band\b/g, ''));
    const continues = listed && ults.length && !/[a-z0-9]/.test(bare.replace(/\b(and|also|too|plus|maybe)\b/g, ''));
    const intent = !continues && (hold || counter || (ults.length && has(RE.use) && !has(ENEMY)) || combo);

    const pickSide = hero => {
      const ours = lineup.ours.has(hero), theirs = lineup.theirs.has(hero);
      if (ours && theirs) return side ? { side, sure: true } : { side: lineup.own === hero ? 'ours' : 'theirs', sure: false };
      return { side: theirs ? 'theirs' : 'ours', sure: ours || theirs };
    };

    // Ultimate claims: something that is either true or false in the log.
    const named = ults.length ? ults : heroes.filter(h => inPlay(h.hero) && (generic || (percent !== null && percent >= 10 && percent <= 100)));
    const mine = !named.length && percent !== null && percent >= 10 && percent <= 100 && /\bi'?m\b|\bi am\b|\bmy\b/.test(part) && lineup.own ? [{ hero: lineup.own, at: 0, mine: true }] : [];
    if (counter) {
      const [first, second] = ults;
      if (lineup.ours.has(first.hero)) {
        if (lineup.theirs.has(second.hero)) call.ults.push({ hero: first.hero, intent: 'answer', to: second.hero });
        else call.ults.push({ hero: first.hero, intent: 'use' }, { hero: second.hero, intent: 'use' });
        call.tags.add('ult plan');
        if (/\bi have\b|\bi've got\b/.test(part)) call.claims.push({ hero: first.hero, state: 'ready', value: null, side: 'ours', sure: true, offset: position / Math.max(1, text.length) });
      }
    } else if (intent && ults.length) {
      for (const u of ults) if (lineup.ours.has(u.hero)) call.ults.push({ hero: u.hero, intent: hold ? 'hold' : 'use' });
      if (ults.some(u => lineup.ours.has(u.hero))) call.tags.add('ult plan');
    } else if (!says(RE.maybe)) for (const [i, u] of [...named, ...mine].entries()) {
      const near = part.slice(u.end ?? 0, named[i + 1]?.at).match(RE.percent), percent = near ? Number(near[1] ?? near[2]) : named.length > 1 ? null : percentHit ? Number(percentHit[1] ?? percentHit[2]) : null;
      let state = null, value = null;
      if (percent !== null && percent >= 10 && percent <= 100 && !(eta !== null && eta === percent)) { state = 'percent'; value = percent; }
      else if (eta !== null) { state = 'eta'; value = eta; }
      else if (has(RE.absent)) state = 'absent';
      else if (has(RE.used)) state = 'used';
      else if (has(RE.soon)) state = 'soon';
      else if (has(RE.has)) state = 'ready';
      else if (continues) state = listed;
      if (state === 'ready' && says(RE.later)) state = 'next';
      const which = u.mine ? { side: 'ours', sure: true } : pickSide(u.hero);
      if (state) {
        listed = state === 'percent' || state === 'eta' ? null : state;
        call.claims.push({ hero: u.hero, state, value, ...which, offset: position / Math.max(1, text.length) });
        call.tags.add(which.side === 'theirs' ? 'ult track' : 'ult status');
      } else if (ults.length) { call.tags.add('ult react'); (call.spotted ??= []).push({ hero: u.hero, side: which.side }); }
    }

    // Targets
    for (const h of heroes) {
      if (!lineup.theirs.has(h.hero) || named.includes(h) && percent !== null) continue;
      const before = part.slice(0, h.at), after = part.slice(h.end);
      if (RE.dead.test(after) && !ults.length || /\b(got|killed|picked)\s+(?:the |their )?$/.test(before)) { call.dead.push(h.hero); call.tags.add('status'); continue; }
      if (!ults.length && !generic && (RE.aim.test(before) || RE.weak.test(after) || part.replace(words.heroRe, '').trim() === '')) {
        if (/\bon me\b|\bon us\b/.test(after)) continue;
        call.targets.push(h.hero); call.tags.add('target');
      }
    }
    if (says(RE.leave)) call.tags.add('reset');
    else if (says(RE.engage)) call.tags.add('engage');
    if (says(RE.peel)) call.tags.add('peel');
    if (says(RE.cooldown) && !named.length) call.tags.add('cooldown');
    if (says(RE.place) && !call.tags.has('target')) call.tags.add('info');
    if (/\bi'm (?:dead|down|one|1|low)\b|\b(?:one|two|1|2) down\b|\bwe're (?:up|down)\b/.test(part)) call.tags.add('status');
    if (says(RE.plan)) call.planning = true;
    if (says(RE.timing)) call.timing = true;
  }
  if (RE.exit.test(text)) call.exit = true;
  if (RE.ack.test(text)) { call.ack = true; if (!call.tags.size) call.tags.add('confirm'); }
  if (call.exit && /\bif\b/.test(text)) call.tags.delete('reset');
  return call;
}

export const TAGS = {
  'ult track': 'Enemy ults', 'ult status': 'Our ults', 'ult plan': 'Ult plan', target: 'Target', engage: 'Engage', reset: 'Reset',
  peel: 'Peel', cooldown: 'Cooldown', info: 'Info', status: 'Status', confirm: 'Confirm', 'ult react': 'Ult reaction'
};
