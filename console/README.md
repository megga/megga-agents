# La console MEGGA (lot 8.1)

L'espace client : connexion, création d'un agent (prénom et métier), conversation avec lui. D'après la maquette validée par Julien et la designer (Plaquette MEGGA 2). La conception : [docs/superpowers/specs/2026-11-17-console-socle-design.md](../docs/superpowers/specs/2026-11-17-console-socle-design.md).

| Brique | Rôle |
|---|---|
| Next.js 16, Tailwind 4, [shadcn/ui](https://ui.shadcn.com) | l'application et ses pièces (`src/components/ui`), aux jetons de la maquette (`src/app/globals.css`) |
| [Better Auth](https://better-auth.com) | la connexion : clé d'accès (WebAuthn), ou courriel et mot de passe avec la double authentification ; Google et Microsoft dès que leurs clés sont posées |
| [CopilotKit](https://copilotkit.ai) et AG-UI | la conversation : `/api/copilotkit` branche chaque agent du compte au serveur d'agents |
| `agents/serveur.py` | le serveur d'agents de l'essai local : un agent Agno par agent de la console, consignes tirées des gabarits et du noyau |

Tous les textes visibles sont dans `src/lib/textes.ts`.

## La preuve d'identité (le plancher du clone)

La session garde trois heures (`src/lib/preuve.ts`, `src/lib/auth.ts`) ; le mot de passe seul n'en pose aucune.

- **`forteLe`, l'authentification forte** : une clé d'accès, ou le code de l'application. Pour un compte qui a l'une ou l'autre, seule elle part à la porte et ouvre le plancher.
- **`courrielLe`, le code reçu par e-mail** : la preuve d'un compte de clone qui n'a ni clé ni application (`api/clone/preuve`). Pour un tel compte, seule elle part à la porte et ouvre le plancher (décision de Julien du 29.11.2026, Q6 de l'audit).
- **`preuveLe`, la preuve d'identité** : la clé, le code de l'application, un code de secours, le code par e-mail ou l'inscription. Elle ouvre les gestes sur les facteurs. Elle ne vaut jamais au plancher : un code de secours sert à qui a perdu son téléphone, pour poser une nouvelle clé ou application.


- **Le clone.** Quand le titulaire valide une proposition, la console demande à la porte une session qui porte `forte_le` (l'heure de `forteLe`, ou de `courrielLe` pour un compte sans clé ni application, en millisecondes, si elle a moins de 12 heures : `preuvePlancher`, `src/lib/clone-session.ts`). La porte exige une preuve de moins de 10 minutes pour valider un engagement au plancher (payer, signer, supprimer... ; la carte le dit, `plancher`), quand `PLANCHER_PREUVE` vaut `1`. Sinon, l'écran demande la clé, le code de l'application ou, sans l'une ni l'autre, le code reçu par e-mail (jamais un code de secours), puis le geste repart seul.
- **Les facteurs.** Ajouter, montrer ou retirer une clé d'accès ou la double authentification demande une preuve d'identité de moins de 10 minutes (`preuveLe`) à un compte qui a déjà l'une ou l'autre. Sans elles, la première clé se pose dans les 10 minutes qui suivent la connexion.
- **Les mauvais codes.** Cinq mauvais codes d'affilée dans une session ouverte la ferment.
- **Le domaine des clés.** Une clé posée sur `app.megga.ai` sert sur `console.megga.ai` : elles sont liées au domaine commun des deux adresses (`megga.ai`), ou à `PASSKEY_RP_ID`. En local, sans domaine commun, à l'adresse de l'espace client (`app.localhost`).

## La page Sécurité (le clone)

D'après docs/clone-agent/24, étape 1 (`/clone/securite`). Juste après l'inscription, la carte de la première fois est à part (`/clone/securite/premiere`) : une adresse par temps, dans la coquille de l'onboarding, sans fenêtre (`premiere/adresses.ts`).

- **La preuve d'identité avant toute modification.** Pour un clone, Better Auth la demande aussi pour le mot de passe et le nom d'une clé (`CHEMINS_PREUVE_CLONE`), en plus des clés et de la double authentification. Un compte sans clé ni application la donne par un code reçu à son courriel (`/api/clone/preuve`), qui marque `preuveLe` ; la session de l'inscription naît prouvée. Un compte d'entreprise garde ses règles.
- **Le prénom** (`/api/clone/nom`) : la porte d'abord (`POST /interne/prenom`), puis le compte. `/update-user` est refusé à un clone.
- **Le mot de passe** (`/api/clone/mot-de-passe`) : l'actuel, le nouveau, et « Déconnecter les autres appareils », coché d'abord.
- **Les clés d'accès** se renomment (`/passkey/update-passkey`).
- **Les codes de secours** se voient (`/api/clone/codes-secours`, `viewBackupCodes`) ou se renouvellent (le mot de passe à l'appui).
- **Les appareils connectés** (Activité et appareils) : déconnecter un appareil, ou tous les autres, sans preuve.
- **Chaque modification** se confirme, s'écrit dans l'activité et part en courriel d'alerte à l'adresse du compte (`lib/clone-activite.ts`). La connexion, le courriel et le mot de passe oublié ont chacun leur propre alerte.
- **L'adresse de contact** : avec `CONTACT_SECURITE` (une adresse de courriel, posée au déploiement), chaque alerte dit où écrire à MEGGA. Sans elle, ou mal formée, l'alerte dit seulement de contacter MEGGA.

## Changer de courriel (le clone)

Depuis Réglages, Compte et sécurité (`/clone/reglages/compte/adresse`, route `src/app/api/clone/adresse/route.ts`), d'après docs/clone-agent/24 :

1. Un compte qui a une clé d'accès ou l'application donne d'abord sa preuve d'identité (`preuveLe`). Pour un compte sans l'une ni l'autre, le code à l'adresse actuelle est la preuve.
2. Un code part à l'adresse actuelle, puis un code à la nouvelle. Chaque code est lié à son motif, au compte et à l'adresse (`cleDeCode`) ; ils suivent les règles du code de l'inscription. Le parcours tient dans la même session, en 15 minutes (`src/lib/clone-adresse.ts`).
3. La saisie de la nouvelle adresse répond pareil qu'elle ait un compte ou non. Le refus (« ce courriel ne peut pas servir ») n'arrive qu'à la confirmation, une fois l'adresse prouvée.
4. À la confirmation : la porte d'abord (`POST /interne/courriel` : l'annuaire, puis l'instance), puis le compte de Better Auth ; si le compte refuse, la porte reprend l'ancienne adresse. Les autres sessions se ferment, celles de la porte aussi, et un courriel prévient l'ancienne adresse.

## L'activité et les alertes (le clone)

D'après docs/clone-agent/24, étape 3 (`src/lib/clone-activite.ts`, crochets dans `src/lib/auth.ts`) :

- **L'activité.** Chaque connexion de la personne (son navigateur, sa ville) et chaque modification du compte (mot de passe, double authentification, clés d'accès, codes de secours, courriel, autres appareils déconnectés, cinq codes faux, « Ce n'était pas moi ») partent à l'instance du titulaire (`POST /interne/activite`), qui les garde dans sa zone et son export. Si la porte ne répond pas, l'événement attend dans `clone_activite_attente` et repart, avec son heure, au suivant du même compte (7 jours, 200 au plus).
- **La ville, jamais l'adresse IP.** Le Worker d'hébergement écrit la ville que Cloudflare a vue (`x-megga-ville`) ; la session la garde (champ `ville`) et l'efface avec elle. L'adresse IP n'est plus gardée dans la session (`ipAddress` vidé à la création) ; la limite de débit la lit toujours dans la requête.
- **Le nouvel appareil.** Chaque navigateur reçoit un témoin d'appareil (`megga_appareil`, 400 jours) ; seule son empreinte est gardée (`clone_appareil`). Une connexion depuis un appareil inconnu d'un compte qui en connaît déjà un envoie un courriel à l'adresse du compte, sans retarder la connexion.
- **« Ce n'était pas moi ».** Depuis Sécurité, Activité et appareils (`/clone/securite/activite`, route `src/app/api/clone/activite/route.ts`) : l'autre appareil est déconnecté tout de suite, la porte aussi, sans preuve d'identité ; puis le mot de passe se change, l'actuel à l'appui, et les autres sessions se ferment.

## Le mot de passe oublié (l'espace client)

D'après docs/clone-agent/24, étape 4 (page `/connexion/oublie`, route `src/app/api/clone/mot-de-passe-oublie/route.ts`) :

1. « Mot de passe oublié ? », sur la connexion de l'espace client. Un code part au courriel s'il est celui d'un titulaire (la porte branchée) ou d'un client d'entreprise dont la place est en cours, avec ou sans clone ; jamais pour un membre de l'équipe, même s'il a aussi un clone (Julien, 23.12.2026) ; sa place finie, il est un titulaire comme un autre (Julien, 24.12.2026). La réponse est la même dans tous les cas, et ce qui dépend du compte se fait après elle. Le code suit les règles de celui de l'inscription, lié au compte et à son adresse (`cleDeCode("oubli", …)`).
2. Le code, puis le nouveau mot de passe. Un mot de passe refusé ne consomme pas le code. La console crée un jeton d'une minute, puis appelle `/reset-password` de Better Auth : il pose le mot de passe et ferme toutes les sessions (`revokeSessionsOnPasswordReset`) ; `onPasswordReset` révoque celles de la porte. Sans `sendResetPassword`, `/request-password-reset` reste fermé : aucun lien de réinitialisation ne part.
3. L'activité du clone, s'il y en a un, le note (`mot_de_passe_oublie`), le journal de l'admin aussi pour un client d'entreprise (`compte.motDePasse`), et un courriel prévient l'adresse du compte. La double authentification et les clés d'accès ne changent pas : la connexion suivante demande toujours le code de l'application, et un clone ouvert depuis une entreprise, son facteur. Une clé d'accès seule ne se demande pas ailleurs : qui l'a perdue entre par son mot de passe (Julien, 24.12.2026).

## Lancer en local

```bash
uv venv --python 3.12 && uv pip install -e ".[test]" "ag-ui-protocol==1.0.0"
```

```bash
cd console && npm ci && cp .env.example .env.local
```

Remplir `BETTER_AUTH_SECRET` et `AGENTS_JETON` dans `.env.local`, puis, depuis la racine du dépôt (sans `ANTHROPIC_API_KEY`, l'agent répond avec un modèle d'essai, sans réseau) :

```bash
AGENTS_JETON=<le même> .venv/bin/python -m uvicorn serveur:app --app-dir console/agents --host 127.0.0.1 --port 8100
```

```bash
cd console && npm run dev
```

### L'admin et l'atelier d'essai

L'admin (`/admin`) lit l'atelier. En local, jamais la production : l'atelier d'essai (`agents/atelier_essai.py`), le vrai atelier sur une porte simulée, avec six clients fictifs (une boulangerie qui va bien, un garage en panne, une agence en écart, un chalet installé hors Cloudflare, un fleuriste dont le conteneur ne répond plus, une librairie jamais mise en service). Sa base est dans `.donnees/atelier-essai` ; l'effacer le repeuple. Depuis `console/` :

```bash
ATELIER_JETON=<un jeton> ../.venv/bin/python -m uvicorn atelier_essai:app --app-dir agents --host 127.0.0.1 --port 8198
```

Puis la console contre lui (ou `ATELIER_URL` et `ATELIER_JETON` dans `.env.local`) ; sans `ATELIER_URL`, les écrans du moteur disent qu'il n'est pas branché :

```bash
ATELIER_URL=http://127.0.0.1:8198 ATELIER_JETON=<le même> npm run dev
```

Pour entrer dans `/admin`, il faut un superadmin : cette commande imprime le lien d'invitation du premier, à ouvrir une fois connecté avec ce courriel. Elle ne lit pas `.env.local` : passez-lui la base (`CONSOLE_BASE`, ici `.donnees/console.sqlite`), et `BETTER_AUTH_URL` (par défaut `http://localhost:3000`) quand elle diffère de celle de la console. Sans base nommée, elle refuse : une invitation écrite par erreur dans un fichier local ne vaudrait rien en ligne.

```bash
CONSOLE_BASE=.donnees/console.sqlite npm run admin:inviter -- <courriel>
```

En ligne, la base est dans le conteneur de la console (l'option B, phase 6) : la commande demande l'invitation au Worker `megga-console`, avec son jeton d'administration tapé en masqué, dans un sous-shell (les parenthèses) : il meurt avec lui, rien ne reste exporté dans le terminal.

```bash
( read -rs CONSOLE_ADMIN_JETON && export CONSOLE_ADMIN_JETON && CONSOLE_ADMIN_URL=https://console.megga.ai npm run admin:inviter -- <courriel> )
```

### En ligne

`https://console.megga.ai` : l'image (`Dockerfile`) dans un conteneur Cloudflare, derrière le Worker `megga-console` (`hebergement/`). Un compte ne s'y crée que par invitation (`CONSOLE_INSCRIPTION`, libre seulement si elle vaut `ouverte`, comme en local). La base, les secrets, le déploiement et les premiers superadmins : [docs/console-en-ligne.md](../docs/console-en-ligne.md).

```bash
cd console/hebergement && npm ci && npm test
```

### La base

SQLite partout : en local et dans les essais (`.donnees/console.sqlite`, ou `CONSOLE_BASE`), comme en production, où le fichier est dans le conteneur et recopié dans R2 (l'option B). Postgres est retiré avec Neon le 14.12.2026 : `CONSOLE_BASE_URL` est refusée. Tout le SQL passe par l'interface de `src/lib/donnees`. Les tables se créent à la première requête (`pret()`, `src/lib/base.ts`).

## Essais

```bash
cd console && npm test && npm run typecheck && npm run lint
```

```bash
.venv/bin/python -m pytest -q console/agents
```

```bash
cd console && npx playwright install chromium && npm run test:e2e
```

Rien n'est déployé sans « Fusionne et déploie » de Julien.
