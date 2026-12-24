// Accepts the transcript shapes teams actually end up with. One file per speaker, or one combined file.
const clean = s => String(s ?? '').replace(/\s+/g, ' ').trim();

// Craig names tracks "1-blue_bee.flac"; transcribers keep the stem.
export function speakerFromFile(name) {
  const stem = String(name).split(/[\\/]/).pop().replace(/(\.(json|srt|vtt|txt|flac|aac|ogg|oga|opus|wav|mp3|m4a))+$/i, '');
  return stem.replace(/^\d+-/, '') || 'Speaker';
}

const stamp = s => {
  const p = s.trim().replace(',', '.').split(':').map(Number);
  return p.reduce((a, b) => a * 60 + b, 0);
};

function captions(text, fallback) {
  const out = [];
  for (const block of text.replace(/^\uFEFF/, '').replace(/\r/g, '').split(/\n\s*\n/)) {
    const lines = block.split('\n');
    const i = lines.findIndex(l => l.includes('-->'));
    if (i < 0) continue;
    const [from, to] = lines[i].split('-->');
    let body = lines.slice(i + 1).join(' '), speaker = fallback;
    const voice = body.match(/<v(?:\.[^\s>]+)?\s+([^>]+)>/), label = body.match(/^\s*\[?([\w .#-]{1,32})\]?:\s+/);
    if (voice) speaker = voice[1]; else if (label) { speaker = label[1]; body = body.slice(label[0].length); }
    body = clean(body.replace(/<[^>]*>/g, ''));
    if (body) out.push({ speaker, start: stamp(from), end: stamp(to.trim().split(/\s+/)[0]), text: body });
  }
  return out;
}

export function parseTranscript(text, filename = '') {
  const fallback = speakerFromFile(filename);
  const name = filename.toLowerCase();
  let segments = [], startedAt = null, tool = '';
  if (/^\s*[{[]/.test(text)) {
    const data = JSON.parse(text);
    if (Array.isArray(data.speakers)) {
      tool = 'Voice Stat'; startedAt = data.startedAt || null;
      for (const s of data.speakers) for (const x of s.segments || []) segments.push({ speaker: s.name, start: x.start, end: x.end, text: clean(x.text) });
    } else if (Array.isArray(data.transcription)) {
      tool = 'whisper.cpp';
      segments = data.transcription.map(x => ({ speaker: fallback, start: x.offsets.from / 1000, end: x.offsets.to / 1000, text: clean(x.text) }));
    } else {
      tool = 'Whisper';
      const list = Array.isArray(data) ? data : data.segments;
      if (!Array.isArray(list)) throw new Error('This JSON has no transcript segments in it.');
      segments = list.map(x => ({ speaker: x.speaker || fallback, start: x.start, end: x.end, text: clean(x.text) }));
    }
  } else if (name.endsWith('.srt') || name.endsWith('.vtt') || text.includes('-->')) { tool = 'captions'; segments = captions(text, fallback); }
  else throw new Error('Not a transcript this page can read. Use JSON, SRT or VTT.');
  segments = segments.filter(s => s.text && Number.isFinite(s.start) && Number.isFinite(s.end) && s.end >= s.start)
    .filter(s => !/^[\[(](blank_audio|music|silence|applause|laughter)[\])]$/i.test(s.text));
  return { tool, startedAt, segments };
}

const key = s => String(s).toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
function likeness(a, b) {
  a = key(a); b = key(b);
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length > 2 && b.length > 2 && (a.includes(b) || b.includes(a))) return .8;
  const grams = s => new Set([...s].slice(1).map((c, i) => s[i] + c));
  const x = grams(a), y = grams(b);
  return 2 * [...x].filter(g => y.has(g)).length / Math.max(1, x.size + y.size);
}

// Best one-to-one guess of which player each voice belongs to. The coach can change any of them.
export function matchRoster(speakers, log) {
  const pairs = speakers.flatMap(s => log.players.map(p => ({ s, p: p.name, score: likeness(s, p.name) }))).filter(x => x.score > .45).sort((a, b) => b.score - a.score);
  const roster = {}, taken = new Set();
  for (const { s, p } of pairs) if (!(s in roster) && !taken.has(p)) { roster[s] = p; taken.add(p); }
  for (const s of speakers) roster[s] ??= null;
  return roster;
}
