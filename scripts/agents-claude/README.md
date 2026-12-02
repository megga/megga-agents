# Agents spécialisés de l'équipe

Vingt et un agents `megga-*` tirés du catalogue (`atelier/gabarits/catalogue/`), avec les règles MEGGA, la carte de la plateforme et un bloc par métier. Les six relecteurs sont en lecture seule. Une table de routage dans `~/.claude/CLAUDE.md` fait choisir à chaque session l'agent du bon métier.

Le script n'écrit que ses fiches `~/.claude/agents/megga-*.md` et son bloc entre marques dans `~/.claude/CLAUDE.md` ; le reste du fichier ne change pas. Une fiche `megga-*` ou un bloc écrits par un autre générateur l'arrêtent sans rien écrire. Il faut Python 3.9 et git 2.31 ou plus.

## Installer

Depuis la racine du dépôt :

```bash
python3 -I scripts/agents-claude/installer.py --toile <lien> --site <lien>
```

Les liens des artefacts de la toile et du site, Julien les partage. Sans eux, les agents de design demandent le lien quand il leur manque.

Le script fait d'abord `git fetch origin main`, puis lit le catalogue dans `origin/main`.

## Options

| Option | Effet |
|---|---|
| `--dest <dossier>` | écrit ailleurs que dans `~/.claude`, pour un essai |
| `--sans-fetch` | pas de `git fetch`, `origin/main` lu tel quel |
| `--ref <réf>` | lit le catalogue dans une autre référence git que `origin/main` ; une référence introuvable arrête tout |
| `--forcer` | remplace le travail d'un autre générateur (fiches `megga-*`, bloc de routage) ; chaque fichier remplacé est d'abord copié en `<nom>.avant-forcer` |
| `--retirer` | désinstalle |

## Skills d'écriture

`megga-textes` et `megga-redacteur` s'appuient sur deux skills à installer à part, tous deux sous licence MIT : `humaniseur-fr` (samber/cc-skills) pour le français et `humanizer` (blader/humanizer) pour l'anglais. Sans eux, les deux agents travaillent quand même, sans cette grille.

```bash
git clone --depth 1 https://github.com/samber/cc-skills.git /tmp/cc-skills && mkdir -p ~/.claude/skills/humaniseur-fr && cp /tmp/cc-skills/skills/humaniseur-fr/SKILL.md /tmp/cc-skills/LICENSE ~/.claude/skills/humaniseur-fr/
```

```bash
git clone --depth 1 https://github.com/blader/humanizer.git /tmp/humanizer && mkdir -p ~/.claude/skills/humanizer && cp /tmp/humanizer/SKILL.md /tmp/humanizer/LICENSE ~/.claude/skills/humanizer/
```

## Relancer après un changement

Depuis la copie du dépôt qui est sur `main` (sans changer de branche) :

```bash
git pull --ff-only
python3 -I scripts/agents-claude/installer.py --toile <lien> --site <lien>
```

Seuls les fichiers qui changent sont réécrits ; une fiche sortie de la sélection est retirée si ce script l'avait écrite. Une nouvelle session les charge.

## Désinstaller

```bash
python3 -I scripts/agents-claude/installer.py --retirer
```

Retire les fiches et le bloc écrits par ce script, rien d'autre.
