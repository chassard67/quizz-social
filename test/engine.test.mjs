import assert from 'node:assert/strict';
import * as G from '../src/game.js';

const quiz = { theme: 'Test', items: [
  { rub: 'R1', num: '1/a', texte: 'A vrai', rep: true, expl: 'e1' },
  { rub: 'R1', num: '1/b', texte: 'B faux', rep: false, expl: 'e2' },
  { rub: 'R2', num: '2/a', texte: 'C vrai', rep: true, expl: 'e3' }] };
let t = 1000;
const s = G.createGame('ABCD', t);
const H = m => G.handle(s, m, { now: t, host: true, online: ['p1', 'p2', 'p3'] });
const P = (pid, m, online = ['p1', 'p2', 'p3']) => G.handle(s, m, { now: t, pid, online });

assert.equal(P('p1', { t: 'quiz', quiz }), "Seul l'écran qui anime le quiz peut faire ça.");
assert.equal(H({ t: 'quiz', quiz }), undefined);
assert.equal(P('p1', { t: 'join', name: 'Léa' }), undefined);
assert.equal(P('p2', { t: 'join', name: 'léa' }), undefined);
assert.equal(s.players.p2.name, 'léa 2', 'nom en double');
assert.equal(P('p3', { t: 'join', name: 'Max' }), undefined);
// pas de réponse avant le début
assert.ok(P('p1', { t: 'answer', v: true }));
// quiz incomplet refusé
H({ t: 'quiz', quiz: { theme: 'x', items: [{ texte: 'sans réponse', rep: null }] } });
assert.ok(H({ t: 'start' }));
H({ t: 'quiz', quiz });
assert.equal(H({ t: 'duration', sec: 60 }), undefined);
assert.equal(H({ t: 'start' }), undefined);
assert.equal(s.phase, 'question'); assert.equal(s.endsAt, t + 60000);
// le téléphone ne voit pas la réponse
const pv = G.view(s, { role: 'phone', pid: 'p1' }, { online: ['p1'] });
assert.equal(pv.item.rep, undefined); assert.equal(pv.item.expl, undefined); assert.equal(pv.quiz, undefined);
// on peut changer d'avis
P('p1', { t: 'answer', v: false }); P('p1', { t: 'answer', v: true });
assert.equal(s.answers[0].p1, true);
P('p2', { t: 'answer', v: false });
assert.equal(s.endsAt, t + 60000, 'pas tout le monde');
P('p3', { t: 'answer', v: true });
assert.equal(s.endsAt, t + G.HURRY_MS, 'tout le monde a répondu → suite');
t += G.HURRY_MS;
assert.ok(P('p2', { t: 'answer', v: true }), 'trop tard');
assert.equal(G.tick(s, t), true); assert.equal(s.qi, 1);
// joueur hors ligne ignoré pour l'accélération ; arrivée en cours de quiz
P('p4', { t: 'join', name: 'Zoé' });
P('p1', { t: 'answer', v: false }, ['p1']);
assert.equal(s.endsAt, t + G.HURRY_MS);
P('p4', { t: 'answer', v: false });
H({ t: 'skip' }); assert.equal(s.qi, 2);
P('p1', { t: 'answer', v: true }); P('p4', { t: 'answer', v: true });
t += 70000; G.tick(s, t);
assert.equal(s.phase, 'correction'); assert.equal(s.ci, 0);
const tv = G.view(s, { role: 'tv', host: true }, {});
assert.deepEqual(tv.right, ['Léa', 'Max']); assert.deepEqual(tv.wrong, ['léa 2']); assert.deepEqual(tv.none, ['Zoé']);
H({ t: 'corr', dir: 1 }); H({ t: 'corr', dir: 1 }); H({ t: 'corr', dir: 1 });
assert.equal(s.phase, 'ranking');
const r = G.ranking(s);
// Léa : V,F,V = 3 ; Max : V = 1 ; léa 2 : F = 0 ; Zoé : F,V = 2
assert.deepEqual(r.map(x => [x.name, x.score, x.rank]), [['Léa', 3, 1], ['Zoé', 2, 2], ['Max', 1, 3], ['léa 2', 0, 4]]);
// ex æquo au même rang
s.answers[2].p4 = true; s.answers[0].p4 = true;
const r2 = G.ranking(s);
assert.deepEqual(r2.slice(0, 2).map(x => x.rank), [1, 1]);
assert.equal(r2[2].rank, 3);
H({ t: 'corr', dir: -1 }); assert.equal(s.phase, 'correction'); assert.equal(s.ci, 2);
H({ t: 'restart' }); assert.equal(s.phase, 'lobby'); assert.equal(Object.keys(s.players).length, 4);
H({ t: 'kick', pid: 'p2' }); assert.equal(s.players.p2, undefined);
// pause, reprise, arrêt anticipé, rejouer
H({ t: 'quiz', quiz }); H({ t: 'start' });
t += 10000; H({ t: 'pause' });
assert.equal(G.nextDeadline(s), 0); assert.equal(G.tick(s, t + 999999), false);
t += 300000; assert.equal(P('p1', { t: 'answer', v: true }, ['p1']), undefined, 'réponse possible en pause');
H({ t: 'pause' }); assert.equal(s.endsAt, t + 50000, 'le chrono reprend où il était');
G.tick(s, s.endsAt); assert.equal(s.qi, 1);
H({ t: 'finish' }); assert.equal(s.phase, 'correction');
assert.equal(G.view(s, { role: 'tv', host: true }, {}).n, 2, 'on ne corrige que les 2 premières');
H({ t: 'corr', dir: 1 }); H({ t: 'corr', dir: 1 }); assert.equal(s.phase, 'ranking');
H({ t: 'replay' }); assert.equal(s.phase, 'question'); assert.equal(s.qi, 0); assert.equal(s.limit, null);
console.log('engine ok');
