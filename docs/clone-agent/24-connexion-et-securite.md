# 24. La connexion et la sécurité du compte du clone

Écrit le 26.11.2026 à la demande de Julien, pour que l'écran Compte et sécurité de la maquette (les Réglages du logiciel du clone) fonctionne vraiment. Il part de la console de la branche `megga/console-vitesse` et de la [PR 210](https://github.com/megga/megga-agents/pull/210) de Thomas (clés d'accès, preuve d'identité, plancher). Julien a pris ses décisions le même jour, et Thomas a tranché les trois questions qui restaient. Les quatre étapes sont construites, chacune dans ses PR, sur la PR 210 ; rien n'est encore fusionné ni déployé (section « Où en sont les étapes »).

## Ce qui existe déjà

Dans la console (`megga/console-vitesse`) :

- l'inscription avec un code envoyé par courriel : 6 chiffres, valable 10 minutes, 5 essais, 5 demandes par heure, seule son empreinte gardée ([`clone-code.ts`](https://github.com/megga/megga-agents/blob/megga/console-vitesse/console/src/lib/clone-code.ts)) ;
- la connexion par mot de passe, puis par le code de l'application quand la double authentification est posée ; jamais par Google ou Microsoft pour un clone (`sessionDeClonePermise`, [`auth.ts`](https://github.com/megga/megga-agents/blob/megga/console-vitesse/console/src/lib/auth.ts)) ;
- la double authentification proposée juste après l'inscription, avec « Passer » ;
- les sessions de la porte révoquées après un changement de mot de passe, une double authentification retirée, une révocation des sessions ou une déconnexion (`CHEMINS_REVOCATION`) ;
- l'envoi des courriels, depuis code@notifications.megga.ai ([`courriel.ts`](https://github.com/megga/megga-agents/blob/megga/console-vitesse/console/src/lib/courriel.ts)) ;
- l'export du compte, et son effacement avec le mot de passe.

Dans la PR 210, ouverte le 26.11.2026 et pas encore fusionnée :

- les clés d'accès : se connecter, en ajouter, en retirer ;
- la preuve d'identité, « Confirmez votre identité » : une clé d'accès, le code de l'application ou un code de secours, valable 10 minutes (`PREUVE_MS`) ;
- cette preuve exigée pour changer une clé ou la double authentification, et pour valider un engagement au plancher ;
- cinq mauvais codes d'affilée qui ferment la session.

## Les décisions de Julien (26.11.2026)

| Décision | Pourquoi |
|---|---|
| « Se connecter avec Google, Apple, Microsoft » quitte la maquette | un clone ne se connecte jamais par Google ou Microsoft, et Apple n'est pas branché |
| Le téléphone et le code par SMS quittent la maquette pour C1 | aucun fournisseur de SMS n'est branché |
| L'e-mail de secours quitte la maquette pour C1 | la récupération passe par les codes de secours |
| L'interrupteur « Connexion sans mot de passe » disparaît | avec une clé d'accès, la connexion se fait déjà sans mot de passe ; couper le mot de passe d'un compte n'est prévu nulle part |
| Les alertes de sécurité restent toujours actives, sans interrupteur | une alerte qu'un voleur de session peut couper ne protège plus |
| Le code e-mail ne sert de preuve qu'aux comptes sans clé ni application | dès qu'un compte a une clé ou l'application, c'est elle qui prouve. La PR 210 demandait à la place une connexion de moins de 10 minutes ; c'est adapté à l'étape 1 |
| La ville de chaque appareil connecté s'affiche | elle aide à repérer une intrusion ; seule la ville est gardée, jamais l'adresse IP, et elle s'efface avec la session |
| Changer de mot de passe demande aussi le mot de passe actuel, en plus de la preuve | Better Auth l'exige (`changePassword`), comme Apple et GitHub |
| La preuve d'identité reste valable 10 minutes pour plusieurs modifications | comme la PR 210 et le mode « sudo » de GitHub : on enchaîne les modifications sans redonner sa clé ou son code |

## Les règles de chaque modification

