import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import fs from 'node:fs';
import { pdfPageLines } from '../public/js/pdflines.js';
import { findQuizPage, parseQuizLines } from '../public/js/parse.js';
for (const f of process.argv.slice(2)) {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(f)), verbosity: 0 }).promise;
  const pages = [];
  for (let p = 1; p <= doc.numPages; p++) pages.push(pdfPageLines(await (await doc.getPage(p)).getTextContent()));
  const idx = findQuizPage(pages);
  const q = parseQuizLines(pages[idx]);
  console.log('==', f, 'page', idx + 1, '|', q.theme);
  for (const it of q.items) console.log(it.num, it.rep, '|', it.rub, '|', it.texte, '\n   ->', it.expl.slice(0, 100));
}
