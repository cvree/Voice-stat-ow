// Reads the four parts of a fight call: what we do, when it starts, where it happens, and what we do if it goes another way.
// Fixed rules only. Each part keeps the words that earned it, so a player can always check it.
import { digits } from '../room/calls.js';
import { buildWords, plain } from '../room/words.js';

export const tidy = text => digits(plain(text).replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim());

const PLACE = 'main|left|right|high ground|low ground|high|low|top|bottom|choke|stairs|upstairs|downstairs|point|cart|payload|site|room|bridge|corner|courtyard|garden|gate|doorway|door|tunnel|roof|balcony|ledge|platform|under|underneath|inside|outside|pillar|hut|church|temple|well|spawn|side|flank|angle|off ?angle|corridor|hallway|alley|street|market|window side';
const OUR_MOVE = 'play|playing|fight|fighting|hold|holding|take|taking|go|going|push|pushing|kite|kiting|walk|walking|set up|setting up|stay|staying|meet|group|start|starting|come|coming|peek|peeking|rotate|rotating|back|swing|open|jump|dive|poke|poking|stand|move|moving|run|look|be|get|sit|put|drop|dropping|rush|brawl|bait|collapse|sneak|pinch|split|rotating|fall back|heal';
const ULT = buildWords().ultRe.source;
const US = /\b(i|i'm|i'll|i've|we|we're|we'll|let's|lets|us|me|you|your|you're|guys)\b/;
const THEM = /\b(they|they're|they'll|he|he's|she|she's|their|enemy|enemies|someone|one of them)\b/;

const RE = {
  // Words that look like a place and are not one.
  notPlace: /\b(?:all|you're|that's|yeah|is that) right\b|\bright (?:now|away|there|here|after|before|as|when|on)\b|\bright\?|\bmain (?:tank|support|heal|healer|dps)\b|\bon top of\b|\b(?:one|two|1|2|3|4|just|only|time|nothing|anyone|he|she|they|who|seconds) left\b|\bleft (?:alone|over|him|her|them|me|us|it)\b|\b(?:good|great|fair|the whole|what's the|no) point\b|\bpoint (?:is|being)\b|\bso (?:low|high)\b|\b(?:he's|she's|i'm|rein|very|really|pretty|genji|is) low\b|\bhigh noon\b|\ba bit (?:low|high)\b|\b(?:cart|payload|gate|door)(?:'s)? (?:stops?|moves?|moving|opens?|is)\b/g,
  place: new RegExp(`\\b(${PLACE})\\b`),
  move: new RegExp(`\\b(${OUR_MOVE})\\b`),
  // "when Rein swings", "once they use suzu", "after nano comes out", "wait for the dash"
  when: /\b(when|once|as soon as|the moment|the second|after|until|till|whenever|wait for|waiting for|wait till|wait until)\s+(?!me\b|us\b|we (?:just|had|have)\b|5\b|five\b|everyone\b|did\b|is\b|are\b|do\b|does\b|was\b|again\b|that\b|this\b|all$|(?:the )?(?:last|next) fight)([a-z0-9'. ]{2,})/,
  // "Let him reload first, then peek."
  order: /\blet (?:him|her|them|it|[a-z]+) .*\b(?:first|and then|then)\b/,
  // "On Winston's jump we go."
  theirs: /\b(?:on|off) (?:[a-z]+'s|my|your) [a-z]+ (?:we|you|i|i'm|everyone)\b/,
  cue: /\b(?:on|off) (?:my|your|his|her|the|[a-z]+'s) (?:call|go|jump|swing|dive|mark|peek|peak|dash|leap|speed|count|charge|nade|hook|engage|shot|pick|sleep)\b/,
  count: /\b(?:3|three)\W+(?:2|two)\W+(?:1|one)\b|\b(?:go|going|we go|ult|ulting|jump|jumping|swing|dive|now) in (?:3|three|2|two)\b|\b(?!respawning|coming|being)[a-z]+ing in (?:3|three|2|two)\b/,
  // Looking back, or wishing: "if I had cooldowns we win that".
  wish: /\bif (?:only|i had|we had|we just|i just|that|you say)\b/,
  if: /\b(if|unless|otherwise|worst case|or else)\b/,
  past: /\bremember\b|\b(?:when|once|after|until) (?:i|we|he|she|they|that|it) (?:\w+ )?(?:was|were|had|did|died|used|got|went|killed|pulsed|slept|happened|lost|won|swapped|tried)\b|\b(used|had|was|were|did|didn't|died|got|killed)\b.*\b(after|when|once)\b/,
  then: /\b(we|i|i'm|i'll|let's|just|you|don't|go|back|push|kite|leave|reset|hold|wait|peel|fall|swap|play|turn|run|use|ignore|shoot|kill|hit)\b/,
  strong: /\b(ult|mine|pop|popping|go|going|we go|push|jump|dive|swing|speed|in)\b/,
  // Our own ultimate with something to do: "I'll nano you", "do beat and blade together", "I'm thinking Bob".
  ult: new RegExp(`\\b(?:i'll|i'm|i|we|let's|lets|gonna|going to|then|and|do|use|drop|pop|wait for|save|keep|hold|lead with|open with|my) (?:my |the |just |gonna |going to |use |thinking |use the |drop |pop |hold |do |want to )*${ULT}`),
  leadUlt: new RegExp(`^(?:okay |ok |so |then |just )*${ULT} (?:when|once|after|as soon as|on|into|and|first|for|if|then|with)\\b`),
  approach: /\b(?:we|let's|lets|i'll|just|and|then|can we|i want to|gonna|going to|we're|to)\s+(?:\w+ )?(start|wait|play it|play slow|go for|kill|stack|survive|stay together|turn|back up|disengage|force|bait|trade|focus|take their|kite|kiting|peel|bait|baiting|rush|rushing|dive|diving|brawl|poke|poking|spam|pinch|split|isolate|walk (?:them|in|up)|speed|engage|commit|push|pressure|farm|stall|collapse|sneak|drop on)\b/,
  bare: /^(?:okay |ok |alright |so |just |then |and |please )*(kite|peel|bait|rush|dive|brawl|poke|spam|pinch|stall|push|collapse|stack|group|turn|survive|save|trade)\b/,
  start: /\b(?:start|open|lead|begin) (?:with|on)\b|\bplay (?:for|around)\b|\b(?:first|priority|win con|win condition)\b/,
  mood: /\b(scrappy|play secure|secure (?:it|this|the)|stay secure|don't force|do not force|full disengage|no commit|don't commit|save (?:everything|ults)|saving everything|play (?:slow|safe))\b/,
  commit: /\b(?:i'm|i am|i'll|i will|i can|i'm going to|i'm gonna)\s+(?:going to |gonna |just )?(fight|fighting|stop|stopping|peel|peeling|take|taking|hold|holding|watch|watching|mark|marking|pocket|pocketing|cover|covering|stay|staying|block|blocking|help|helping|solo|body ?block|keep an eye|deal with)\b|\bi got (?:the|their) [a-z]+ (?:i'm|i'll|you)\b|\b(?:pocket|speed|bubble|suzu|lamp|heal|follow) me\b/,
  ask: /^(?:okay |ok |so |hey |alright |\w+ )?(?:(?:where|what|when|who|how) (?:do|are|should|will|can|does|is) (?:you|we|i)\b|(?:are|should|do) we\b|you (?:want|need) me to\b|what's our\b|who has (?:the )?next|what's the (?:plan|call)|(?:do you|you) want\b|call (?:it )?when(?:ever)? you|what (?:are we|we) doing|your call\b|you have (?:it|ult)\b)/,
  nameless: /\b(?:i don't know|i think maybe|maybe|or main|not sure)\b/
};

const STATE = /\b(?:i|we|they|he|she) (?:have|has|had|got|need)\b|\b(?:used|percent|almost|close|(?<!as )soon|\d\d)\b/;
const clauses = text => text.split(/[.;!?]+|,|\bbut\b/).map(s => s.trim()).filter(Boolean);

function placeIn(part) {
  const p = part.replace(RE.notPlace, ' ');
  const at = p.search(RE.place);
  if (at < 0 || !RE.move.test(p)) return null;
  const before = p.slice(0, at);
  // "He's top right" tells us about them. "Let's play top right" is where we fight.
  if (/\b(?:saw|see|hear|heard)\b/.test(before) || THEM.test(before) && !US.test(before)) return null;
  if (!US.test(p) && !new RegExp(`^(?:okay |so |just |and |then |[a-z.]+ )?(?:${OUR_MOVE})\\b`).test(p)) return null;
  return p.match(RE.place)[1];
}

/** read: what readCall found in the same line, when there is one. */
export function readFight(raw, read = {}) {
  const text = tidy(raw), asks = /\?\s*$/.test(raw) && !/^(?:can|should) we\b/.test(text) || RE.ask.test(text), found = {};
  const branch = text.search(RE.if), answers = branch < 0 ? '' : text.slice(branch);
  for (const part of clauses(text)) {
    const place = placeIn(part);
    if (place && !asks && !RE.nameless.test(text)) found.where ??= part;
    const cue = part.match(RE.cue), trigger = !RE.past.test(part) && part.match(RE.when);
    if (RE.order.test(part)) found.when ??= part;
    else if (RE.theirs.test(part)) found.when ??= part.match(RE.theirs)[0];
    else if (cue) found.when ??= cue[0];
    else if (trigger) found.when ??= trigger[0].trim();
    // What follows "if" is the way out, not the plan.
    if (!asks && !answers.includes(part) && (RE.approach.test(part) || RE.bare.test(part) || RE.start.test(part) || RE.mood.test(text) || (RE.ult.test(part) || RE.leadUlt.test(part)) && !STATE.test(text))) found.what ??= part;
  }
  if (branch >= 0 && !asks && !RE.wish.test(text)) {
    const rest = text.slice(branch), words = rest.split(' ').length;
    // The answer can come first: "back out if Quill dies".
    if (words > 3 && RE.then.test(rest.replace(/^(?:if|unless) \S+/, '')) || branch > 3 && RE.then.test(text.slice(0, branch)) && words > 2) {
      found.if = rest;
      const answer = rest.split(/,|\bthen\b/).slice(1).join(' ') || rest.replace(/^if (?:\S+ ){1,3}/, '');
      if (THEM.test(rest) && (/\b(?:mine|pop|popping|ult)\b/.test(answer) || read.ults?.length) && RE.strong.test(answer)) found.when ??= rest;
    }
  }
  if (read.ults?.length) found.what ??= text;
  // "When they wall, I'm molten core."
  if (found.when && read.spotted?.length && /\b(?:i'm|i'll|i|we)\b/.test(text)) found.what ??= text;
  if (read.targets?.length && read.planning) found.what ??= text;
  return {
    ...found,
    parts: ['what', 'when', 'where', 'if'].filter(k => found[k]),
    count: RE.count.test(text),
    commit: RE.commit.test(text) && !read.ults?.length,
    ask: asks && RE.ask.test(text)
  };
}
