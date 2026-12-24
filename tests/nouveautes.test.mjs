import assert from 'node:assert/strict';
import { test } from 'node:test';

import { check } from '../jour.mjs';
import { parse, pictured, search } from '../src/bnf.mjs';
import { build, sort } from '../src/construire.mjs';
import { codeOf } from '../src/reference.mjs';

let last = 0;
/** Un ISBN valide différent à chaque appel. */
const isbn = () => {
  const body = `9782${String(++last).padStart(8, '0')}`;
  return body + ((10 - ([...body].reduce((sum, digit, i) => sum + digit * (i % 2 ? 3 : 1), 0) % 10)) % 10);
};
const notice = (ark, title, number, { author = 'Sora Aoki', publisher = 'Kana', code = isbn(), created = '20261101', extra = [], ...rest } = {}) => ({
  ark,
  created,
  fields: [
    ['010', [['a', code], ['b', 'br'], ['d', '7,29 EUR']]],
    ['101', [['a', 'fre']]],
    ['200', [['a', title], ...(number ? [['h', String(number)]] : [])]],
    ['210', [['a', 'Paris'], ['c', publisher], ['d', '2026']]],
    ...(author ? [['700', [['a', author.split(' ').at(-1)], ['b', author.split(' ')[0]], ['4', '070']]]] : []),
    ...extra,
  ],
  ...rest,
});
const reference = {
  version: 2,
  known: new Set(),
  hidden: [],
  works: [
    { id: 'lune', title: 'Les marées de la lune', category: 'manga', authors: ['Sora Aoki'], volumes: 4 },
    { id: 'kaiju', title: 'Kaiju n° 8', category: 'manga', authors: ['Naoya Matsumoto'], volumes: 16 },
  ],
};
const run = (records, more = {}) => build({ records, reference, today: '2026-12-23', ...more });

test('un tome de plus complète la série, sans toucher à ses autres tomes', () => {
  const { file } = run([notice('a5', 'Les Marées de la lune', 5), notice('a3', 'Les marées de la lune', 3)]);
  assert.deepEqual(file.tomes, { lune: { total: 5 } });
  assert.equal(file.works.length, 0);
  assert.deepEqual(Object.keys(file.isbn.lune), ['5']);
});

test('un homonyme, un numéro trop loin et un livre déjà connu sont laissés', () => {
  const code = isbn();
  const { file, left } = run(
    [notice('b1', 'Les marées de la lune', 5, { author: 'Paul Durand' }), notice('b2', 'Les marées de la lune', 40), notice('b3', 'Les marées de la lune', 5, { code })],
    { reference: { ...reference, known: new Set([codeOf(code)]) } },
  );
  assert.deepEqual(file.tomes, {});
  assert.deepEqual(left, { homonyme: ['b1'], 'numéro trop loin': ['b2'], 'déjà au catalogue': ['b3'] });
});

test('une œuvre nouvelle commence au premier tome, puis grandit', () => {
  const { file } = run([notice('c2', 'Brume rouge', 2, { created: '20261001' }), notice('c1', 'Brume rouge', 1)]);
  assert.deepEqual(file.works, [['bnf-c1', 'Brume rouge', 'manga', ['Sora Aoki'], 2, 'Kana', 2026]]);
  assert.deepEqual(run([notice('c3', 'Brume verte', 3)]).left, { 'début de série inconnu': ['c3'] });
});

test('une coquille ne crée pas une deuxième fiche', () => {
  const { file } = run([notice('d1', 'Last samourai standing', 1), notice('d2', 'Last samurai standing', 2), notice('d3', 'Last samurai standing', 1, { author: 'Paul Durand' })]);
  assert.deepEqual(file.works.map(([id, , , , volumes]) => [id, volumes]), [['bnf-d1', 2], ['bnf-d3', 1]]);
});

test('deux notices du même livre ne comptent qu’une fois', () => {
  const code = isbn();
  const { file } = run([notice('e1', 'Lupin III - Tome 0 - Lupin III : La Merveille', 0, { code }), notice('e2', 'Lupin III the third', 0, { code })]);
  assert.deepEqual(file.works.map(([, title]) => title), ['Lupin III']);
  assert.equal(file.tomes['bnf-e1'].titles[1], 'La Merveille');
});

