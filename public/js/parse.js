// Extraction du quiz « Testez vos connaissances » de RF Paye
// - depuis la page web de l'article (rfpaye.grouperf.com) : parseRfDocument(document)
// - depuis le PDF du numéro : findQuizPage(pages) + parseQuizLines(lignes)
// Résultat : { theme, items: [{ rub, num, texte, rep (true = vrai, false = faux, null = inconnu), expl }] }

const clean = s => String(s || '').replace(/[❑□☐\u25a1\uf0a8]/g, ' ').replace(/\s+/g, ' ').trim();

// Majuscules aléatoires du PDF (« L'AvAntAGe en nAtURe ») : on remet en phrase normale
export function sentenceCase(s) {
  s = clean(s);
  const letters = s.replace(/[^A-Za-zÀ-ÿ]/g, '');
  const up = letters.replace(/[^A-ZÀ-Þ]/g, '').length;
  if (!letters.length || up < letters.length * 0.3) return s; // texte déjà normal
  s = s.toLocaleLowerCase('fr');
  return s.charAt(0).toLocaleUpperCase('fr') + s.slice(1);
}

// Recolle les lignes : mot coupé (« l'em- / ployeur ») ou référence (« L. 3121- / 44 »)
export function joinLines(a, b) {
  a = clean(a); b = clean(b);
  if (!a) return b;
  if (!b) return a;
  if (a.endsWith('-')) {
    if (/^[a-zà-ÿ]/.test(b)) return a.slice(0, -1) + b;
    return a + b;
  }
  return a + ' ' + b;
}

const VF = s => /^vrai/i.test(s) ? true : /^faux/i.test(s) ? false : null;

export function findQuizPage(pages) {
  return pages.findIndex(lines => lines.some(l => /testez\s+vos\s+connaissances/i.test(l)));
}

export function parseQuizLines(lines) {
  lines = lines.map(clean).filter(Boolean);
  let i = lines.findIndex(l => /testez\s+vos\s+connaissances/i.test(l));
  if (i < 0) throw new Error('Page « Testez vos connaissances » introuvable.');
  i++;
  const themeParts = [];
  for (; i < lines.length && !/^vrai\s*faux$/i.test(lines[i]) && !/^\d+\s*\//.test(lines[i]); i++) themeParts.push(lines[i]);
  if (/^vrai\s*faux$/i.test(lines[i] || '')) i++;
  const theme = sentenceCase(themeParts.join(' '));

  const items = [], rubs = {};
  let rubNum = '', cur = null, mode = 'q', lastAnsRub = '';
  const byKey = {};
  for (; i < lines.length; i++) {
    const l = lines[i];
    if (/rf\s*pay[e]?\b/i.test(l) && /\d{2,}/.test(l) && l.length < 60) continue; // pied de page
    if (/^(toutes\s+|toutres\s+)?les\s+r[ée]ponses$/i.test(l)) { mode = 'a'; cur = null; continue; }
    if (mode === 'q') {
      let m = l.match(/^(\d+)\s*\/\s*(.*)$/);
      if (m && !/^[a-z]\)/i.test(m[2])) { rubNum = m[1]; rubs[rubNum] = m[2]; cur = null; continue; }
      m = l.match(/^([a-z])\)\s*(.*)$/);
      if (m) { cur = { rub: rubs[rubNum] || '', num: (rubNum ? rubNum + '/' : '') + m[1], texte: m[2], rep: null, expl: '' }; items.push(cur); byKey[cur.num] = cur; continue; }
      if (cur) cur.texte = joinLines(cur.texte, l);
    } else {
      const m = l.match(/^(?:(\d+)\s*\/\s*)?([a-z])\)\s*(vrai|faux)\b\s*\.?\s*(.*)$/i);
      if (m) {
        if (m[1]) lastAnsRub = m[1];
        cur = byKey[(lastAnsRub ? lastAnsRub + '/' : '') + m[2].toLowerCase()] || null;
        if (cur) { cur.rep = VF(m[3]); cur.expl = clean(m[4]); }
        continue;
      }
      if (cur) cur.expl = joinLines(cur.expl, l);
    }
  }
  for (const it of items) { it.texte = clean(it.texte); it.expl = clean(it.expl); }
  if (!items.length) throw new Error('Aucune affirmation trouvée sur la page du quiz.');
  return { theme, items };
}

// Page web de l'article : <h1 class="ct_titre"> puis des blocs .quiz (une rubrique chacun)
export function parseRfDocument(doc) {
  const text = el => clean(el ? el.textContent : '');
  const elems = [...doc.querySelectorAll('.quiz_element')];
  if (!elems.length) throw new Error('Aucun quiz trouvé sur cette page.');
  const theme = text(doc.querySelector('h1.ct_titre, h1'));
  const rubList = [];
  const items = elems.map(el => {
    const quiz = el.closest('.quiz');
    const rub = text(quiz && quiz.querySelector('.quiz_titre'));
    if (rub && !rubList.includes(rub)) rubList.push(rub);
    const n = text(el.querySelector('.quiz_element_num'));
    const comm = el.querySelector('.quiz_commentaire');
    let expl = text(comm && (comm.querySelector('.ct_texte') || comm)).replace(/^commentaire\s*:\s*/i, '');
    const rep = VF(expl);
    expl = expl.replace(/^(vrai|faux)\s*\.?\s*/i, '');
    const letter = n ? String.fromCharCode(96 + Number(n)) : '';
    return { rub, num: (rubList.indexOf(rub) + 1) + '/' + (letter || '?'), texte: text(el.querySelector('.quiz_question')), rep, expl };
  });
  return { theme, items };
}

// Décodage selon le jeu de caractères annoncé (en-tête HTTP, sinon <meta charset>), UTF-8 par défaut
export function decodeHtml(buf, type) {
  const bytes = new Uint8Array(buf);
  let cs = (/charset=["']?([\w-]+)/i.exec(type || '') || [])[1];
  if (!cs) { const head = new TextDecoder('latin1').decode(bytes.slice(0, 4096)); cs = (/<meta[^>]+charset=["']?([\w-]+)/i.exec(head) || [])[1]; }
  let dec;
  try { dec = new TextDecoder(cs || 'utf-8'); } catch { dec = new TextDecoder('utf-8'); }
  const txt = dec.decode(bytes);
  // annoncé UTF-8 mais illisible (caractères �) : on retente en Windows-1252
  return txt.includes('\ufffd') && dec.encoding === 'utf-8' ? new TextDecoder('windows-1252').decode(bytes) : txt;
}

