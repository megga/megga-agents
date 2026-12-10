# Lancer le plan

Le plan est dans `PLAN.md`. La boucle le déroule seule, une session de Claude par tâche. Chaque session part d'une fenêtre de contexte neuve : elle ne peut donc pas arriver au bout de la sienne au milieu du plan. Ce qui passe d'une session à l'autre est écrit dans le fichier d'état.

## Avant de lancer

1. Mettre le dépôt à jour : `git fetch origin && git switch main && git pull`. Le plan et la toile restent sur la branche `megga/plan-thomas-maquette`, sans fusion : la boucle en tient une copie dans `~/.megga-plan-thomas/plan`, remise à jour à chaque session. Une autre branche : `BRANCHE=...`. Le script `boucle.sh` se prend sur cette branche (`git show origin/megga/plan-thomas-maquette:docs/plan-thomas/boucle.sh > boucle.sh`).
2. Ranger les cibles des essais d'attaque (le message de Julien du 08.12.2026) dans `megga-securite/CIBLES.md`.
3. Choisir le mode de permission des sessions. Personne n'est là pour répondre à une demande d'accord, donc deux choix seulement tiennent :
   - `MODE=bypassPermissions` : les sessions font tout sans demander. À réserver à un clone du dépôt dédié à la boucle, sur une machine sans secret de production à portée.
   - `MODE=acceptEdits`, avec une liste de commandes permises dans `.claude/settings.local.json` (git, gh, npm, npx, python, pytest). Plus sûr ; une commande hors liste est refusée et la tâche finit « bloquée ».

## Lancer

```bash
MODE=bypassPermissions SECURITE=~/megga-securite docs/plan-thomas/boucle.sh
```

Dans un terminal qui reste ouvert (`tmux` ou `caffeinate -i` sur Mac, pour que la machine ne dorme pas).

## Suivre et arrêter

- L'état : `~/.megga-plan-thomas/ETAT.md`. Les journaux : `~/.megga-plan-thomas/journal/`.
- Arrêter après la session en cours : `touch ~/.megga-plan-thomas/ARRET`. Reprendre : supprimer ce fichier et relancer la boucle.
- Crédit épuisé : la boucle attend (10 minutes, puis de plus en plus, une heure au plus) et reprend seule au renouvellement.

## Ce qui attend un humain

Les lignes « prête, attend Thomas » de l'état : Thomas relit, fusionne et déploie. Les lignes « bloquée » disent ce qu'il faut fournir. La rubrique « Ordre de migration » est remplie par Thomas ou Julien ; vide, la boucle suit l'ordre par défaut du plan, toutes les planches comprises. La boucle fusionne et déploie elle-même par les flux du dépôt ; le jeton `gh` de Thomas doit donc pouvoir lancer les flux « déployer ».
