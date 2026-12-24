// Passage quotidien : demande à la BnF les notices récentes et réécrit « public/nouveautes.json ».
// Usage : node jour.mjs [--jours=12] [--sans-reseau]
// La fenêtre dépasse un jour : un passage manqué, ou un jour en panne, est repris au suivant.
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

import { pictured, search } from './src/bnf.mjs';
import { build, sort } from './src/construire.mjs';
import { PICTURED } from './src/editeurs.mjs';
import { normalize } from './src/notice.mjs';
import { readReference } from './src/reference.mjs';

const here = (path) => new URL(path, import.meta.url);
const read = (path, otherwise) => (existsSync(here(path)) ? JSON.parse(readFileSync(here(path), 'utf8')) : otherwise);
/** Écrit à côté, puis remplace : un arrêt brutal ne laisse jamais un fichier coupé. */
const write = (path, value) => {
  writeFileSync(here(`${path}.tmp`), value);
  renameSync(here(`${path}.tmp`), here(path));
};
const option = (name) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.split('=')[1];
const DAY = 86_400_000;
const compact = (time) => new Date(time).toISOString().slice(0, 10).replaceAll('-', '');

/** Le distributeur montre une vraie image, ou répond 404. */
const hasJacket = (isbn) =>
  new Promise((resolve) => {
    const url = `https://bdi.dlpdomain.com/album/${isbn}/couv/M300x600/couv.jpg`;
    execFile('curl', ['-sS', '--fail', '-o', '/dev/null', '-m', '20', url], (error) => resolve(!error));
  });

/** Un écart énorme d'un jour à l'autre vient d'une erreur, pas de la BnF : mieux vaut garder la veille. */
export function check(file, before) {
  const count = ({ tomes }) => Object.keys(tomes).length;
  if (before && count(file) < count(before) * 0.95) throw new Error(`Seulement ${count(file)} séries, contre ${count(before)} la veille.`);
  if (before && count(before) > 100 && count(file) > count(before) * 1.5) throw new Error(`${count(file)} séries d'un coup, contre ${count(before)} la veille.`);
}

async function main() {
  const now = Date.now();
  const state = read('donnees/notices.json', { records: [], images: [], jackets: [], asked: {} });
  const { retirer = [], limiter = {}, titres = {} } = read('donnees/corrections.json', {});
  const announced = read('donnees/annonces.json', []);
  const reference = readReference(new URL('donnees/app/', import.meta.url).pathname);
  const known = new Map(state.records.map((record) => [record.ark, record]));
  const failures = [];

  if (!process.argv.includes('--sans-reseau')) {
    const days = Number(option('jours') ?? 12);
    const receive = (records, comic) => {
      for (const record of records) {
        const old = known.get(record.ark);
        const next = { ...record, ...((comic || old?.comic) && { comic: true }) };
        // Seules les notices utiles sont gardées : un roman n'a pas à encombrer le dossier.
        const { book, sure } = sort(next);
        if (book && (sure || book.number || old)) known.set(record.ark, next);
      }
    };
    for (let i = 0; i < days; i++) {
      const day = compact(now - i * DAY);
      try {
        receive(await search(`bib.doctype any "a" and bib.language any "fre" and bib.creationdate any "${day}"`), false);
      } catch (error) {
        failures.push(`${day} : ${String(error.message).slice(0, 100)}`);
      }
    }
    // Le classement « bandes dessinées » arrive parfois des semaines après la notice.
    try {
      const since = compact(now - days * DAY);
      const recent = await search(`bib.subject all "bandes dessinées" and bib.language any "fre" and bib.lastmodificationdate >= "${since}"`);
      const first = reference.since.replaceAll('-', '');
      receive(recent.filter(({ created }) => created >= first), true);
    } catch (error) {
      failures.push(`classement : ${String(error.message).slice(0, 100)}`);
    }
    if (failures.length > days / 2) throw new Error(`BnF injoignable : ${failures.join(' ; ')}`);
  }

  const images = new Set(state.images);
  const jackets = new Set(state.jackets);
  const asked = { ...state.asked };
  const records = [...known.values()].sort((a, b) => (a.ark < b.ark ? -1 : 1));
  if (!process.argv.includes('--sans-reseau')) {
    // Une image peut arriver après la notice : on redemande chaque jour, puis une fois par semaine.
    const waiting = records.flatMap((record) => {
      const { book } = sort(record);
      const age = (now - Date.parse(record.created.replace(/(\d{4})(\d\d)(\d\d)/, '$1-$2-$3'))) / DAY;
      const last = asked[record.ark] ? (now - Date.parse(asked[record.ark])) / DAY : Infinity;
      return book && !images.has(record.ark) && !book.isbn13s.some((isbn) => jackets.has(isbn)) && (last > 6.5 || (age < 30 && last > 0.5)) ? [{ ark: record.ark, book }] : [];
    });
    const today = new Date(now).toISOString().slice(0, 10);
    const ours = waiting.filter(({ book }) => PICTURED.test(normalize(book.publisher)));
    const queue = [...ours];
    await Promise.all(
      Array.from({ length: 3 }, async () => {
        for (let item = queue.shift(); item; item = queue.shift()) {
          const [isbn] = item.book.isbn13s;
          if (await hasJacket(isbn)) jackets.add(isbn);
          asked[item.ark] = today;
        }
      }),
    );
    const others = waiting.filter((item) => !ours.includes(item)).map(({ ark }) => ark);
    // Par petits lots : une panne ne perd que le sien, et ces notices seront redemandées demain.
    for (let i = 0; i < others.length; i += 50) {
      const batch = others.slice(i, i + 50);
      try {
        for (const ark of await pictured(batch)) images.add(ark);
        for (const ark of batch) asked[ark] = today;
      } catch (error) {
        failures.push(`images : ${String(error.message).slice(0, 100)}`);
        if (failures.length > 3) break;
      }
    }
  }

  const before = read('public/nouveautes.json', null);
  const { file, left } = build({ records, reference, images, jackets, before, removed: retirer, caps: limiter, names: titres, announced, today: new Date(now).toISOString().slice(0, 10) });
  if (!process.argv.includes('--forcer')) check(file, before);
  mkdirSync(here('public/'), { recursive: true });
  const row = (value) => JSON.stringify(value);
  write('donnees/notices.json', `{"records":[\n${records.map(row).join(',\n')}\n],\n"images":${row([...images].sort())},\n"jackets":${row([...jackets].sort())},\n"asked":${row(asked)}}\n`);
  write('public/nouveautes.json', `${JSON.stringify(file)}\n`);
  const tomes = Object.entries(file.tomes).reduce((sum, [id, { total }]) => sum + total - (reference.works.find((work) => work.id === id)?.volumes ?? 0), 0);
  console.log(`Séries complétées : ${Object.keys(file.tomes).length - file.works.length}. Œuvres nouvelles : ${file.works.length}. Tomes ajoutés : ${tomes}.`);
  console.log(`Sorties datées : ${file.sorties.length}. Arrivées récentes : ${file.arrivees.length}.`);
  console.log('Laissées de côté :', Object.fromEntries(Object.entries(left).map(([reason, arks]) => [reason, arks.length])));
  if (failures.length) console.log(`À reprendre demain : ${failures.join(' ; ')}`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
