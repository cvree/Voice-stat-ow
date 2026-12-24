// Hero and map names as the log writes them, matched to the picture files in assets/art.
export const FACE = {
  Ana: 'ana', Anran: 'anran', Ashe: 'ashe', Baptiste: 'bap', Bastion: 'bastion', Brigitte: 'brig', Cassidy: 'cass', 'D.Mon': 'dmon', 'D.Va': 'dva', Domina: 'domina',
  Doomfist: 'doomfist', Echo: 'echo', Emre: 'emre', Freja: 'freja', Genji: 'genji', Hanzo: 'hanzo', Hazard: 'hazard', Illari: 'illari', 'Jetpack Cat': 'jetcat',
  'Junker Queen': 'jq', Junkrat: 'junkrat', Juno: 'juno', Kiriko: 'kiriko', Lifeweaver: 'lw', Lúcio: 'lucio', Mauga: 'mauga', Mei: 'mei', Mercy: 'mercy', Mizuki: 'mizuki',
  Moira: 'moira', Orisa: 'orisa', Pharah: 'pharah', Ramattra: 'ram', Reaper: 'reaper', Reinhardt: 'rein', Roadhog: 'hog', Shion: 'shion', Sierra: 'sierra', Sigma: 'sigma',
  Sojourn: 'sojourn', 'Soldier: 76': 'soldier', Sombra: 'sombra', Symmetra: 'sym', Torbjörn: 'torb', Tracer: 'tracer', Vendetta: 'vendetta', Venture: 'venture',
  Widowmaker: 'widow', Winston: 'winston', 'Wrecking Ball': 'ball', Wuyang: 'wuyang', Zarya: 'zarya', Zenyatta: 'zen'
};
export const MAPS = {
  Aatlis: 'aatlis', 'Antarctic Peninsula': 'antarctic', 'Blizzard World': 'blizzworld', Busan: 'busan', 'Circuit Royal': 'circuit', Colosseo: 'colosseo', Dorado: 'dorado',
  Eichenwalde: 'eich', Esperança: 'esperanca', 'Watchpoint: Grímsvötn': 'grimsvotn', 'Neon Junction': 'neonjunction', 'Watchpoint: Gibraltar': 'gibraltar', Havana: 'havana', Hollywood: 'hollywood', Ilios: 'ilios', Junkertown: 'junkertown',
  "King's Row": 'kingsrow', 'Lijiang Tower': 'lijiang', Midtown: 'midtown', Nepal: 'nepal', 'New Junk City': 'njc', 'New Queen Street': 'nqs', Numbani: 'numbani', Oasis: 'oasis',
  Paraíso: 'paraiso', Rialto: 'rialto', 'Route 66': 'route66', Runasapi: 'runasapi', Samoa: 'samoa', 'Shambali Monastery': 'shambali', Suravasa: 'suravasa'
};
const ROOT = '../assets/art/';
export const face = hero => FACE[hero] ? `${ROOT}face/${FACE[hero]}.webp` : null;
export const cut = hero => FACE[hero] ? `${ROOT}cut/${FACE[hero]}.webp` : null;
export const mapArt = name => `${ROOT}map/${MAPS[name] || Object.entries(MAPS).find(([n]) => String(name).startsWith(n))?.[1] || 'gibraltar'}.webp`;
