// What players say, mapped to hero names as they appear in the log.
// [log name, role, spoken names, ultimate names]. Newer heroes without a settled ult nickname use "<hero> ult".
const TABLE = [
  ['Ana', 'support', 'ana|anna|onna', 'nano|nano boost'],
  ['Anran', 'damage', 'anran', 'vermillion|vermilion'],
  ['Ashe', 'damage', 'ashe|ash', 'bob'],
  ['Baptiste', 'support', 'baptiste|bap|batiste', 'window|amp matrix'],
  ['Bastion', 'damage', 'bastion', 'artillery'],
  ['Brigitte', 'support', 'brigitte|brig|bridget', 'rally'],
  ['Cassidy', 'damage', 'cassidy|cass|cas|cree', 'high noon|deadeye|dead eye'],
  ['D.Mon', 'tank', 'd.mon|dmon|demon', 'limit break'],
  ['D.Va', 'tank', 'd.va|dva|diva', 'dva bomb|diva bomb|self destruct|bomb'],
  ['Domina', 'tank', 'domina', 'panopticon|panop'],
  ['Doomfist', 'tank', 'doomfist|doom', 'meteor strike|meteor'],
  ['Echo', 'damage', 'echo', 'duplicate|copy'],
  ['Emre', 'damage', 'emre', 'override'],
  ['Freja', 'damage', 'freja|freya', 'bola'],
  ['Genji', 'damage', 'genji|genj', 'blade|dragonblade|dragon blade'],
  ['Hanzo', 'damage', 'hanzo', 'dragons|dragonstrike'],
  ['Hazard', 'tank', 'hazard', 'downpour'],
  ['Hudson', 'damage', 'hudson', ''],
  ['Illari', 'support', 'illari|ilari', 'captive sun|sun'],
  ['Jetpack Cat', 'support', 'jetpack cat|jet cat|jetcat|cat', 'catnapper|catnap'],
  ['Junker Queen', 'tank', 'junker queen|queen|jq', 'rampage'],
  ['Junkrat', 'damage', 'junkrat|junk', 'tire|riptire'],
  ['Juno', 'support', 'juno', 'orbital ray|orbital|ray'],
  ['Kiriko', 'support', 'kiriko|kiri', 'kitsune rush|kitsune|rush|fox'],
  ['Lifeweaver', 'support', 'lifeweaver|weaver', 'tree of life|tree'],
  ['Lúcio', 'support', 'lúcio|lucio|lu', 'sound barrier|beat|beats|drop the beat'],
  ['Mauga', 'tank', 'mauga', 'cage fight|cage'],
  ['Mei', 'damage', 'mei', 'blizzard|blizz'],
  ['Mercy', 'support', 'mercy', 'valkyrie|valk'],
  ['Mizuki', 'support', 'mizuki', 'kekkai sanctuary|kekkai|sanctuary'],
  ['Moira', 'support', 'moira', 'coalescence|coal|coalesence'],
  ['Orisa', 'tank', 'orisa', 'terra surge|surge'],
  ['Pharah', 'damage', 'pharah|farah|phara', 'barrage'],
  ['Ramattra', 'tank', 'ramattra|ram', 'annihilation'],
  ['Reaper', 'damage', 'reaper', 'blossom|death blossom'],
  ['Reinhardt', 'tank', 'reinhardt|rein|rhine|rain', 'shatter|earthshatter'],
  ['Roadhog', 'tank', 'roadhog|hog', 'whole hog'],
  ['Shion', 'damage', 'shion', 'satsuriku spree|satsuriku|spree'],
  ['Sierra', 'damage', 'sierra', 'trailblazer'],
  ['Sigma', 'tank', 'sigma|sig', 'flux|gravitic flux'],
  ['Sojourn', 'damage', 'sojourn|soj|sojurn', 'overclock'],
  ['Soldier: 76', 'damage', 'soldier 76|soldier|76', 'visor|tactical visor'],
  ['Sombra', 'damage', 'sombra', 'emp|e.m.p'],
  ['Symmetra', 'damage', 'symmetra|sym', 'sym wall|photon barrier'],
  ['Torbjörn', 'damage', 'torbjörn|torbjorn|torb', 'molten core|molten'],
  ['Tracer', 'damage', 'tracer', 'pulse bomb|pulse'],
  ['Vendetta', 'damage', 'vendetta', 'sundering blade|sundering'],
  ['Venture', 'damage', 'venture', 'tectonic shock|tectonic'],
  ['Widowmaker', 'damage', 'widowmaker|widow', 'infra sight|walls'],
  ['Winston', 'tank', 'winston|monkey|monke', 'primal rage|primal'],
  ['Wrecking Ball', 'tank', 'wrecking ball|ball|hammond', 'minefield|mines'],
  ['Wuyang', 'support', 'wuyang|wu yang', 'tidal blast|tidal'],
  ['Zarya', 'tank', 'zarya', 'grav|graviton'],
  ['Zenyatta', 'support', 'zenyatta|zen', 'trans|transcendence']
];

export const plain = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const ROLE = Object.fromEntries(TABLE.map(r => [r[0], r[1]]));
export const ULT_NAME = Object.fromEntries(TABLE.map(r => [r[0], r[3].split('|')[0] || 'ult']));
ULT_NAME['D.Va'] = 'bomb'; ULT_NAME['Kiriko'] = 'kitsune'; ULT_NAME['Lúcio'] = 'beat'; ULT_NAME['Juno'] = 'orbital'; ULT_NAME['Illari'] = 'captive sun';
ULT_NAME['Wuyang'] = 'tidal'; ULT_NAME['Lifeweaver'] = 'tree'; ULT_NAME['Winston'] = 'primal'; ULT_NAME['Tracer'] = 'pulse'; ULT_NAME['Cassidy'] = 'high noon';

// extra: team slang, { word: { hero, ult } }. logHeroes: names seen in the log that this table does not know yet.
export function buildWords(logHeroes = [], extra = {}) {
  const heroes = new Map(), ults = new Map();
  for (const [name, , spoken, ult] of TABLE) {
    for (const s of spoken.split('|')) heroes.set(plain(s), name);
    for (const u of ult.split('|')) if (u) ults.set(plain(u), name);
  }
  for (const h of logHeroes) if (![...heroes.values()].includes(h)) heroes.set(plain(h), h);
  for (const [word, v] of Object.entries(extra)) (v.ult ? ults : heroes).set(plain(word), v.hero);
  const pattern = map => new RegExp(`(?<![a-z0-9])(${[...map.keys()].sort((a, b) => b.length - a.length).map(escape).join('|')})(?:'?s)?(?![a-z0-9])`, 'g');
  return { heroes, ults, heroRe: pattern(heroes), ultRe: pattern(ults) };
}
