// Reconstitue les lignes d'une page PDF à partir des morceaux de texte de pdf.js
// (on regroupe par hauteur, puis on trie de gauche à droite).
export function pdfPageLines(content) {
  const items = content.items.filter(it => it.str && it.str.trim() !== '' || it.hasEOL);
  const rows = [];
  const hs = items.filter(it => it.str).map(it => Math.abs(it.transform[3]) || 8).sort((a, b) => a - b);
  const med = hs[Math.floor(hs.length / 2)] || 8;
  const small = it => (Math.abs(it.transform[3]) || 8) < med * 0.8;
  // d'abord le texte normal, puis les petits caractères (exposants : « 1er ») rattachés à la ligne la plus proche
  for (const pass of [false, true]) for (const it of items) {
    if (!it.str || small(it) !== pass) continue;
    const x = it.transform[4], y = it.transform[5], h = Math.abs(it.transform[3]) || 8;
    let row = pass
      ? rows.filter(r => Math.abs(r.y - y) < med).sort((a, b) => Math.abs(a.y - y) - Math.abs(b.y - y))[0]
      : rows.find(r => Math.abs(r.y - y) < Math.max(2, h * 0.4));
    if (!row) rows.push(row = { y, parts: [] });
    row.parts.push({ x, s: it.str, w: it.width || 0, sup: pass && y > row.y + 1 });
  }
  rows.sort((a, b) => b.y - a.y);
  return rows.map(r => {
    r.parts.sort((a, b) => a.x - b.x);
    let out = '', end = null;
    for (const p of r.parts) {
      if (end !== null && !p.sup && p.x - end > 1.5 && !out.endsWith(' ') && !p.s.startsWith(' ')) out += ' ';
      out += p.s; end = p.x + p.w;
    }
    return out.replace(/\s+/g, ' ').trim();
  }).filter(Boolean);
}
