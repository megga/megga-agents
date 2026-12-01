# Phase 6, lot 4 : les écritures de sécurité confirmées et le registre d'effacements

Le 01.12.2026. Branche `megga/base-phase-6-lot-4`, partie de `main` (`e1b0aad8`, la PR 301 comprise). Le plan : [phase-6.md](phase-6.md) (branche `megga/base-phase-6-console-plan`), sections 2.3, 6, 7 (essai 4), 9 (D3 et D6), 12 et 14.4. Les deux décisions de Julien du 30.11.2026 : D3, la recopie confirmée ; D6, le registre d'effacements pour la console.

Les commits : `922760a1` (le code, les essais, le flux), et ce document.

Rien n'est fusionné ni déployé. Aucun secret posé, aucune ressource Cloudflare créée, aucun accès à Neon : les essais tournent contre un Postgres jetable de ce poste.

## 1. Ce qui est fait

| Fichier | Ce qu'il fait |
|---|---|
| `console/src/lib/donnees/recopie.ts` | `confirmer()` : la confirmation par la recopie ; `inscrireEffacement()` : la demande au registre de l'objet |
| `console/src/lib/recopie-confirmee.ts` (neuf) | l'extension Better Auth qui confirme les gestes de sécurité de Better Auth |
| `console/src/lib/auth.ts` | un seul appel : l'extension, avant `nextCookies` |
| `console/src/app/api/clone/*` (7 routes) | la confirmation des gestes de la console hors de Better Auth |
| `console/src/lib/admin/recopie.ts` (neuf), `membres.ts`, `invitations.ts`, `roles.ts`, `comptes.ts` | la confirmation des gestes de l'administration |
| `console/src/lib/clone.ts` | `effacerCompte` : le registre d'abord, puis l'effacement, puis la confirmation |
| `console/amorce/compte.mjs` (neuf) | l'effacement d'un compte, en un seul endroit : la console, l'amorce et l'outil de la migration l'appellent |
| `console/amorce/effacements.mjs` (neuf) | le point d'accroche de l'amorce : `node effacements.mjs rejouer <base>` |
| `console/hebergement/src/index.js` | le chemin du conteneur vers le registre de l'objet (`effacements.megga.internal`) |
| `console/migration/migration.ts`, `commande.ts` | le rejeu partagé sur la copie et chez Neon ; le retour qui compare Neon à ce que l'objet garde de lui |
| `.github/workflows/console.yml` | le job `image` vérifie que la fonction d'effacement est dans l'image |
| Essais | `tests/confirmation.test.ts`, `tests/effacement-compte.test.ts`, `tests/recopie-auth.test.ts`, `amorce/test/confirmation.test.mjs`, `amorce/test/effacements.test.mjs`, `hebergement/test/effacements.test.js`, `migration/essais/registre-retour.test.ts` |

### 1.1 La confirmation (D3)

`confirmer()` demande `POST /sync` à la socket de contrôle de Litestream (`MEGGA_LITESTREAM_SOCKET`), avec `wait` et un délai de 9 s, et exige un TXID local non nul et un TXID recopié au moins égal. Sinon, `RecopieNonConfirmee` ; 10 s au plus de bout en bout. Une réponse sans TXID est un refus (plus strict que le noyau). Hors de `MEGGA_RECOPIE=1`, elle ne fait rien : les essais, les parcours e2e et la console sur Neon ne changent pas.

