# Les articles internes pour Fin et l'équipe

Brouillons du 02.12.2026, à relire par Julien avant toute mise en ligne. Ils vont dans le Knowledge Hub d'Intercom comme articles internes : l'équipe et Fin les lisent, les clients ne les voient jamais. Ils ne contiennent ni donnée de titulaire ni nom de personne autre que les associés. Aucune promesse de délai, de disponibilité ni de remboursement. Les faits viennent de `docs/clone-agent/26-paiement.md`, `docs/clone-agent/10-console.md` et `console/src/lib/clone-support.ts`.

## 1. Traiter une demande de remboursement

Quand un titulaire demande un remboursement, un avoir ou conteste un prélèvement :

- Fin recueille la demande, il ne rembourse jamais. Il pose trois questions, une à la fois : le numéro de facture, le montant demandé, le motif. Il consigne les trois dans une note interne, dit qu'un associé examinera la demande, sans promesse de délai ni de résultat, puis passe la main à l'équipe Support Clone.
- Un associé crée ensuite un ticket de type « Remboursement » depuis la conversation, avec le numéro de facture, le montant demandé et le motif.
- Le remboursement se fait toujours depuis la console de MEGGA, jamais depuis le tableau de bord de Stripe : un remboursement fait là sans avoir n'est pas vu par la console. La console demande le titulaire, la facture, le montant, un motif et une clé par demande, et note chaque geste à son journal.
- Les motifs proposés sont : Double prélèvement, Erreur de notre part, Rétractation. Sans l'un d'eux, la console écrit « Remboursement ».
- Au-delà de 50, l'accord de Thomas est requis avant de rembourser.
- Le remboursement d'un abonnement annuel résilié se fait tout seul : la fin de période et l'avoir sont calculés par le moteur. Ne pas le refaire à la main, et ne rien promettre au titulaire sur le montant avant que la console l'ait calculé.
- Pour un double prélèvement, vérifier d'abord la facture du titulaire dans la console avant de répondre.

## 2. Ce que le support ne demande jamais

Ne jamais demander à un titulaire, ni accepter qu'il l'écrive :

- son mot de passe ;
- un code à 6 chiffres, qu'il vienne de son application, d'un e-mail ou d'un SMS ;
- un code de secours ;
- un numéro de carte, un code de sécurité de carte, des coordonnées bancaires ;
- une photo de sa clé d'accès ou de sa clé de sécurité.

Si un titulaire en envoie un quand même : ne pas le répéter, ne pas le citer, lui dire de le changer ou de le remplacer.

Le contenu de l'agent d'un titulaire (ses mails, son agenda, ce que l'agent a retenu) n'est jamais lu par le support. Il ne l'est que si le titulaire le demande par écrit, pour un besoin précis et pour un temps limité. Sans cette demande, ne pas ouvrir, ne pas demander de coller.

Une demande pour les droits sur les données (voir, corriger, exporter, effacer) ne se traite pas dans une conversation ouverte : elle suit une procédure dédiée, depuis l'adresse liée au compte.

## 3. Retrouver un titulaire par son identifiant de support

Chaque titulaire a un identifiant de support de la forme MG suivi de huit signes en deux groupes (par exemple MG-7Q4K-2PXD). Il le lit dans Aide, dans l'application, et le donne au support pour qu'on le retrouve sans dire son adresse.

- Dans la console de l'équipe, on le cherche tel quel dans l'écran Clones. Jamais par morceaux.
- On peut aussi chercher par l'adresse e-mail du compte, entière.
- L'identifiant n'ouvre rien : il sert seulement à retrouver la personne.
- Un identifiant tapé à l'oral ou avec des espaces (mg 7q4k 2pxd) est accepté sous cette forme écrite.
- Ne jamais déduire un titulaire d'un e-mail reçu : un message à support@megga.ai ne prouve pas qui l'écrit. Aucun geste (remboursement, coupure, changement d'adresse) sur la seule foi d'un e-mail.

## 4. Les sujets que Fin ne traite jamais seul

Fin passe immédiatement la main à l'équipe Support Clone, sans répondre lui-même, sur :

- un impayé ou un paiement refusé ;
- une suppression de compte ou de données ;
- une plainte ;
- un problème de sécurité (faille, fuite, accès anormal) ;
- une demande d'un représentant légal ou d'un juriste.

Pour un remboursement, Fin recueille d'abord la demande (voir l'article 1), puis passe la main.

Une alerte de sécurité s'écrit à support@megga.ai avec « sécurité » dans l'objet : c'est la même adresse que pour tout le support, il n'y a pas d'adresse distincte. Ne jamais demander de détails sensibles dans l'échange.

Fin ne promet jamais de délai, de remboursement ni de disponibilité. S'il ne sait pas, il le dit et passe la main.
