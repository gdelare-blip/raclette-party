# Raclette Party

L'assistant raclette qui règle **le** problème : avoir dans son assiette, au même moment, le fromage fondu, la viande chaude, la patate chaude et la charcuterie.

L'appli part du moment où tout doit être prêt et calcule chaque geste à rebours :

| Heure  | Geste                         | Pourquoi                        |
|--------|-------------------------------|---------------------------------|
| 21:28  | Pose ton fromage              | 4 min de fonte                  |
| 21:29  | Mets ta viande sur la plaque  | 3 min pour chauffer             |
| 21:30:30 | Retourne ta viande          | à mi-cuisson (désactivable)     |
| 21:31  | Épluche ta patate             | elle sort bien chaude           |
| 21:31:30 | Sers ta charcuterie         | pas de cuisson, juste à temps   |
| 21:32  | À table !                     | tout arrive ensemble            |

## Version 1 : une tablette au milieu de la table

- **La tablée** : chaque convive a sa carte, sa couleur (une pince de la même couleur sur le manche du poêlon) et son compte à rebours.
- **Poêlon / plaque / assiette** : seuls le fromage et la viande ont un temps de cuisson ; patate et charcuterie sont des gestes placés juste avant la fin.
- **Recalage en direct** : fromage posé en retard ? Tout le planning se décale. « Pas encore fondu » ajoute 30 s.
- **Annonces à voix haute** : « Greg, pose ton fromage ! », « Léa, ton assiette est prête ! », « Max, ton poêlon va brûler ! ».
- **Rythme** : *cool* (on relance quand on veut) ou *gourmand* (l'assiette suivante fond pendant qu'on mange).
- **Réglage des temps** par fromage, viande, patate, charcuterie, avec **calibrage automatique** : si tu sors souvent ton poêlon en avance, le temps de ce fromage baisse.
- **Le jeu** : poêlon parfait (+50, servi dans les 15 s autour du moment idéal), combos, badges, défi de tablée « la synchro » (toute la tablée servie dans la même minute, +100 chacun), classement.
- **Bilan de fin de soirée** pour chaque convive : titre (« le Maître du gratiné »…), poêlons, poêlons parfaits, fromages goûtés, meilleur combo, création de la soirée, badges. À partager ou imprimer.
- Fonctionne hors connexion une fois chargée, garde l'écran allumé, et reprend là où elle en était si on recharge la page.

## Lancer l'appli

Aucune installation, aucun outil de compilation : c'est du HTML, CSS et JavaScript.

```bash
python3 -m http.server 8080   # ou : npm start
```

Puis ouvrir `http://localhost:8080` sur la tablette (même wifi : `http://<ip-de-l-ordi>:8080`).

Pour l'avoir en ligne, le plus simple est **GitHub Pages** (Settings › Pages › Deploy from a branch › `main` / root). Sur un dépôt privé, Pages demande un compte GitHub payant ; sinon Netlify ou Cloudflare Pages font la même chose gratuitement.

Sur la tablette, « Ajouter à l'écran d'accueil » l'installe comme une appli.

## Tests

```bash
npm test
```

Les tests couvrent le planning à rebours, les recalages, le calibrage et le jeu (`tests/planner.test.js`).

## Organisation du code

```
index.html            page unique
css/style.css         le style (jaune fromage, crème, brun)
js/planner.js         le moteur : planning à rebours, recalage, calibrage
js/game.js            points, combos, badges, synchro, bilan
js/voice.js           annonces vocales et bips
js/app.js             l'interface et l'état (sauvegardé dans le navigateur)
sw.js                 fonctionnement hors connexion
```

## Prochaines étapes

- Chaque convive sur son téléphone (QR code pour rejoindre la tablée), avec synchronisation en temps réel.
- Profils invités sans téléphone gérés par un voisin.
- Plus de défis et de badges.
