# Les simulations

Des personnes inventées se servent du clone, avec le vrai moteur et de fausses applications. Hors de la CI : elles appellent un modèle payant, choisi par `SIMULATION_*`, et ne remplacent aucun essai.

| Ce qui est joué | Fichiers |
| --- | --- |
| Les workflows livrés, dans quatre langues : cas propres, brouillons, vides, piégés, pannes, refus, arrêts, sans le titulaire | `scenarios.mjs` (écrit les scénarios), `cas.mjs` (compose les cas), `workflows-*.sim.ts`, `juger.mjs` |
| Une demande en langage courant, jusqu'au bon workflow | `ecrire-demandes.mjs`, `demandes-*.sim.ts` |
| De longues conversations : retenir, corriger, changer d'avis, cloisons entre agents, demande confiée | `conversations-*.sim.ts` |
| La même mémoire, confirmée dans le portrait | `memoire.sim.ts` |
| Des routines matin après matin : pause, reprise, consigne corrigée, arrêt | `routines.sim.ts` |
| L'agent d'une entreprise, cas par cas (`entreprises/evaluation/README.md`) | `entreprises.sim.ts` |
| Deux ans de calendrier dans huit fuseaux, sans modèle | `calendrier.sim.ts` |

## Lancer

```sh
cd clone
export SIMULATION=1 NODE_USE_ENV_PROXY=1 SIMULATION_SOLDE_MIN=3
SIMULATION_NOM=essai SIMULATION_DEPENSE_MAX=1 npx vitest run simulations/routines
```

`SIMULATION_NOM` nomme les relevés (`.essai/sim/releve-<nom>.jsonl`, `modeles-<nom>.jsonl`), ignorés par git. Deux gardes arrêtent les appels : le solde du compte ne passe pas sous `SIMULATION_SOLDE_MIN`, et l'essai ne dépense pas plus de `SIMULATION_DEPENSE_MAX` (en dollars, compté sur les jetons).

## Ce qu'une simulation prouve, et ne prouve pas

- Elle prouve la mécanique : l'ordre des étapes, les pauses, les refus, ce qui part ou non sans accord.
- Le modèle joué n'est pas celui de la production : la qualité des textes et le choix du workflow sont indicatifs.
- Les fausses applications ne connaissent pas le format de chaque vraie application : un essai sur un vrai compte reste nécessaire.
- Que des personnes et des adresses inventées, jamais un compte ni un contenu réel. Un relevé ne se verse pas au dépôt.