test('les titres mal découpés sont remis en ordre', () => {
  assert.equal(sort(notice('f1', 'L ’âge de cristal')).book.series, 'L’âge de cristal');
  const { book } = sort(notice('f2', 'Supernova - Tome 1 - Supernova T1'));
  assert.deepEqual([book.series, book.number], ['Supernova', 1]);
  const { file, left } = run([notice('f3', 'Kaiju N°8', 1, { author: 'Naoya Matsumoto' }), notice('f4', 'Kaiju n° 8', 17, { author: 'Naoya Matsumoto' })]);
  assert.deepEqual(file.tomes, { kaiju: { total: 17 } });
  assert.deepEqual(left, { 'autre édition': ['f3'] });
});

test('ni roman, ni beau livre, ni éditeur au nom voisin', () => {
  const reasons = [notice('g1', 'The Art of Brume', 0), notice('g2', 'Constellation', 0, { publisher: 'Véga éditions' }), notice('g3', 'Brume', 0, { publisher: 'Pika roman' })].map((record) => sort(record).reason);
  assert.deepEqual(reasons, ['écartée', 'pas une bande dessinée', 'pas une bande dessinée']);
  assert.ok(sort(notice('g4', 'Brume', 0, { publisher: 'Vega' })).sure);
  assert.equal(sort(notice('g5', 'Brume', 0, { publisher: 'Gallimard' })).sure, false);
});

test('ce qui a été annoncé la veille reste, sauf correction à la main', () => {
  const before = run([notice('h1', 'Brume rouge', 1), notice('h5', 'Les marées de la lune', 5)]).file;
  const same = run([], { before }).file;
  assert.deepEqual([same.works, same.tomes], [before.works, before.tomes]);
  const fixed = run([], { before, removed: ['h1'], caps: { lune: 4 }, names: { 'bnf-h1': 'Brume' } }).file;
  assert.deepEqual(fixed.retired, ['bnf-h1']);
  assert.equal(fixed.works[0][1], 'Brume');
  assert.equal(fixed.tomes.lune, undefined);
});

test('la couverture vient du distributeur ou de la BnF, sinon elle manque', () => {
  const code = isbn();
  const records = [notice('i5', 'Les marées de la lune', 5, { code }), notice('i6', 'Les marées de la lune', 6, { publisher: 'Pika' }), notice('i7', 'Les marées de la lune', 7)];
  const { file } = run(records, { jackets: new Set([code]), images: new Set(['i6']) });
  assert.deepEqual(file.tomes.lune.covers, { 5: code, 6: 'i6' });
});

test('un écart énorme d’un jour à l’autre bloque la publication', () => {
  const of = (n) => ({ tomes: Object.fromEntries(Array.from({ length: n }, (_, i) => [i, {}])) });
  assert.throws(() => check(of(90), of(100)));
  assert.throws(() => check(of(400), of(200)));
  assert.doesNotThrow(() => check(of(210), of(200)));
  assert.doesNotThrow(() => check(of(200), null));
});

const xml = (total, arks, body = '') =>
  `<srw:numberOfRecords>${total}</srw:numberOfRecords>${arks.map((ark) => `<srw:record><mxc:record id="ark:/12148/${ark}"><mxc:datafield tag="200" ind1=" "><mxc:subfield code="a">A &amp;lt; B</mxc:subfield></mxc:datafield>${body}</mxc:record><srw:extraRecordData><ixm:attr name="CreationDate">20261101</ixm:attr></srw:extraRecordData></srw:record>`).join('')}`;

test('la lecture de la BnF : pages, panne passagère et notices manquantes', async () => {
  assert.deepEqual(parse(xml(1, ['cb1'])), [{ ark: 'cb1', created: '20261101', fields: [['200', [['a', 'A &lt; B']]]] }]);
  const first = Array.from({ length: 100 }, (_, i) => `cb${i}`);
  let calls = 0;
  const get = async (url) => {
    if (++calls === 1) return '<srw:numberOfRecords>0</srw:numberOfRecords><sd:message>panne</sd:message>';
    return url.includes('startRecord=101') ? xml(101, ['cb100']) : xml(101, first);
  };
  assert.equal((await search('x', get)).length, 101);
  assert.equal(calls, 3);
  await assert.rejects(search('x', async () => xml(50, ['cb1'])), /1 notices reçues sur 50/);
});

test('seule une première de couverture compte comme image', async () => {
  const zone = (kind) => `<mxc:datafield tag="950"><mxc:subfield code="b">${kind}</mxc:subfield></mxc:datafield>`;
  assert.deepEqual([...(await pictured(['cb1'], async () => xml(1, ['cb1'], zone('C1'))))], ['cb1']);
  assert.deepEqual([...(await pictured(['cb1'], async () => xml(1, ['cb1'], zone('C4'))))], []);
});
