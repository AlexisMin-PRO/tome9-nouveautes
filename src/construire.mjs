// Compare les notices reçues au catalogue de l'app, et n'en garde que ce qui s'ajoute : un tome de plus à une
// série connue, ou une œuvre nouvelle. Aucun accès au réseau. Dans le doute, la notice est laissée de côté.
import { PICTURED } from './editeurs.mjs';
import { publisherName } from './noms-editeurs.mjs';
import { normalize, readNotice } from './notice.mjs';
import { codeOf } from './reference.mjs';

/** Au-delà, un numéro vient plutôt d'une autre édition ou d'une erreur que de tomes manquants. */
const GAP = 5;
const MAX_VOLUMES = 300;

export const titleKey = (title) =>
  normalize(title.replace(/ & /g, ' et '))
    .replace(/^(les |une )?(aventures?) (de |d )/, '')
    .replace(/^(les?|la|l|the|une?) (?=.)/, '') || normalize(title);
/** « Shangri-la » et « Shangrila », « Fire ball » et « Fireball ». */
const tight = (key) => key.replace(/ /g, '');
const nameWords = (names) => new Set(normalize(names.join(' ')).split(' ').filter((word) => word.length > 2));
const sharesAuthor = (a, b) => {
  const known = nameWords(a);
  return [...nameWords(b)].some((word) => known.has(word));
};

/** Nombre de lettres à changer pour passer d'un titre à l'autre, compté jusqu'à trois. */
function distance(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return Math.min(3, row[b.length]);
}
const digits = (key) => key.replace(/\D/g, '');
/** « Last samourai standing » et « Last samurai standing » : une coquille, à condition que l'auteur soit le même. */
const misspelt = (a, b) => a !== b && Math.min(a.length, b.length) >= 8 && digits(a) === digits(b) && distance(a, b) <= (a.length >= 14 ? 2 : 1);

const COMIC_HOUSES =
  /\b(pika|kana|ki oon|kurokawa|akata|mangetsu|crunchyroll|kaze|meian|doki doki|komikku|ototo|noeve|nabam|naban|vega|soleil manga|tonkam|urban comics|bliss|hicomics|hi comics|nobi nobi|kbooks|kotoon|taifu|maho|lezard noir|imho|isan manga)\b/;
/** Romans, livres jeunesse et produits dérivés des mêmes éditeurs. */
const NOVEL_HOUSES = /^(ofelbe|p picquier|hachette romans|lumen|le livre de poche|folio|bibliotheque rose|bibliotheque verte|pika roman|kurokawa roman|akata novel|vega editions$)/;
/** Beaux livres et hors-série, même quand la BnF les range en bande dessinée. */
const EXTRA = /\b(the art of|artbook|art book|mook|(superman|batman|comics) day)\b/;
/** Éditeurs qui ne publient que des mangas, manhwas et webtoons. */
const MANGA_HOUSES = /\b(kotoon|nabam|naban|taifu|isan manga|teen s love)\b/;
const NOT_COMIC =
  /\b(roman|novel|light novel|artbook|guide|cahier|carnet|coloriages?|stickers?|autocollants?|jeux?|recettes?|cuisine|calendrier|agenda|poster|escape game|quiz|journal intime|encyclopedie|making of|catalogue)\b/;

const values = (record, tag, code) =>
  record.fields.filter(([t]) => t === tag).flatMap(([, subs]) => subs.filter(([c]) => c === code).map(([, value]) => value));

