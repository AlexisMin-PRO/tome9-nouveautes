// Un nom par maison d'édition : « Glénat », et non « Éditions Glénat », « Glénat comics » ou « Glénat jeunesse ».
import { normalize } from './notice.mjs';

/** Dans cet ordre : un label connu passe avant sa maison, « Kana-Dargaud-Lombard » est Kana. */
const HOUSES = [
  ['Kana', /\bkana\b/], ['Delcourt/Tonkam', /delcourt tonkam|tonkam delcourt/], ['Tonkam', /\btonkam\b/], ['Akata', /^(ed(itions)? )?akata( editions)?$/],
  ['Delcourt', /\bdelcourt\b/], ['Soleil', /^soleil\b|\beditions soleil\b|\bsoleil (manga|productions?)\b|\bmc productions\b/], ['Pika', /\bpika\b/], ['Nobi nobi !', /\bnobi nobi\b/],
  ['Panini', /\bpanini\b|^marvel france/], ['Vega', /\bvega\b/], ['Vents d’Ouest', /\bvents d ouest\b/], ['Treize étrange', /\btreize etrange\b/],
  ['Glénat', /\bglenat\b/], ['Lucky Comics', /\blucky (comics|productions)\b/], ['Marsu Productions', /\bmarsu\b/], ['Dupuis', /\bdupuis\b/],
  ['Urban Comics', /^urban( comics| china| kids| link| graphic| strips)?\b/], ['Le Lombard', /\blombard\b/], ['Dargaud', /\bdargaud\b/], ['Fluide glacial', /\bfluide glacial\b|^(ed(itions)? )?audie$/],
  ['Sakka', /\bsakka\b/], ['Jungle', /\bjungle\b/], ['KSTR', /\bkstr\b/], ['Casterman', /\bcasterman\b/], ['Kurokawa', /\bkurokawa\b/], ['Crunchyroll', /\bcrunchyroll\b/], ['Kazé', /\bkaze\b/],
  ['Ki-oon', /\bki oon\b/], ['Doki-Doki', /\bdoki doki\b/], ['Bamboo', /\bbamboo\b/], ['Grand Angle', /^grand angle\b/], ['Meian', /\bmeian\b/],
  ['Les Humanoïdes associés', /\bhumanoides\b/], ['Clair de lune', /\bclair de lune\b/], ['Futuropolis', /\bfuturopolis\b/], ['Asuka', /\basuka\b/],
  ['Sarbacane', /\bsarbacane\b/], ['Komikku', /\bkomikku\b/], ['Mangetsu', /\bmangetsu\b/], ['BD Kids', /\bbd kids\b/], ['L’Association', /^l association$/],
  ['Ototo', /\bototo\b/], ['Taifu', /\btaifu\b/], ['Ankama', /\bankama\b/], ['Paquet', /\bpaquet\b/], ['Petit à petit', /\bpetit a petit\b/], ['Rue de Sèvres', /\brue de sevres\b/],
  ['Mosquito', /\bmosquito\b/], ['Lapin', /\blapin\b/], ['Les Requins marteaux', /\brequins marteaux\b/], ['Le Lézard noir', /\blezard noir\b/], ['Cornélius', /\bcornelius\b/],
  ['Gallimard', /\bgallimard\b/], ['Michel Lafon', /\b(michel|m) lafon\b/], ['Albin Michel', /\b(albin|a) michel\b/], ['Hachette', /\bhachette\b/], ['Milan', /^milan\b/], ['Bayard', /\bbayard\b/],
  ['Bliss', /^bliss\b/], ['Noeve Grafx', /\bnoeve\b/], ['H2T', /\bh2t\b/], ['Albert René', /\balbert rene\b/], ['Blake et Mortimer', /\bblake (et )?mortimer\b/], ['404', /^404\b/], ['IMHO', /\bimho\b/], ['Aedena', /\baedena\b/], ['Zéphyr BD', /^zephyr\b/], ['Fleurus', /\bfleurus\b/], ['Little Urban', /^little urban\b/], ['Moulinsart', /\bmoulinsart\b/],
  ['Semic', /\bsemic\b/], ['Flammarion', /\bflammarion\b/],
];
const PLACE = /^(paris|bruxelles|grenoble|s n|sn|ed|editions?)$/;
const tidy = (text) => text.replace(/^(les |l’)?(éditions?|éd\.?)\s+(du |de la |des |de l’|de |d’)?/i, '').replace(/\s+(éditions?|éd\.?)$/i, '').trim();
const seen = new Map();

export function publisherName(raw) {
  const key = normalize(raw ?? '');
  if (!key || PLACE.test(key)) return '';
  const house = HOUSES.find(([, pattern]) => pattern.test(key));
  if (house) return house[0];
  const short = tidy(raw) || raw;
  const same = normalize(short).replace(/^(les|le|la|l) /, '');
  if (!seen.has(same)) seen.set(same, short.charAt(0).toUpperCase() + short.slice(1));
  return seen.get(same);
}
