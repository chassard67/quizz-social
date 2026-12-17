import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';
import { parseRfDocument, sentenceCase, joinLines, decodeHtml } from '../public/js/parse.js';
assert.equal(sentenceCase("L'AvAntAGe en nAtURe véHIcULe"), "L'avantage en nature véhicule");
assert.equal(sentenceCase('HEURES DE DÉLÉGATION'), 'Heures de délégation');
assert.equal(joinLines("l'em-", 'ployeur'), "l'employeur");
assert.equal(joinLines('art. L. 3121-', '44'), 'art. L. 3121-44');
// structure de la page web RF (relevée le 17/12/2026, n° 375)
const el = (n, q, c) => `<div class="quiz_element"><div class="quiz_element_num">${n}</div><div class="quiz_question"><p>${q}</p></div><div class="quiz_options"><div class="quiz_option"><input class="quiz_option"><label class="quiz_label">Vrai</label></div><div class="quiz_option"><input class="quiz_option"><label class="quiz_label">Faux</label></div></div><div class="quiz_commentaire"> Commentaire: <div class="ct_texte"><p>${c}</p></div></div></div>`;
const html = `<html><body><article><div class="article"><header><h1 class="ct_titre">Le reçu pour solde de tout compte</h1></header><section>
<div class="section section1"><div class="quiz"><form class="form_quiz"><div class="quiz_titre">Délivrance du reçu</div><div class="quiz_intro"><p></p></div>
${el(1, 'La rupture conventionnelle est le seul cas.', 'Faux. L’employeur doit délivrer un reçu (c. trav. art. <a class="revueSommaireLire">L. 1234-20</a>).')}
${el(2, 'En l\'absence de préavis…', 'Vrai. Dans ce contexte…')}
</form></div></div><div class="section section2"><div class="quiz"><form class="form_quiz"><div class="quiz_titre">Mentions du reçu</div>
${el(1, 'Pour obtenir un effet libératoire…', 'Faux. L\'employeur ne peut pas…')}
</form></div></div></section></div></article></body></html>`;
const { document } = parseHTML(html);
const q = parseRfDocument(document);
assert.equal(q.theme, 'Le reçu pour solde de tout compte');
assert.deepEqual(q.items.map(i => [i.num, i.rub, i.rep]), [['1/a', 'Délivrance du reçu', false], ['1/b', 'Délivrance du reçu', true], ['2/a', 'Mentions du reçu', false]]);
assert.equal(q.items[0].expl, 'L’employeur doit délivrer un reçu (c. trav. art. L. 1234-20).');
// page RF en Windows-1252 / ISO-8859-1
const latin = Uint8Array.from([...'<html><head><meta charset="iso-8859-1"></head><body>o\xf9 \xe0 d\xe9livrer re\xe7u</body></html>'].map(c => c.charCodeAt(0)));
assert.ok(decodeHtml(latin.buffer, 'text/html').includes('où à délivrer reçu'));
assert.ok(decodeHtml(latin.buffer, 'text/html; charset=ISO-8859-1').includes('où à délivrer reçu'));
assert.ok(decodeHtml(latin.buffer, 'text/html; charset=utf-8').includes('où à délivrer reçu'), 'annoncé UTF-8 à tort');
assert.ok(decodeHtml(new TextEncoder().encode('<p>où reçu</p>').buffer, '').includes('où reçu'));
console.log('parse ok');