**Dans Better Auth, une extension, pas une ligne du crochet `after` de la console.** Lu dans Better Auth 1.7.25 (`api/dispatch.mjs`, `getHooks`) : les crochets `after` des extensions passent après celui de la console, donc après toutes ses écritures (le journal, l'activité, la révocation à la porte du clone). C'est ce que le plan demande : « confirmer en dernier » (section 12). Et le crochet de la console rend la main tôt sur la plupart des chemins : un appel à sa fin ne les verrait pas. Une `APIError` levée dans l'extension devient la réponse : 503, `RECOPIE_NON_CONFIRMEE`, le texte d'erreur habituel. `auth.ts` gagne un import et une ligne dans la liste des extensions.

**Les chemins confirmés** :
- ceux du plan : `CHEMINS_REVOCATION` (le mot de passe changé, la double authentification retirée, une clé supprimée, les sessions révoquées), `/two-factor/enable`, `/passkey/verify-registration`, `/change-email` ;
- **ajoutés**, à valider par Julien (section 7, point 1) : `/reset-password` (il change le mot de passe et ferme les sessions), `/two-factor/generate-backup-codes` (les anciens codes ne valent plus), et l'activation de la double authentification. Lu dans Better Auth : `/two-factor/enable` ne fait que garder le secret en attente ; c'est le premier code juste (`/two-factor/verify-totp`) qui allume la double authentification, avec une session neuve. Ce chemin finit aussi une connexion (le témoin `two_factor` est là) et sert de preuve dans une session ouverte (aucune session neuve) : ni l'un ni l'autre n'est confirmé.
- jamais : une connexion, une inscription, une preuve, un code donné, le journal, un geste refusé.

**Les gestes de la console hors de Better Auth**, confirmés après leur dernière écriture (503 sinon) : fermer une autre session (« ce n'était pas moi », « déconnecter cet appareil », « fermer toutes les autres ») ; créer un mot de passe ; changer d'adresse e-mail ; délier Google, Microsoft ou Apple ; renouveler les codes de secours ; supprimer un compte, et un compte en attente d'inscription. Dans l'administration (`exigerRecopie`, un `Refus` 503 que les routes rendent tel quel) : modifier ou retirer un membre, retirer une invitation, modifier un rôle, suspendre un compte, le déconnecter, lui retirer la double authentification.

### 1.2 Le registre d'effacements (D6)

**Ce qui identifie une personne** : `compte:<identifiant>`, l'identifiant que Better Auth donne au compte. Il est aléatoire et jamais redonné ; jamais une adresse e-mail. Le registre de la porte (`porte/src/effacements.js`) n'en garde qu'une empreinte HMAC-SHA256 sous la clé de la cellule. Comme un identifiant n'est jamais redonné, l'heure de la demande n'y fait rien : un compte inscrit est effacé de toute base restaurée, quel que soit son âge.

**Le chemin du conteneur vers l'objet** : une interception de plus, `http://effacements.megga.internal`, posée par l'objet de la console après le démarrage de la recopie, quand le bail est connu. Ses props ne portent que ce bail, jamais le secret. L'entrée `EffacementsSortant` appelle l'objet (`inscrireEffacement`), qui vérifie la forme de la personne, le bail courant et le service normal, puis inscrit. Un conteneur périmé ou un service à part n'inscrit rien. Le journal ne dit qu'une inscription et la taille du registre, jamais la personne ni son empreinte. Sans ce chemin, la console tourne mais refuse toute suppression de compte (503), et l'alerte `recopie_effacements` le dit.

**La suppression d'un compte** (`effacerCompte`) : la demande au registre d'abord ; refusée ou injoignable, rien n'est effacé (503). Puis l'effacement dans une transaction, puis la confirmation par la recopie. Une confirmation refusée laisse le compte effacé ici mais pas acquitté : si une panne le perd, le registre le rejouera.

**Un seul contrat** (relecture de la phase 6, point 5) : `amorce/compte.mjs` tient la liste des lignes d'un compte (dix tables), `effacerUnCompte` et `rejouerRegistre`, écrits sur deux méthodes (`tous`, `ecrire`). La console, le point d'accroche de l'amorce (SQLite, `secure_delete`, dans l'image où `src/` n'est pas) et l'outil de la migration (la copie SQLite et Neon par `pg`) appellent les mêmes fonctions. L'empreinte de `compte.mjs` est celle de la porte, comparée au caractère près.

**Qui rejoue le registre** : l'amorce à chaque démarrage normal, avant Litestream ; le service « restauration » avant d'écrire la lignée neuve ; le service « migration » sur la copie (lot 6).

### 1.3 Le retour vers Neon (relecture de la phase 6, point 8)

`revenir` reçoit les empreintes de Neon que l'objet garde depuis la copie (`neon`). Dans une seule transaction, sous un verrou exclusif :
1. il relève les empreintes de Neon et refuse, avant toute écriture, en nommant les tables changées ; sauf si Neon est déjà exactement la base locale (le retour précédent a écrit, mais son compte rendu s'est perdu) ;
2. il remplit Neon, rejoue le registre, puis vérifie les empreintes et 100 lignes prises au hasard ;
3. un écart annule tout (ROLLBACK) : rien n'est écrit, et le compte rendu ne porte pas d'empreintes. Écrit, il rend les empreintes de Neon d'après l'écriture, pour qu'un retour suivant ne soit pas bloqué.

## 2. Mesuré

Le 01.12.2026, sur le Mac de Julien (macOS, arm64), Node 26.13.0, sauf mention. Dans l'image : Node 24.22.1, `linux/amd64` émulé par colima, Litestream 0.5.18 de l'image. Postgres : un conteneur `postgres:17` jetable de ce poste, jamais Neon.

| Quoi | Comment | Résultat |
|---|---|---|
| **Une confirmation, le vrai Litestream** | `amorce/test/confirmation.test.mjs` dans l'image, la vraie réserve de la porte | **46 ms et 62 ms** (deux passages, sous l'émulation) ; le plan citait 29 à 32 ms en local (ADR-015) |
| **Une panne brutale juste après l'acquittement** | l'amorce, Litestream et la console tués d'un coup (SIGKILL), puis un conteneur neuf qui restaure depuis la réserve | la ligne confirmée est là |
| Une recopie retenue au-delà du délai | la réserve retient chaque écriture 15 s | **503 en 9,1 s** (deux passages : 9 097 et 9 129 ms) ; la console continue ; la recopie revenue, la confirmation suivante passe |
| **Une restauration après une suppression** | deux comptes, une ligne par table ; un instant ; Ondine supprimée par le chemin de la console ; restauration à l'instant | le service rejoue le registre par la vraie fonction (`effacees: 1`) ; Ondine : 0 ligne sur 10 ; Paul : 10 ; la ligne d'avant l'instant gardée |
| Le registre injoignable | `MEGGA_EFFACEMENTS_URL` vers un port fermé | 503, rien n'est effacé |
| Le vrai Better Auth de la console | `tests/recopie-auth.test.ts`, une fausse socket | inscription et connexion : aucun appel à Litestream ; déconnecter les autres appareils : une confirmation, après l'écriture ; une recopie en retard : 503 `RECOPIE_NON_CONFIRMEE` |
| Les essais du lot dans la suite de la console | SQLite, puis Postgres 17 | 23 sur 23 sur chaque moteur (confirmation 14, suppression 6, Better Auth 3) |
| **La suite de la console** | `vitest run`, SQLite puis Postgres 17 | **897 sur 897** sur SQLite, **923 sur 923** sur Postgres (3 sautés sur chacun, comme avant) ; 96 fichiers |
| La migration | `migration/essais/*.test.ts`, Postgres 17 | **29 sur 29**, dont les 6 du registre et du retour |
| La porte | `npm test` | **292 sur 292** ; `porte/` n'a pas changé |
| L'hébergement | `npm test` ; `wrangler deploy --dry-run` | **50 sur 50** ; le Worker se construit (233,68 Kio), rien n'est déployé |
| **La construction de l'image** | un Dockerfile d'essai hors du dépôt, identique sauf l'étage de construction en arm64 natif (lot 2, section 3) | 143,5 s ; 587 Mo |
| Les contrôles du job `image`, rejoués | la même image, plus ceux de ce lot | tous verts : santé, `/connexion`, Litestream 0.5.18, `/data` à `node`, la garde, la réserve muette, les versions 1, 2, 3 ; la fonction d'effacement (usage 2, un registre vide sur une base absente), `compte.mjs`, le rejeu partagé dans l'outil |
| **Toute la suite de l'amorce, dans l'image** | `node --test "amorce/test/*.test.mjs"`, le vrai Litestream, Postgres, l'outil de l'image | **93 essais, 89 au passage entier** ; trois échecs verts repris seuls (deux plantages de processus sous l'émulation, un démarrage lent) ; « l'écart de recopie » en échec, Litestream planté sous l'émulation (« fatal error: found pointer to free object »), deux fois de plus seul : le défaut connu du lot 3 (section 7, point 12), vert en natif dans le flux |
| **Les parcours de Thomas** (le clone) | `E2E_CLONE_SEUL=1 CLONE_DIR=../clone`, chaque fichier seul, la console construite à chaque fois | **9 sur 9**, sans rien changer aux parcours : `clone`, `clone-securite`, `clone-page-securite`, `clone-plancher`, `clone-compte-onglet`, `clone-connexion`, `clone-oubli`, `clone-adresse`, `clone-activite` ; `clone-connexion` vert au second passage (le premier, sous la charge de l'image émulée, attendait la conversation plus de 30 s, hors de ce lot) |
| Types et lint | `tsc --noEmit` ; `npm run lint` | 0 erreur |

Les parcours de l'administration (`admin`, `console`) demandent le serveur d'agents et l'atelier d'essai (Python) : le flux `console.yml` les passe sur Postgres à chaque PR. Les parcours du clone, eux, ne tournent que sur ce poste (`CLONE_DIR`), un fichier à la fois : la limite de 5 codes par heure et par adresse (`clone-code.ts`) fait échouer des parcours lancés d'affilée sur le même serveur.

## 3. Estimé et à vérifier

- **Estimé** : sur la plateforme, une confirmation coûtera l'aller et retour du conteneur à R2, par la réserve que sert l'objet de la porte. Les 46 à 62 ms mesurés ici sont émulés et sans réseau. Le plan garde le recours de l'ADR-004 (D1) si la confirmation se montre trop lente : seuls des gestes rares la paient, jamais une connexion.
- **À vérifier au lot 7 (le banc)** : le coût réel d'une confirmation ; l'interception `effacements.megga.internal` sur la vraie plateforme (comme celles du lot 3) ; un R2 en erreur (essayé ici : une recopie retenue, pas une réponse 5xx de R2) ; un déploiement « remplacer » pendant une écriture de sécurité (essai 7).
- **À vérifier au lot 7** : les parcours de Thomas sur la vraie console **sous Litestream** (essai 6). Ici, ils passent sur SQLite sans recopie, et la confirmation est essayée à part (le vrai Better Auth avec une fausse socket ; le vrai Litestream avec une fausse console).

## 4. Les critères du lot

| Critère | Tenu ? |
|---|---|
| `confirmer()` sous `MEGGA_RECOPIE=1` seulement, 10 s au plus, sinon 503 | oui (essais sur une fausse socket, puis le vrai Litestream) |
| Un seul appel dans `auth.ts`, en dernier, sur les chemins du plan | oui : l'extension passe après le crochet de la console ; trois chemins ajoutés (section 7, point 1) |
| Les fonctions de la console (rôle, invitation, compte supprimé) | oui, et d'autres gestes de même gravité (section 7, point 1) |
| Jamais une connexion, une preuve, un code, le journal | oui (essayé : aucun appel à Litestream à la connexion) |
| Le registre écrit avant l'effacement, par le conteneur vers l'objet, au bail | oui |
| Ce qui identifie une personne, jamais une adresse en clair | oui : `compte:<identifiant>`, sous HMAC à clé |
| `amorce/effacements.mjs` et le crochet `rejouer` de l'outil du lot 6 | oui, sur une seule fonction |
| Une panne brutale juste après l'acquittement ne perd rien | oui (le vrai Litestream) |
| Une socket muette donne 503 | oui (fausse socket muette ; et une recopie retenue avec le vrai Litestream) |
| Une restauration après une suppression ne ramène pas le compte | oui (le vrai Litestream, la vraie réserve, la vraie fonction) |
| Le retour compare Neon à ses empreintes et refuse avant d'écrire | oui (Postgres local) |
| Les parcours de sécurité de Thomas passent tels quels | oui, 9 sur 9 sur SQLite (sans recopie ; sous Litestream au lot 7) |
| La console sur SQLite et sur Postgres | oui, 897 et 923 essais |
| Les essais de la porte inchangés et verts | oui, 292 sur 292 |
| L'image construite avant de dire le lot fini | oui |

## 5. Ce qui attend les lots 7 et 8

- **Lot 7** : la mesure du coût réel d'une confirmation sur la plateforme ; les parcours de bout en bout sous Litestream (essai 6), avec une révocation, une double authentification posée et une suppression de compte, chacune confirmée ; l'interception du registre sur la vraie plateforme ; un déploiement « remplacer » pendant une écriture de sécurité.
- **Lot 8** : le déroulé 13 doit dire qu'un R2 indisponible fait refuser les gestes de sécurité (503) sans couper les connexions ; que la suppression d'un compte dépend du registre de l'objet ; qu'après une restauration, l'amorce rejoue le registre (et, si Julien le décide, ferme toutes les sessions, section 7, point 4). Le premier déploiement de ce lot en « remplacer » : l'image change (l'amorce, la fonction d'effacement).

## 6. Le mode de défaillance que j'aurais manqué

1. **Un essai cassait l'image.** `next build` vérifie les types de tout le dossier de la console, essais compris, mais l'image ne reçoit que `console/`. Un essai de la migration importait le registre depuis `porte/` : la construction échouait. Trouvé en construisant l'image ; le flux et wrangler l'auraient trouvé au premier déploiement. L'essai fabrique maintenant le registre avec l'empreinte de `compte.mjs`, déjà comparée à celle de la porte.
2. **Un essai du lot 2 changeait de sens sans bruit.** L'amorce cherche la fonction d'effacement dans son propre dossier. Elle y est maintenant : l'essai « refus sans la fonction » aurait rejoué le registre au lieu de refuser. Il nomme désormais un dossier vide. La suite : toute image de la console rejoue le registre ; un registre non vide n'est plus un refus.
3. **Le crochet de la console ne voit pas tout.** Il rend la main tôt (les codes, tout ce qui n'est pas une révocation), et `/two-factor/enable` n'allume rien : sans l'extension et sans l'activation par le premier code, la double authentification posée n'aurait jamais été confirmée.
4. **Postgres refusait le retour.** Les empreintes relevées dans la transaction laissent un curseur ouvert : « cannot ALTER TABLE admin_journal because it is being used by active queries ». Corrigé par `CLOSE ALL` après le relevé.
5. **Le défaut connu du plan (section 6) demeure** : la confirmation vient après l'écriture. Une panne entre les deux rend une erreur à la personne alors que le geste peut être perdu ; elle recommence. Jamais l'inverse. Pour une suppression, le registre est écrit avant : elle n'est jamais perdue.
6. **Une incertitude reste au retour** : si le COMMIT atteint Neon mais que sa réponse se perd, l'outil ne le sait pas. Le retour suivant l'accepte, parce que Neon est alors exactement la base locale (essayé).

## 7. Ce que Julien doit décider

1. **Les gestes ajoutés à la liste du plan.** Le plan nommait les révocations, la double authentification posée, une clé posée, l'adresse e-mail, les rôles, les invitations et la suppression d'un compte. J'ai ajouté les gestes de même gravité (section 2.3 du plan) : le mot de passe remis après un oubli, les codes de secours renouvelés, l'activation de la double authentification, et dans la console la fermeture d'une session, la création d'un mot de passe, un compte lié retiré, et dans l'administration la suspension, la déconnexion, la double authentification retirée, la modification d'un membre ou d'un rôle. Proposition : les garder.
2. **La notification d'Apple** (`api/clone/apple`, un compte Apple délié par Apple) n'est pas confirmée : personne n'attend la réponse, et la connexion par Apple est déjà refusée par Apple. Proposition : la laisser ainsi.
3. **Des lignes qu'un compte supprimé laisse.** `effacerCompte` ne touche pas `agent`, `clone_adresse`, `clone_activite_attente` ni `clone_appareil`, qui portent pourtant l'identifiant du compte. C'était déjà le cas avant ce lot ; le rejeu fait pareil, puisqu'il appelle la même fonction. Proposition : les ajouter à la liste de `compte.mjs` (un seul endroit maintenant), après avoir demandé à Thomas si l'une d'elles est gardée exprès.
4. **Fermer toutes les sessions après une restauration** (la décision laissée ouverte au lot 5). Non codé. La confirmation protège d'une panne, pas d'une restauration volontaire à un instant d'avant une révocation : une session révoquée après cet instant revit. Le registre ne couvre que les comptes supprimés. Proposition : le service « restauration » vide la table `session` avant d'écrire la lignée neuve. Coût : tout le monde se reconnecte, l'équipe comprise. Les facteurs (double authentification, clés) ne changent pas.
5. **Le coût sur la plateforme** : rien à décider avant la mesure du lot 7. Si elle est trop lente, le recours de l'ADR-004 (D1).

Rien n'est fusionné ni déployé : seulement sur « Fusionne et déploie » de Julien.
