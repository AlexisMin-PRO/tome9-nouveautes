// Lit le catalogue embarqué dans l'app : c'est lui que les nouveautés complètent, sans jamais le modifier.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const CODE = 6;
export const codeOf = (isbn) => (Number(isbn.slice(3, 12)) + (isbn.startsWith('979') ? 1e9 : 0)).toString(36).padStart(CODE, '0');

export function readReference(folder) {
  const json = (name) => JSON.parse(readFileSync(join(folder, name), 'utf8'));
  const bnf = json('catalogue-bnf.json');
  const works = [
    ...json('catalogue.json').works.map((work) => ({ id: work.id, title: work.title, category: work.category, authors: work.authors.split(' · '), volumes: work.volumes })),
    ...bnf.works.map(([id, title, category, authors, volumes]) => ({ id, title, category, authors, volumes })),
  ];
  const isbn = json('isbn.json');
  const known = new Set(Object.keys(isbn.ranges));
  for (const codes of Object.values(isbn.works))
    for (const group of codes.split(/[,;]/)) for (let at = 0; at < group.length; at += CODE) known.add(group.slice(at, at + CODE));
  return {
    works,
    known,
    /** Fiches écartées exprès : une nouvelle notice ne doit pas les faire revenir. */
    hidden: [...bnf.retired, ...bnf.former].map(([id, title, , authors]) => ({ id, title, authors })),
    version: json('correspondances.json').version,
    /** Les notices créées avant ont déjà servi à fabriquer le catalogue, sauf celles que la BnF n'avait pas classées. */
    since: '2026-09-01',
  };
}
