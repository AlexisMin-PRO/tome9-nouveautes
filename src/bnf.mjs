// Interroge la BnF : notices créées ou classées récemment, puis présence d'une image de couverture.
import { execFile } from 'node:child_process';

const PAGE = 100;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** `curl` respecte le proxy et les certificats du système, contrairement à `fetch`. */
const curl = (url) =>
  new Promise((resolve, reject) => {
    execFile('curl', ['-sS', '--fail', '--compressed', '-m', '60', url], { maxBuffer: 1 << 28 }, (error, out) =>
      error ? reject(error) : resolve(out),
    );
  });

const text = (value) =>
  value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');

const KEPT = new Set(['010', '101', '200', '210', '214', '225', '461', '608', '700', '701', '702']);
/** Même forme que l'archive du catalogue, avec la date de création de la notice. */
export const parse = (xml) =>
  [...xml.matchAll(/<srw:record>[\s\S]*?<\/srw:record>/g)].flatMap(([record]) => {
    const ark = record.match(/<mxc:record [^>]*id="([^"]+)"/)?.[1];
    if (!ark) return [];
    return [
      {
        ark: ark.split('/').pop(),
        created: record.match(/name="CreationDate">(\d{8})/)?.[1] ?? '',
        fields: [...record.matchAll(/<mxc:datafield tag="(\d+)"[^>]*>([\s\S]*?)<\/mxc:datafield>/g)]
          .filter(([, tag]) => KEPT.has(tag))
          .map(([, tag, body]) => [
            tag,
            [...body.matchAll(/<mxc:subfield code="(\w)">([\s\S]*?)<\/mxc:subfield>/g)].map(([, code, value]) => [code, text(value)]),
          ]),
      },
    ];
  });

/** Une page, avec reprises : la BnF coupe souvent la connexion. */
async function page(query, start, schema, size, get) {
  const params = new URLSearchParams({
    version: '1.2',
    operation: 'searchRetrieve',
    query,
    recordSchema: schema,
    maximumRecords: String(size),
    startRecord: String(start),
  });
  for (let attempt = 1; ; attempt++) {
    try {
      const xml = await get(`https://catalogue.bnf.fr/api/SRU?${params}`);
      const total = xml.match(/<srw:numberOfRecords>(\d+)/);
      // Une panne répond parfois « 0 notice » avec un message : ce n'est pas un jour sans nouveauté.
      if (!total || /<sd:message>/.test(xml)) throw new Error(xml.match(/<sd:message>([^<]*)/)?.[1] ?? 'réponse incomplète');
      return { xml, total: Number(total[1]) };
    } catch (error) {
      if (attempt === 6) throw error;
      await pause(attempt * 1500);
    }
  }
}

/** Toutes les notices d'une recherche. Lève une erreur s'il en manque : le jour sera repris le lendemain. */
export async function search(query, get = curl) {
  const first = await page(query, 1, 'unimarcXchange', PAGE, get);
  const records = parse(first.xml);
  for (let start = PAGE + 1; start <= first.total; start += PAGE)
    records.push(...parse((await page(query, start, 'unimarcXchange', PAGE, get)).xml));
  if (records.length < first.total * 0.98) throw new Error(`${records.length} notices reçues sur ${first.total}`);
  return records;
}

/** Notices qui ont une première de couverture à la BnF : zone 950 $b à C1. */
export async function pictured(arks, get = curl) {
  const found = new Set();
  for (let i = 0; i < arks.length; i += 50) {
    const query = `bib.persistentid any "${arks.slice(i, i + 50).map((ark) => `ark:/12148/${ark}`).join(' ')}"`;
    const { xml } = await page(query, 1, 'intermarcXchange', 50, get);
    for (const [record, ark] of xml.matchAll(/<mxc:record [^>]*id="([^"]+)"[\s\S]*?<\/mxc:record>/g))
      if (/tag="950"[^>]*>(?:(?!<\/mxc:datafield>)[\s\S])*code="b">C1</.test(record)) found.add(ark.split('/').pop());
  }
  return found;
}
