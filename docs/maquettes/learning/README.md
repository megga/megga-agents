# Maquette du mode Learning

Prototype cliquable de l'écran du learning score et du mode Learning du clone, sur téléphone et sur ordinateur, avec les jetons de la maquette de connexion (Graphite, sombre). C'est une proposition, à relire par Julien : rien n'est construit dans `console/`. Le cadrage est dans [docs/clone-agent/20-learning.md](../../clone-agent/20-learning.md).

## Ouvrir

```bash
cd docs/maquettes && python3 -m http.server 8000
```

Puis ouvrir http://localhost:8000/learning/. Le choix en bas à droite charge un scénario : la naissance (1 %), un titulaire régulier au 30e jour, un titulaire qui a éteint le mode depuis 75 jours (l'érosion).

## Ce qu'elle contient

- La jauge du learning score, le « i » qui explique pourquoi il n'atteint jamais 100 %, la tendance de la semaine ou l'érosion.
- Les deux voies pour le faire monter : répondre à des questions (à tout moment, 15 réponses par jour au plus), ou allumer le mode Learning, qui laisse le clone observer.
- Les cinq dimensions, l'historique des 90 derniers jours, le prochain pas.
- Cinq questions : chaque réponse fait monter la jauge, avec le gain affiché, mode Learning allumé ou non.
- Ce que le mode Learning observe (les comptes, l'écran), et l'accord exprès demandé avant l'observation de l'écran.
- Sur téléphone, une colonne et des fenêtres qui montent du bas ; sur ordinateur, deux colonnes, la jauge restant visible.

Le score y est calculé par la même formule que le moteur (`clone/commun/apprentissage.ts`), recopiée dans la page. Les mascottes et le logo viennent de `../connexion/images/`.
