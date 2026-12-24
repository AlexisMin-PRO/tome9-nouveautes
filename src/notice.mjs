// Lit une notice BnF : ce qu'elle dit, sans la rapprocher des autres.

export const clean = (text = '') =>
  text
    // Marques MARC qui encadrent l'article initial ignoré au tri.
    .replace(/&#1(?:36|37|52|56);/g, '')
    .replace(/[\u0000-\u001f\u0080-\u009f]/g, '')
    .replace(/&amp;/g, '&')
    .normalize('NFC')
    .replace(/'/g, '’')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/([^.])\.$/, '$1')
    .trim();

export const normalize = (text = '') =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

export function isbn13(value = '') {
  const digits = value.toUpperCase().replace(/[^0-9X]/g, '');
  if (/^97[89]\d{10}$/.test(digits)) return digits;
  if (!/^\d{9}[\dX]$/.test(digits)) return undefined;
  const start = `978${digits.slice(0, 9)}`;
  const sum = [...start].reduce((total, digit, i) => total + Number(digit) * (i % 2 ? 3 : 1), 0);
  return `${start}${(10 - (sum % 10)) % 10}`;
}

const ASIAN = new Set(['jpn', 'kor', 'chi']);
const MANGA_PUBLISHERS =
  /\b(kana|asuka|ki oon|pika|kurokawa|tonkam|akata|doki doki|komikku|ototo|noeve|mangetsu|vega|crunchyroll|kaze|meian|nobi|manga)\b/;
const COMICS_PUBLISHERS = /\b(urban comics|panini)\b/;
const KIOSK = /\b(hachette collections?|altaya|eaglemoss)\b/;
/** Réservé aux adultes : hors de propos dans un catalogue ouvert à tous. */
const ADULT = /\b(hentai|erotique|erotiques|erotic|erotix|porn pop|pornographique|pornographiques|taifu|hot manga|sexe|canicule)\b/;
const ADULT_TITLES = new Set(['roses et champagne', 'dangerous convenience store', 'love is an illusion']);
const ART_BOOK = /\b(color walk|art ?book|(livre|recueil) d illustrations?)\b/;
/** Produits dérivés, revues et recueils promotionnels. */
const NOT_A_WORK =
  /\b(artbook|art book|calendrier|agenda|coloriage|coloriages|fan book|fanbook|catalogue|journal de spirou|cahier d activites)\b/;

const ROMAN = { i: 1, v: 5, x: 10, l: 50 };
export function roman(text) {
  const letters = text.toLowerCase();
  if (!/^(?=[ivxl])(xl|l?x{0,3})(ix|iv|v?i{0,3})$/.test(letters)) return undefined;
  return [...letters].reduce(
    (total, letter, i) =>
      total + (ROMAN[letter] < (ROMAN[letters[i + 1]] ?? 0) ? -ROMAN[letter] : ROMAN[letter]),
    0,
  );
}

const YEAR = /^(19|20)\d\d$/;
/**
 * Numéro imprimé : « 5 », « Tome X », « 5-6 », « 4, 2 » (cycle 4, tome 2), « 1986, II » (année).
 * `sub` départage deux livres de même numéro ; `from` et `to` bornent un livre qui en réunit plusieurs.
 */
export function parseNumber(text = '') {
  const bare = normalize(text.replace(/[[\]]/g, '')).replace(/\b(\d+)(e|re|er|eme)\b/g, '$1');
  const found = bare
    .split(' ')
    .map((word) => (/^\d{1,4}$/.test(word) ? Number(word) : roman(word)))
    .filter((value) => value !== undefined);
  if (found.length === 0) return {};
  const [first, second] = found;
  if (YEAR.test(String(first))) return { year: first, sub: YEAR.test(String(second)) ? undefined : second };
  if (first === 0 || first > 300) return {};
  if (second > first && /\d\s*(?:-|–|\/|&|à|et)\s*\d/i.test(text)) return { from: first, to: found.at(-1) };
  return { number: first, sub: second && second < 100 ? second : undefined };
}

const RANGE = /\b(?:tomes?|volumes?|vol|t)\.? ?(\d+)\D{1,12}?(\d+)/i;
const ROLES = { '070': 'auteur', '010': 'auteur', 440: 'dessin', '040': 'dessin', 690: 'scénario' };
const credit = (text) =>
  clean(text)
    .replace(/[[\]]/g, '')
    .replace(/\.\.\.|…|et al\.?/g, '')
    .replace(/^(?:.{0,40}?\b(?:scénario|dessins?|textes?|illustrations?|auteurs?)\b(?: (?:et|&) \w+)*(?: de| par)?,? ?)/i, '');

/** Auteurs des zones 700 à 702, sinon ceux de la page de titre, sinon personne. */
function authorsOf(all, value) {
  const found = [];
  for (const field of [...all('700'), ...all('701'), ...all('702')]) {
    const roles = field.filter(([code]) => code === '4').map(([, role]) => role);
    const job = value(field, 'c');
    const role = roles.map((code) => ROLES[code]).find(Boolean);
    if (roles.length ? !role : job && !/auteur|illustrat|dessinat|scénar/i.test(job)) continue;
    const name = clean([value(field, 'b'), value(field, 'a')].filter(Boolean).join(' '));
    if (name && !found.some((author) => author.name === name)) found.push({ name, role: role ?? 'auteur' });
  }
  if (found.length) return found;
  const [title] = all('200');
  const mention = title.find(([code]) => code === 'f')?.[1] ?? '';
  if (/\bpubl|association|directeur|direction|préface|d’après|d'après/i.test(mention)) return [];
  return credit(mention)
    .split(/,| et | & |;/)
    .map((name) => clean(name))
    .filter((name) => name && name.length <= 40 && !/\d/.test(name))
    .slice(0, 3)
    .map((name) => ({ name, role: 'auteur' }));
}

const MENTION = /\b(integrale?s?|coffret|pack|edition|editions|collector|perfect|deluxe|luxe|ultimate|kanzenban|double|triple|tomes?|volumes?|vol|recit complet|one shot|hors serie|histoire du journal|noir et blanc|n b|cycle)\b/;

export function readNotice(record) {
  const all = (tag) => record.fields.filter(([t]) => t === tag).map(([, subfields]) => subfields);
  const value = (subfields, code) => subfields?.find(([c]) => c === code)?.[1];
  const values = (subfields, code) => (subfields ?? []).filter(([c]) => c === code).map(([, v]) => v);
  const [title] = all('200');
  if (!title) return null;
  const set = all('461')[0];
  const publisherFields = [...all('210'), ...all('214')];
  const publisher = normalize(publisherFields.map((field) => value(field, 'c') ?? '').join(' '));
  const collections = all('225').map((field) => ({
    title: clean(value(field, 'a')),
    number: values(field, 'v').join(', '),
  }));
  const collection = normalize(collections.map((c) => c.title).join(' '));
  const genre = normalize(all('608').map((field) => value(field, 'a') ?? '').join(' '));
  const languages = new Set(all('101').flatMap((field) => values(field, 'a')));
  const originals = all('101').flatMap((field) => values(field, 'c'));
  const names = values(title, 'a').map(clean).filter(Boolean);
  if (names.length === 0) names.push(clean(value(all('461')[0], 't')));
  if (!names[0]) return null;
  const subtitles = values(title, 'e').map(clean).filter(Boolean);
  const parts = values(title, 'i').map(clean).filter(Boolean);
  const labels = values(title, 'h').map(clean);
  const mentions = normalize([...subtitles, ...labels, ...parts.filter((p) => /^tomes? \d/i.test(p))].join(' '));

  let own = names[0];
  let series = clean(set && value(set, 't'));
  const packed = /^(coffret|pack)\b/i.test(own);
  if (packed) own = clean(own.replace(/^(coffret|pack)\s+/i, '').replace(/\s+\d+ (et|&|à) \d+$/i, '')) || own;
  if (packed && /^(coffret|pack)\b/i.test(series)) series = '';
  // « L'intégrale Tanguy et Laverdure » est une édition de « Tanguy et Laverdure ».
  const whole = /^l’intégrale (?=\p{Lu})/iu;
  const inWhole = whole.test(series);
  series = series.replace(whole, '');

  const packedRange = packed && names[0].match(/(\d+) (?:et|&|à) (\d+)$/);
  const range = packedRange || [names[0], ...subtitles, ...labels, ...parts].map((text) => text.match(RANGE)).find(Boolean);
  // « Blue exorcist 13, coffret collector limité » : un tome vendu dans une boîte, pas une réunion de tomes.
  const boxedTome = !range && /\bcollector\b/.test(mentions) && labels.some((l) => /^\[?\d+\]?$/.test(l));
  // Les notices des nouveautés mettent parfois le numéro dans le titre : « Team Up Mission T08 ».
  const inTitle = own.match(/^(.{3,}?)[\s,:-]+(?:t|tome|vol\.?|volume)\s?0*(\d{1,3})$/i);
  if (inTitle && !packed) {
    own = clean(inTitle[1]);
    if (labels.length === 0 && !set) labels.push(inTitle[2]);
  }
  let kind =
    packed || (/\b(coffret|pack)\b/.test(mentions) && !boxedTome)
      ? 'coffret'
      : KIOSK.test(publisher)
        ? 'kiosque'
        : /\bintegrales?\b/.test(`${mentions} ${collection}`) || inWhole || labels.some((l) => /\bcycle\b/i.test(l))
          ? 'integrale'
          : /\b(volume double|edition double|2 en 1|3 en 1|edition triple)\b/.test(mentions)
            ? 'double'
            : /\b(collector|edition (speciale|limitee|anniversaire)|tirage (de luxe|limite|special)|\d+ ans(?! de))\b/.test(mentions)
              ? 'collector'
              : /\b(perfect edition|perfect|deluxe|edition de luxe|ultimate|kanzenban|star edition)\b/.test(mentions) || /\bdeluxe\b/.test(collection)
                ? 'deluxe'
                : range
                  ? Number(range[2]) === Number(range[1]) + 1
                    ? 'double'
                    : 'integrale'
                  : 'simple';

  let label = set ? values(set, 'v').join(', ') : '';
  if (!label) label = labels.join(', ');
  let parsed = parseNumber(label);
  if (parsed.from && kind === 'simple') parsed = { ...parsed, joined: true };
  if (range && (kind === 'coffret' || !parsed.number)) parsed = { from: Number(range[1]), to: Number(range[2]) };
  else if (kind === 'coffret') parsed = {};
  // « 10. Le vieil homme et son chat font le gros dos »
  const [, ahead] = (!label && kind !== 'coffret' && [...subtitles, ...parts].map((t) => t.match(/^(\d{1,3}) ?[.-] ?\D/)).find(Boolean)) || [];
  if (ahead) parsed = parseNumber(ahead);
  // « 1 et 10 » n'est pas « 1 à 10 » : le coffret garde ce qui est écrit.
  const contents = kind === 'coffret' && range ? `${range[1]} ${/\bet\b|&/i.test(range[0].replace(/^\D*\d+/, '')) ? 'et' : 'à'} ${range[2]}` : '';
  // « 1986, II » : l'année est dans un sous-titre et le numéro à part.
  const yearPart = parts.find((part) => YEAR.test(part));
  if (yearPart && kind !== 'coffret' && !parsed.from)
    parsed = { year: Number(yearPart), sub: labels.length && !set?.some(([c]) => c === 'v') ? parsed.number : parsed.year ? parsed.sub : undefined };
  const span = [...parts, ...subtitles].map((p) => p.match(/^((?:19|20)\d\d) ?[-–] ?((?:19|20)\d\d)$/)).find(Boolean);
  // « Volume 1, 1934-1937 » : le numéro imprimé passe avant la période couverte.
  if (span && !(parsed.number && labels.length)) parsed = { year: Number(span[1]), toYear: Number(span[2]) };

  const category =
    originals.some((l) => ASIAN.has(l)) || MANGA_PUBLISHERS.test(`${publisher} ${collection}`)
      ? 'manga'
      : originals.includes('eng') || COMICS_PUBLISHERS.test(publisher)
        ? 'comics'
        : 'bd';
  // « X-Men 1986 (II) » : les intégrales de comics se numérotent par année.
  if (parsed.year && category === 'comics' && kind === 'simple') kind = 'integrale';
  const text = normalize(`${series} ${names.join(' ')}`);
  const authors = authorsOf(all, value);
  const isbns = all('010').map((field) => value(field, 'a')).filter(Boolean);
  // Un album sans série qui porte deux titres : « Hope / Goodbye ».
  if (!series && names.length === 2 && !/^suivi/i.test(names[1])) own = `${names[0]} & ${names[1]}`;
  const described = subtitles.find((sub) => !MENTION.test(normalize(sub))) ?? (series ? '' : parts.find((p) => !YEAR.test(p) && !span && !RANGE.test(p)) ?? '');
  // « Avengers », « no road home », « nuit noire » : sans ensemble, les deux précisions comptent.
  const story = parts.find((p) => !YEAR.test(p) && !span && !RANGE.test(p));
  const subtitle = !series && described && story && story !== described && category === 'comics' ? `${story} : ${described}` : described;
  return {
    ark: record.ark.split('/').pop(),
    set: set && !(packed && !series) ? value(set, '0') : undefined,
    series: series || own,
    inSeries: Boolean(series),
    own,
    subtitle,
    part: parts.find((p) => !YEAR.test(p) && !RANGE.test(p)) ?? '',
    label: label.replace(/[[\]]/g, ''),
    setNumbered: Boolean(set && value(set, 'v')),
    ownNumbered: labels.length > 0,
    ...parsed,
    kind,
    contents,
    category,
    authors,
    collections,
    publisher: clean(publisherFields.map((field) => value(field, 'c')).find(Boolean)).replace(/[[\]"]/g, ''),
    year_published: Number(publisherFields.map((f) => value(f, 'd') ?? '').join(' ').match(/\d{4}/)?.[0]) || undefined,
    price: all('010').map((field) => value(field, 'd')).find(Boolean) ?? '',
    isbns,
    isbn13s: [...new Set(isbns.map((i) => isbn13(i)).filter(Boolean))],
    // Éditions bilingues, régionales ou étrangères : l'œuvre en français suffit.
    excluded:
      languages.size !== 1 ||
      ADULT.test(`${publisher} ${collection} ${genre}`) ||
      ADULT_TITLES.has(normalize(series || own)) ||
      (/\btintin\b/.test(text) && normalize(series || own) !== 'les aventures de tintin' && !/tintín/i.test(series) && authors.some((a) => a.name === 'Hergé')) ||
      /^ene histoere|in novum laborem/.test(text) ||
      NOT_A_WORK.test(text) ||
      ART_BOOK.test(mentions),
    magazine:
      authors.length === 0 &&
      (/\bmagazine\b/.test(text) ||
        (isbns.length === 0 && all('461').length === 0 && !collections.some((c) => c.number) && !COMICS_PUBLISHERS.test(publisher)) || /\bn ?° ?\d/i.test(subtitles.join(" "))),
  };
}