- La preuve d'identité est demandée avant toute modification du compte, pas seulement pour les clés et la double authentification.
- Chaque modification passe par une confirmation, s'écrit dans l'activité et part en courriel d'alerte à l'adresse du compte.
- Un changement d'e-mail ferme aussi les autres sessions, comme le font déjà le mot de passe et la double authentification retirée.
- Tous les codes envoyés par courriel suivent les règles de celui de l'inscription.

## Changer d'e-mail

1. « Confirmez votre identité », si le compte a une clé ou la double authentification.
2. Un code part à l'adresse actuelle ; la personne le saisit. Pour un compte sans clé ni application, ce code est sa preuve.
3. Elle saisit la nouvelle adresse ; un code y part, elle le saisit.
4. « Remplacer camille@exemple.ch par camille.martin@exemple.ch ? »
5. L'adresse change ensemble à trois endroits : le compte (Better Auth), l'annuaire du clone (`empreinte_courriel`, qui doit rester unique) et l'instance, qui s'en sert pour reconnaître son titulaire dans les mails. Si l'annuaire refuse, rien ne change. La porte a sa route pour cela depuis l'étape 2 (`POST /interne/courriel`).
6. Un courriel prévient l'ancienne adresse.

## Où en sont les étapes (26.11.2026)

Chaque étape a sa PR côté porte (`clone/`) quand il en faut une, et sa PR côté console. Les PR s'empilent dans cet ordre, chacune sur la précédente, et toutes partent de la PR 210, adaptée elle aussi. Rien n'est fusionné ni déployé.