/** « L ’âge de cristal », « L’ amour » : l'apostrophe se colle. */
const tidy = (title) => title.replace(/(^|\s)(l|d|j|s|n|c|m|t|qu) ?([’']) ?(?=\p{L})/giu, '$1$2$3').trim();

/** Le numéro, et parfois le titre de l'album, restent dans le titre de la série. */
function unfold(book) {
  for (const field of ['series', 'own', 'subtitle', 'part']) if (book[field]) book[field] = tidy(book[field]);
  // « Supernova - Tome 1 - Supernova T1 ». Le tome zéro désigne un livre seul.
  const [, series, order, rest] = book.series.match(/^(.{2,}?) - tome (\d{1,3}) - (.+)$/i) ?? [];
  if (series) {
    const own = rest.replace(/\s+t\s?\d{1,3}$/i, '').replace(`${series} : `, '');
    Object.assign(book, { series, own: own || series, number: book.number ?? (Number(order) || undefined) });
    return;
  }
  // « Tôgen Anki T28 », « Hunter X Hunter - Tome 39 ». « Kaiju n° 8 », tome 14, garde son 8.
  const [, bare, mark, number] = book.series.match(/^(.{2,}?)[\s,:-]+(t|tome|vol\.?|volume|n°)\s?0*(\d{1,3})$/i) ?? [];
  if (bare && (mark.toLowerCase() !== 'n°' || !book.number)) Object.assign(book, { series: bare.trim(), own: bare.trim(), number: book.number ?? Number(number) });
}

/** Notice lue, ou la raison de la laisser. `sure` : rien ne permet de douter que c'est une bande dessinée. */
export function sort(record) {
  const book = readNotice(record);
  if (!book) return { reason: 'illisible' };
  const genres = normalize(values(record, '608', 'a').join(' '));
  const comic = record.comic || genres.includes('bandes dessinees') || genres.includes('manga');
  const house = normalize(book.publisher);
  if (book.excluded || book.magazine) return { reason: 'écartée' };
  if (!book.isbn13s.length) return { reason: 'sans ISBN' };
  const medium = normalize(values(record, '200', 'b').join(' '));
  if (medium && !medium.includes('texte imprime')) return { reason: 'pas un livre' };
  if (book.kind === 'kiosque' || book.kind === 'coffret') return { reason: book.kind };
  const words = normalize([book.series, book.own, book.subtitle, ...book.collections.map(({ title }) => title)].join(' '));
  if (!comic && (NOVEL_HOUSES.test(house) || NOT_COMIC.test(words) || /roman|documentaire|album/.test(genres))) return { reason: 'pas une bande dessinée' };
  const translated = values(record, '101', 'c').some((language) => ['jpn', 'kor', 'chi'].includes(language));
  if (EXTRA.test(words)) return { reason: 'écartée' };
  // « Kaiju n° 8 », tome 14 : ce 8 fait partie du titre.
  const [whole] = values(record, '200', 'a');
  if (/n° ?\d+$/i.test(whole ?? '') && values(record, '200', 'h').length) Object.assign(book, { series: whole, own: whole });
  unfold(book);
  if (translated || MANGA_HOUSES.test(house)) book.category = 'manga';
  return { book, sure: Boolean(comic || COMIC_HOUSES.test(house) || translated) };
}

/** Série du catalogue à laquelle appartient ce livre. */
function homeOf(book, index, byAuthor) {
  const keys = [...new Set([book.series, `${book.series} ${book.subtitle}`].map((title) => tight(titleKey(title))))];
  const found = keys.flatMap((key) => index.get(key) ?? []);
  const authors = book.authors.map(({ name }) => name);
  const alike = [...new Set(found)].filter((work) =>
    // Les notices des nouveautés n'ont pas toujours d'auteur : le titre et le tome suivant suffisent alors.
    authors.length && work.authors.length ? sharesAuthor(authors, work.authors) : work.category === book.category && work.volumes >= 2 && book.number === work.volumes + 1,
  );
  if (!alike.length && authors.length) {
    const [key] = keys;
    const theirs = new Set([...nameWords(authors)].flatMap((word) => byAuthor.get(word) ?? []));
    const close = [...theirs].filter((work) => misspelt(key, tight(titleKey(work.title))));
    if (close.length) return { work: close.length === 1 ? close[0] : undefined, namesake: true };
  }
  if (alike.length < 2) return { work: alike[0], namesake: found.length > 0 };
  const next = alike.filter((work) => book.number > work.volumes && book.number <= work.volumes + 2);
  return { work: next.length === 1 ? next[0] : undefined, namesake: true };
}

/** Jours pendant lesquels un tome reste annoncé après sa sortie ou son arrivée. L'app applique la même durée. */
const RECENT_DAYS = 45;
const dayBefore = (today, days) => new Date(Date.parse(today) - days * 86_400_000).toISOString().slice(0, 10);

/**
 * Date de sortie imprimée dans la notice : un jour (« 27/08/2026 »), sinon une année à venir. Une année en
 * cours ou passée ne dit rien de plus que la notice elle-même.
 */
export function releaseOf(record, today) {
  const text = ['210', '214'].flatMap((tag) => values(record, tag, 'd')).join(' ');
  const [, day, month, year] = text.match(/\b(0[1-9]|[12]\d|3[01])\/(0[1-9]|1[0-2])\/(20\d\d)\b/) ?? [];
  if (day) return `${year}-${month}-${day}`;
  const [only] = text.match(/\b20\d\d\b/) ?? [];
  return only > today.slice(0, 4) ? only : null;
}

/** Annonces relues à la main. Une faute de frappe arrête le passage, plutôt que de publier une date fausse. */
export function readAnnouncements(rows, works) {
  return rows.map(({ oeuvre, tome, date, sources }) => {
    const real = /^\d{4}(-\d\d){0,2}$/.test(date) && new Date(date).toISOString().startsWith(date);
    if (!works.has(oeuvre) || !Number.isInteger(tome) || tome < 1 || tome > MAX_VOLUMES || !real || !sources?.length)
      throw new Error(`Annonce illisible : ${oeuvre}, tome ${tome}, ${date}`);
    return [oeuvre, tome, date];
  });
}

const capital = (title) => title.charAt(0).toUpperCase() + title.slice(1);

/**
 * `records` : toutes les notices gardées depuis le catalogue. `images` : celles qui ont une couverture à la BnF.
 * `caps` : nombre de tomes à ne pas dépasser, pour une série mal lue.
 * `names` : titres à corriger, pour les œuvres nouvelles.
 * `announced` : sorties relues à la main, « donnees/annonces.json ». Elles l'emportent sur la notice.
 * `before` : le fichier publié la veille. Ce qu'il annonçait reste, car des lecteurs l'ont peut-être déjà noté.
 */
export function build({ records, reference, images = new Set(), jackets = new Set(), before = null, removed = [], caps = {}, names = {}, announced = [], today }) {
  const out = new Set(removed);
  const works = new Map(reference.works.map((work) => [work.id, { ...work, start: work.volumes }]));
  const hidden = new Set(reference.hidden.map(({ title }) => tight(titleKey(title))));
  const index = new Map();
  const byAuthor = new Map();
  const list = (work) => {
    const key = tight(titleKey(work.title));
    index.set(key, [...(index.get(key) ?? []), work]);
    for (const word of nameWords(work.authors)) {
      if (!byAuthor.has(word)) byAuthor.set(word, []);
      byAuthor.get(word).push(work);
    }
  };
  works.forEach(list);
  const added = new Map();
  const slots = new Map();
  const retired = new Set(before?.retired ?? []);
  const left = {};
  const skip = (reason, record) => (left[reason] ??= []).push(record.ark);
  const slot = (id, n) => {
    if (!slots.has(id)) slots.set(id, new Map());
    if (!slots.get(id).has(n)) slots.get(id).set(n, { covers: [], title: '', isbns: new Set() });
    return slots.get(id).get(n);
  };

  for (const [id, title, category, authors, volumes, publisher, year] of before?.works ?? []) {
    if (works.has(id)) continue;
    const work = { id, title, category, authors, volumes, publisher, year, start: 0, fresh: true };
    works.set(id, work);
    added.set(id, work);
    if (!retired.has(id)) list(work);
  }
  for (const [id, { total }] of Object.entries(before?.tomes ?? {})) {
    const work = works.get(id);
    if (work) work.volumes = Math.max(work.volumes, Math.min(total, caps[id] ?? total));
  }

  // Une série nouvelle se crée avec son plus petit tome, même si la notice du deuxième est arrivée avant.
  const read = [...new Map(records.map((record) => [record.ark, record])).values()]
    .map((record) => ({ record, ...sort(record) }))
    .sort((a, b) => (a.book?.number ?? 0) - (b.book?.number ?? 0) || (a.record.created < b.record.created ? -1 : a.record.created > b.record.created ? 1 : a.record.ark < b.record.ark ? -1 : 1));
  const placed = new Set();
  const dates = new Map();
  const arrivals = new Map();
  for (const { record, book, sure, reason } of read) {
    if (out.has(record.ark)) skip('retirée à la main', record);
    else if (reason) skip(reason, record);
    else if (book.isbn13s.some((isbn) => reference.known.has(codeOf(isbn)))) skip('déjà au catalogue', record);
    // La même parution a parfois deux notices : celle du dépôt légal et celle de l'éditeur.
    else if (book.isbn13s.some((isbn) => placed.has(isbn))) skip('déjà reçue', record);
    else {
      const { work: home, namesake } = homeOf(book, index, byAuthor);
      if (home) {
        if (book.kind !== 'simple' && book.kind !== 'collector') skip('autre édition', record);
        else if (!book.number || book.from) {
          if (home.fresh && home.volumes === 1 && !book.from) place(home, 1, book, record);
          else skip('sans numéro', record);
        } else if (book.number <= home.start) skip('autre édition', record);
        else if (book.number > (caps[home.id] ?? MAX_VOLUMES)) skip('retirée à la main', record);
        else if (book.number > home.volumes + GAP || book.number > MAX_VOLUMES) skip('numéro trop loin', record);
        else place(home, book.number, book, record);
      } else if (namesake) skip('homonyme', record);
      else if (hidden.has(tight(titleKey(book.series)))) skip('fiche écartée', record);
      else if (!sure) skip('pas sûrement une bande dessinée', record);
      else if (book.authors.length === 0) skip('sans auteur', record);
      else if (book.kind !== 'simple') skip('autre édition', record);
      else if (book.number > 1) skip('début de série inconnu', record);
      // Une série où seul l'album porte un titre : sans numéro, sa place est inconnue.
      else if (!book.number && book.inSeries && normalize(book.own) !== normalize(book.series)) skip('sans numéro', record);
      else {
        const work = {
          id: `bnf-${record.ark}`, title: capital(book.series), category: book.category,
          authors: book.authors.slice(0, 3).map(({ name }) => name), volumes: 1, start: 0, fresh: true,
          publisher: publisherName(book.publisher), year: book.year_published ?? null,
        };
        works.set(work.id, work);
        added.set(work.id, work);
        list(work);
        place(work, 1, book, record);
      }
    }
  }

  function place(work, n, book, record) {
    work.volumes = Math.max(work.volumes, n);
    const tome = slot(work.id, n);
    book.isbn13s.forEach((isbn) => {
      tome.isbns.add(isbn);
      placed.add(isbn);
    });
    const own = [book.own, book.part].find((title) => title && titleKey(title) !== titleKey(work.title) && !misspelt(tight(titleKey(title)), tight(titleKey(work.title))) && !/^(tome|volume|vol|t)? ?\d+$/.test(normalize(title)));
    if (own) tome.title ||= capital(own);
    if (book.kind === 'collector') return;
    const key = `${work.id} ${n}`;
    const date = releaseOf(record, today);
    if (date) dates.set(key, [work.id, n, date]);
    // Un livre d'une année passée, catalogué aujourd'hui, n'est pas une nouveauté.
    else if (book.year_published === Number(today.slice(0, 4)) || (book.year_published === Number(today.slice(0, 4)) - 1 && today.slice(5) < '02-15'))
      arrivals.set(key, [work.id, n, record.created.replace(/(\d{4})(\d\d)(\d\d)/, '$1-$2-$3')]);
    // Le distributeur répond par ISBN, la BnF par notice. Sans image confirmée, l'app garde sa couverture à elle.
    const isbn = book.isbn13s.length === 1 && PICTURED.test(normalize(book.publisher)) ? book.isbn13s[0] : '';
    if (isbn && jackets.has(isbn)) tome.covers.push(isbn);
    else if (images.has(record.ark)) tome.covers.push(record.ark);
  }

  for (const id of added.keys()) if (out.has(id.replace(/^bnf-/, ''))) retired.add(id);
  const tomes = {};
  const isbn = {};
  for (const [id, work] of [...works].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (work.volumes === work.start) continue;
    const past = before?.tomes?.[id];
    const kept = (values) => Object.fromEntries(Object.entries(values ?? {}).filter(([n]) => n <= work.volumes));
    const covers = kept(past?.covers);
    const titles = kept(past?.titles);
    for (const [n, tome] of slots.get(id) ?? []) {
      if (tome.covers[0] && !covers[n]) covers[n] = tome.covers[0];
      if (tome.title) titles[n] ??= tome.title;
      if (tome.isbns.size) (isbn[id] ??= {})[n] = [...tome.isbns].map(codeOf).sort().join('');
    }
    tomes[id] = { total: work.volumes, ...(Object.keys(covers).length && { covers }), ...(Object.keys(titles).length && { titles }) };
  }
  for (const row of readAnnouncements(announced, works)) dates.set(`${row[0]} ${row[1]}`, row);
  const since = dayBefore(today, RECENT_DAYS);
  const byDate = (a, b) => (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1]);
  const useful = ([id, , date]) => !retired.has(id) && date >= since.slice(0, date.length);
  const file = {
    format: 1,
    /** Version des identifiants : l'app ignore un fichier fait pour une autre. */
    identifiants: reference.version,
    updatedAt: today,
    works: [...added.values()].map(({ id, title, category, authors, volumes, publisher, year }) => [id, names[id] ?? title, category, authors, volumes, publisher || null, year ?? null]).sort((a, b) => (a[0] < b[0] ? -1 : 1)),
    tomes,
    isbn,
    retired: [...retired].sort(),
    /** Lus depuis l'app 1.16. Les versions d'avant les ignorent. */
    sorties: [...dates.values()].filter(useful).sort(byDate),
    arrivees: [...arrivals].filter(([key, row]) => !dates.has(key) && useful(row)).map(([, row]) => row).sort(byDate),
  };
  return { file, left };
}
