# Maquette du mode Learning

Prototype cliquable de l'écran du mode Learning du clone, sur téléphone et sur ordinateur, avec les jetons de la maquette de connexion (Graphite, sombre). C'est une proposition, à relire par Julien : rien n'est construit dans `console/`. Le cadrage est dans [docs/clone-agent/20-learning.md](../../clone-agent/20-learning.md).

## Ouvrir

```bash
cd docs/maquettes && python3 -m http.server 8000
```

Puis ouvrir http://localhost:8000/learning/. Le choix en bas à droite charge un scénario : la naissance (1 %), un titulaire régulier au 30e jour, un titulaire qui a éteint le mode depuis 75 jours (l'érosion).

## Ce qu'elle contient

- L'interrupteur du mode, la jauge du learning score, le « i » qui explique pourquoi il n'atteint jamais 100 %, la tendance de la semaine ou l'érosion.
- Les cinq dimensions, l'historique des 90 derniers jours, le prochain pas.
- Une séance de cinq questions : chaque réponse fait monter la jauge, avec le gain affiché.
- Les trois canaux, et l'accord exprès demandé avant l'observation de l'écran.
- Sur téléphone, une colonne et des fenêtres qui montent du bas ; sur ordinateur, deux colonnes, la jauge restant visible.

Le score y est calculé par la même formule que le moteur (`clone/commun/apprentissage.ts`), recopiée dans la page. Les mascottes et le logo viennent de `../connexion/images/`.