| Étape | Porte | Console |
|---|---|---|
| La PR 210 adaptée : deux marques de session, le code de secours hors du plancher | | [PR 210](https://github.com/megga/megga-agents/pull/210) |
| 2. Changer d'e-mail | [PR 212](https://github.com/megga/megga-agents/pull/212) | [PR 213](https://github.com/megga/megga-agents/pull/213) |
| 3. L'activité et les alertes | [PR 214](https://github.com/megga/megga-agents/pull/214) | [PR 215](https://github.com/megga/megga-agents/pull/215) |
| 4. Mot de passe oublié | rien à changer | [PR 216](https://github.com/megga/megga-agents/pull/216) |
| 1. La page | [PR 217](https://github.com/megga/megga-agents/pull/217) | [PR 218](https://github.com/megga/megga-agents/pull/218) |

L'étape 1 vient en dernier : elle s'appuie sur l'activité et les alertes de l'étape 3.

### La PR 210 adaptée

- La session garde deux marques : `forteLe` (la clé d'accès ou le code de l'application) ouvre le plancher ; `preuveLe` (la clé, le code de l'application ou un code de secours) ouvre les modifications du compte pendant 10 minutes.
- Un code de secours prouve l'identité, mais ne vaut jamais au plancher. La fenêtre « Confirmez votre identité » du plancher ne le propose pas, et dit à quoi il sert.

### Étape 1. La page

- **La preuve avant toute modification.** Pour un clone, Better Auth la demande aussi pour le mot de passe et le nom d'une clé, en plus des clés et de la double authentification. Un compte sans clé ni application la donne par un code reçu à son courriel : c'est ce qui remplace la « connexion de moins de 10 minutes » de la PR 210. La session de l'inscription naît prouvée, puisque le code du courriel vient d'y être vérifié. Les comptes des entreprises gardent leurs règles.
- **Le prénom** change à la porte (`POST /interne/prenom`, seule l'instance le garde), puis dans le compte. `/update-user` est refusé à un clone.
- **Le mot de passe** : l'actuel, le nouveau deux fois, et « Déconnecter les autres appareils », coché d'abord.
- **Les clés d'accès** se renomment. **Les codes de secours** se voient (ceux encore valables) ou se renouvellent, le mot de passe à l'appui.
- **Les appareils connectés**, dans Activité et appareils : déconnecter un appareil, ou tous les autres. `/revoke-session` rejoint `CHEMINS_REVOCATION`.
- **Chaque modification** se confirme, s'écrit dans l'activité et part en courriel d'alerte à l'adresse du compte.
- La carte de la première fois, juste après l'inscription, est maintenant à part (`/clone/securite/premiere`) ; `/clone/securite` montre toujours la page entière.

### Étape 2. Changer d'e-mail

Le parcours de la section « Changer d'e-mail », dans une route de la console sur `clone-code.ts`. La porte a sa route : `POST /interne/courriel` change l'annuaire, puis l'instance, et reprend l'ancienne empreinte si l'instance échoue. Chaque code est lié à son motif, au compte et à l'adresse. Le parcours tient dans la même session, en 15 minutes.

### Étape 3. L'activité et les alertes

- L'instance garde l'activité (`POST /interne/activite`, `GET /activite`, l'export), à côté des connexions. Si la porte ne répond pas, l'événement attend dans la console et repart avec son heure.
- La ville vient du Worker d'hébergement (`x-megga-ville`) ; la session la garde, et l'adresse IP n'est plus gardée.
- Le nouvel appareil se reconnaît à un témoin d'appareil, dont seule l'empreinte est gardée. Une connexion depuis un appareil inconnu envoie un courriel à l'adresse du compte.
- « Ce n'était pas moi » déconnecte l'appareil tout de suite, puis ouvre le changement de mot de passe.

### Étape 4. Mot de passe oublié

Un code par courriel, puis le nouveau mot de passe ; la réponse ne dit jamais si une adresse est inscrite. La console appelle `/reset-password` de Better Auth avec un jeton d'une minute : toutes les sessions se ferment (`revokeSessionsOnPasswordReset`), et la connexion suivante demande toujours la clé ou le code. Sans `sendResetPassword`, aucun lien de réinitialisation ne part.

### Les écarts avec ce plan

- `/reset-password` ne rejoint pas `CHEMINS_REVOCATION` : cette route n'a pas de session à lire. La porte révoque ses sessions dans `onPasswordReset`, qui connaît le compte.
- Déconnecter un appareil, ou tous les autres, ne demande pas de preuve : c'est le geste d'urgence de la personne, et il ne donne rien à un voleur qu'il n'ait déjà.
- La connexion, le changement d'e-mail et le mot de passe oublié ont chacun leur courriel d'alerte ; les autres modifications partagent le même.

### Ce qui reste ouvert

- L'adresse de contact des courriels d'alerte : la console la lit dans `CONTACT_SECURITE` ([PR 221](https://github.com/megga/megga-agents/pull/221)), mais l'adresse reste à choisir et à poser au déploiement.
- Le déploiement : la porte et le Worker d'hébergement avant la console, ou en même temps.
- Les essais de bout en bout des clones ne tournent qu'en local (`CLONE_DIR`), pas dans la CI.
- En local, la limite de 5 demandes de code par heure et par adresse se partage entre les parcours : les plus récents envoient leur propre adresse (`x-forwarded-for`).

## Les décisions de Thomas (26.11.2026)

| Question | Décision |
|---|---|
| L'activité de sécurité | Gardée dans l'instance, à côté des connexions, plutôt que dans la base de la console. Elle reste ainsi dans la zone du titulaire et dans son export. |
| Le changement d'e-mail | Une route de la console sur `clone-code.ts`, plutôt que l'extension e-mail OTP de Better Auth, qui ouvre plus de routes. |
| Le code de secours au plancher | Il ne vaut pas preuve au plancher. Il prouve l'identité pour les modifications du compte, par exemple poser une nouvelle clé après un téléphone perdu. |
| L'ancienne adresse perdue | Sans elle, le changement d'e-mail passe par MEGGA. |

## Sources

- Better Auth : [e-mail OTP](https://better-auth.com/docs/plugins/email-otp), [comptes](https://better-auth.com/docs/concepts/users-accounts), [sessions](https://better-auth.com/docs/concepts/session-management), [double authentification](https://better-auth.com/docs/plugins/2fa), [clés d'accès](https://better-auth.com/docs/plugins/passkey), [sécurité](https://better-auth.com/docs/reference/security).
- [OWASP, changer l'adresse e-mail d'un compte](https://owasp.org/www-community/pages/controls/Changing_Registered_Email_Address_For_An_Account.html) et la [fiche sur l'authentification](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html).
- [The Copenhagen Book, vérification de l'e-mail](https://copenhagen.pilcrowonpaper.com/email-verification).
- [GitHub, le mode « sudo »](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/sudo-mode).
