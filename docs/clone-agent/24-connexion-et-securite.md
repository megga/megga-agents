# 24. La connexion et la sécurité du compte du clone

Écrit le 26.11.2026 à la demande de Julien, pour que l'écran Compte et sécurité de la maquette (les Réglages du logiciel du clone) fonctionne vraiment. Il part de la console de la branche `megga/console-vitesse` et de la [PR 210](https://github.com/megga/megga-agents/pull/210) de Thomas (clés d'accès, preuve d'identité, plancher). Rien n'est construit. Julien a tranché ses décisions le même jour ; les questions encore ouvertes sont dans la dernière section.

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
| Le code e-mail ne sert de preuve qu'aux comptes sans clé ni application | dès qu'un compte a une clé ou l'application, c'est elle qui prouve. La PR 210 demande à la place une connexion de moins de 10 minutes : elle est à adapter |
| La ville de chaque appareil connecté s'affiche | elle aide à repérer une intrusion ; seule la ville est gardée, jamais l'adresse IP, et elle s'efface avec la session |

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
5. L'adresse change ensemble à trois endroits : le compte (Better Auth), l'annuaire du clone (`empreinte_courriel`, qui doit rester unique) et l'instance, qui s'en sert pour reconnaître son titulaire dans les mails. Si l'annuaire refuse, rien ne change. La porte n'a pas encore de route pour cela.
6. Un courriel prévient l'ancienne adresse.

## À construire, dans l'ordre

### Étape 1. La page, sur ce qui existe

- **Clés d'accès** : la liste et le renommage (`updatePasskey`), en plus de la PR 210.
- **Codes de secours** : les voir et les renouveler.
- **Mot de passe** : le changer, avec « Déconnecter les autres appareils » (`revokeOtherSessions`). Le mot de passe actuel dépend de la question 1 plus bas.
- **Appareils connectés** : déconnecter un appareil ou tous les autres (`listSessions`, `revokeSession`, `revokeOtherSessions`) ; `/revoke-session` rejoint `CHEMINS_REVOCATION`. La ville vient de Cloudflare, par le Worker qui porte la console. Better Auth note par défaut l'adresse IP de chaque session : à ne plus garder, sans casser la limite de débit qui s'en sert.
- **Nom** : dans le compte et dans le prénom que connaît le clone, par une route de la porte à ajouter.

### Étape 2. Changer d'e-mail

Le parcours de la section précédente.

### Étape 3. L'activité et les alertes

- **Activité récente** : les connexions que l'instance note déjà (`GET /connexions`) et les modifications du compte.
- **Nouvel appareil** : un courriel d'alerte, prévu pour C1 dans [07-securite-conformite.md](07-securite-conformite.md).
- **« Ce n'était pas moi »** : l'appareil est déconnecté, puis le changement de mot de passe s'ouvre.

### Étape 4. Mot de passe oublié

Un code par courriel, puis le nouveau mot de passe. Toutes les sessions se ferment (`/reset-password` rejoint `CHEMINS_REVOCATION`), et la connexion suivante demande toujours la clé ou le code.

Chaque étape a ses essais de bout en bout, comme `e2e/clone-securite.spec.ts` dans la PR 210.

## À trancher

Pour Julien :

1. **Changer de mot de passe** : avec le mot de passe actuel en plus de la preuve, ou la preuve seule, comme Google. Julien a donné les deux réponses le 26.11.2026. Sans le mot de passe actuel, il faut une route serveur : `changePassword` de Better Auth l'exige.
2. **La durée de la preuve** : valable 10 minutes pour plusieurs modifications, comme la PR 210 et le mode « sudo » de GitHub, ou redemandée à chaque modification, comme dans la maquette aujourd'hui.

Pour Thomas :

3. **L'activité de sécurité** : gardée dans l'instance, à côté des connexions, plutôt que dans la base de la console. Elle reste ainsi dans la zone du titulaire et dans son export.
4. **Le changement d'e-mail** : une route de la console sur `clone-code.ts`, plutôt que l'extension e-mail OTP de Better Auth (`verifyCurrentEmail`), qui ouvre plus de routes.
5. **Le code de secours au plancher** : vaut-il preuve ? La PR 210 laisse la question ouverte.

## Sources

- Better Auth : [e-mail OTP](https://better-auth.com/docs/plugins/email-otp), [comptes](https://better-auth.com/docs/concepts/users-accounts), [sessions](https://better-auth.com/docs/concepts/session-management), [double authentification](https://better-auth.com/docs/plugins/2fa), [clés d'accès](https://better-auth.com/docs/plugins/passkey), [sécurité](https://better-auth.com/docs/reference/security).
- [OWASP, changer l'adresse e-mail d'un compte](https://owasp.org/www-community/pages/controls/Changing_Registered_Email_Address_For_An_Account.html) et la [fiche sur l'authentification](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html).
- [The Copenhagen Book, vérification de l'e-mail](https://copenhagen.pilcrowonpaper.com/email-verification).
- [GitHub, le mode « sudo »](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/sudo-mode).
