# ✅ Quizz social

Quiz VRAI / FAUX tiré de la rubrique « Testez vos connaissances » de RF Paye.
La télé affiche les affirmations, chacun répond depuis son téléphone (QR code), puis correction et classement.

## Mettre en ligne sur Cloudflare

1. Cloudflare → **Workers & Pages → Créer → Importer un dépôt Git** → choisir `quizz-social`.
2. Commande de build vide, commande de déploiement `npx wrangler deploy` (proposée par défaut).
3. Domaine perso : réglages du Worker → **Domains & Routes → Add → Custom domain** → `quizz-social.chassard.org`.

Chaque `git push` sur `main` redéploie.

## Jouer

1. Sur l'ordi branché à la télé, ouvrir l'adresse : une partie est créée (code à 4 lettres + QR code).
2. **Récupérer le quiz** : coller l'adresse de l'article RF Paye (ex. `https://rfpaye.grouperf.com/article/0375/ms/20261105193024616.html`) puis « Récupérer ». En secours : déposer le PDF du numéro, la page du quiz est trouvée toute seule.
3. **Relire** : thème, rubriques, affirmations, réponse VRAI/FAUX et explication sont modifiables. Les réponses sont visibles à cette étape.
4. **✔ Valider et afficher le QR code** : grand QR code, les prénoms s'affichent au fur et à mesure.
5. **▶ Lancer le quiz** une fois tout le monde connecté : chaque affirmation dure 1 min (réglable), lecture comprise. Les joueurs peuvent changer d'avis jusqu'à la fin du temps ; dès que tout le monde a répondu, on passe à la suivante (2 s plus tard). Boutons « ⏸ Pause » (ou touche P / Espace : chrono figé), « +30 s » et « Question suivante ». L'affirmation s'affiche aussi sur chaque téléphone, au-dessus des boutons VRAI / FAUX. Le bouton **📱 QR code** (ou la touche Q) réaffiche le QR code à tout moment pour un retardataire.
6. **Correction** affirmation par affirmation (bonne réponse, explication RF, qui a eu bon ; sur les téléphones : l'affirmation, la bonne réponse, sa propre réponse et l'explication), avec ◀ ▶ ou les flèches du clavier, puis **classement** : 1 point par bonne réponse, ex æquo au même rang.

**⏹ Partie…** (pendant le quiz, la correction ou le classement) : terminer ici (correction et classement des affirmations déjà jouées), recommencer depuis la question 1, arrêter et revenir au QR code, changer de quiz en gardant les joueurs, ou nouvelle partie (nouveau QR code).

On peut rejoindre en cours de route. Un téléphone en veille se reconnecte en revenant sur la page. Seul l'écran qui a créé la partie l'anime ; il la retrouve après un rechargement. « Rejouer » garde les joueurs, « Nouvelle partie » repart de zéro.

## Développement

`npm install`, `npm run dev` (http://localhost:8787), `npm test`.

- `src/game.js` : règles (état + actions), `src/room.js` : Durable Object (WebSocket, chrono), `src/index.js` : routes (`/api/rf` relaie uniquement les pages `grouperf.com`).
- `public/js/parse.js` : extraction du quiz (page web et PDF), `public/js/pdflines.js` : lignes d'une page PDF (pdf.js, dans `public/vendor`).
