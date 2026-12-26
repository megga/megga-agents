# Sécurité et confidentialité d'Intercom (Security & Privacy)

Relevé le 01.12.2026 d'après la documentation officielle d'Intercom.

Périmètre : 48 pages. Hébergement régional, RGPD, rétention et suppression, authentification des équipes (2FA, SSO, SCIM), rôles et permissions, sécurité du Messenger (JWT, Identity Verification), masquage de données sensibles, pièces jointes, journaux d'activité, politique de sécurité de contenu (CSP), filigrane des textes de Fin (règlement européen sur l'IA).

Note de vocabulaire : dans plusieurs pages, la marque est écrite « Fin » là où l'on attendrait « Intercom » (par exemple « Security at Fin », « How we comply with GDPR »). Ce sont les mêmes engagements de l'éditeur ; on parle ici d'Intercom pour la société et de Fin pour l'agent IA.

---

## 1. Hébergement des données et régions

### Où sont les données

- Les services et données d'Intercom sont hébergés chez AWS : région us-east-1 (Virginie du Nord, États-Unis), eu-west-1 (Dublin, Irlande), ap-southeast-2 (Sydney, Australie). La page de sécurité générale précise que la grande majorité des services et données sont aux États-Unis par défaut.
- La région d'un espace de travail se lit dans l'adresse de l'application : `app.intercom.com` (États-Unis), `app.eu.intercom.com` (Union européenne), `app.au.intercom.com` (Australie).
- À la connexion, il faut choisir la bonne région sur la page de login. Se connecter dans la mauvaise région ne trouve pas l'espace de travail, même si l'abonnement est actif (piège fréquent de support).
- Intercom recourt à des sous-traitants (sub-processors), listés dans les Terms & Policies et le Data Processing Addendum (DPA). Les espaces UE et Australie ont chacun un addendum d'hébergement dédié (European Data Hosting Addendum, Australia Data Hosting Addendum).

### Le programme Regional Data Hosting

- Réservé aux nouveaux espaces de travail sur contrat, sur les offres Advanced et Expert. Non disponible via le programme Early Stage. Un client existant doit créer un nouvel espace dans la région voulue en passant par son responsable de compte ou l'équipe commerciale.
- Aucune migration directe d'une région à l'autre : on crée un nouvel espace et on y transfère les données et réglages à la main. L'espace régional est indépendant de l'espace américain (pas de bascule entre les deux).
- Ce qui reste dans la région : données des visiteurs et contacts collectées par le Messenger, conversations passées par le Messenger, attributs et événements de données.
- Ce qui peut sortir de la région, pour l'UE : nom, e-mail et carte bancaire (la facturation se fait aux États-Unis), données d'administrateur de l'espace (nécessaires au support), métadonnées d'usage (fonctions utilisées, types de messages), données techniques envoyées aux outils de supervision. Pour l'Australie : nom, e-mail et carte (facturation aux États-Unis), données d'administrateur, et les e-mails entrants et sortants passent par les États-Unis à cause de contraintes d'infrastructure. En Australie, les données d'entreprises (companies) ne s'importent pas par CSV, seulement via les profils ou l'API.
- Toute donnée qui part vers un système externe (réseaux sociaux, CRM, etc.) peut quitter la région une fois sortie d'Intercom.
- Support : l'essentiel est traité par l'équipe de la région. Si, exceptionnellement, le support doit accéder à des données depuis l'extérieur, le client est prévenu à l'avance et peut s'y opposer selon le Regional Data Processing Addendum.
- Espaces de test ([TEST]) pris en charge. Les Developer Workspaces (applications publiques de l'App Store) ne sont pas pris en charge en hébergement UE.

### Migrer vers une région (étapes)

1. Contacter les ventes pour une offre éligible.
2. Les ventes créent le nouvel espace dans la région.
3. Recréer à la main : rôles des équipiers, workflows, boîtes de réception (inboxes), macros, séries, bots, règles d'assignation, messages sortants.
4. Transférer les données : export/import CSV ou API REST pour contacts, leads, entreprises, attributs personnalisés et événements (l'API Events permet de lire et créer les événements).
5. Ajouter le paiement dans le nouvel espace, puis résilier l'ancien. Avant cela, exporter les conversations historiques : elles ne se migrent pas et sont perdues à la fermeture de l'ancien espace. Les conversations en cours non plus ne se migrent pas.
- Les conversations s'exportent par l'API Conversations ou en CSV depuis les Reports, mais il n'existe aucun moyen de les importer.

### Installation en région

- Il faut ajouter un paramètre de région au snippet JavaScript ou au SDK. Exemples donnés : iOS `IntercomEURegion: true` dans Info.plist, React Native avec Expo `intercomRegion: "EU"`, point d'entrée `api-iam.eu.intercom.io` (UE) et `api-iam.au.intercom.io` (Australie), alors que les États-Unis utilisent `api-iam.intercom.io`.
- Les installations sans code (Google Tag Manager, Segment) doivent transmettre le bon paramètre de région. Il faut tester toute application qui installe le Messenger.
- Applications non prises en charge en UE et Australie : Ask a question, Campaign Monitor, Clearbit Reveal, Hipchat, Mailchimp (import, subscribe, sync), Marketo (et unsubscribe), Microsoft Teams, Mixpanel, Outlook calendar, Pipedrive, Sample Data, Subscription type opt-in form, Trello, WordPress, Zoom webinars. Disponibles en UE mais pas en Australie : Intercom MCP server, Slack, Shopify. Les applications tierces de l'App Store ne sont pas garanties en région.

### Rôles juridiques

- Intercom est sous-traitant (data processor) pour les données clients que vous lui envoyez ; vous restez responsable de traitement (data controller). Intercom est responsable de traitement des données de compte (facturation, relation avec Intercom). Les clients gardent tous les droits sur leurs données.
- Pour le droit californien (CCPA), Intercom se déclare prestataire de service (Service Provider) et ne vend pas de données.

Sources : https://www.intercom.com/help/en/articles/6124430-regional-data-hosting, https://www.intercom.com/help/en/articles/5778275-additional-details-on-intercom-regional-data-hosting, https://www.intercom.com/help/en/articles/8106177-how-data-is-hosted-and-processed-in-intercom, https://www.intercom.com/help/en/articles/8379579-intercom-and-ccpa

---

## 2. RGPD, conformité et documents de sécurité

### Engagements RGPD

- Portabilité : on exporte toutes les données d'un individu, et on peut supprimer définitivement toutes les données liées à un individu.
- Expiration automatique : les visiteurs non revus depuis 9 mois sont supprimés avec tout leur historique d'événements. Un visiteur qui revient après 9 mois est traité comme un nouveau visiteur. Cela ne concerne que les visiteurs, pas les utilisateurs identifiés (users).
- Demandes des autorités : Intercom ne répond qu'aux demandes légalement contraignantes (décision judiciaire, citation, mandat) et prévient le client quand la loi le permet.
- DPA : intégré aux conditions d'utilisation (avec les nouvelles clauses contractuelles types de la Commission européenne du 4 juin 2021), pas de signature séparée nécessaire, mais signable sur demande. Intercom n'accepte aucune modification du DPA (pas de DPA sur mesure), en invoquant l'obligation de répercuter les mêmes clauses à ses sous-traitants.
- Transferts internationaux : participation à l'EU-U.S. Data Privacy Framework, à son extension britannique et au Swiss-U.S. Data Privacy Framework.
- Un délégué à la protection des données (DPO) joignable par le Messenger ou par e-mail.
- Les sous-traitants d'Intercom signent eux aussi des accords de traitement de données.
- Chiffrement : en transit TLS/SSL uniquement (note A+ chez SSL Labs, HSTS, Perfect Forward Secrecy, page RGPD : chiffrement 256 bits), au repos AES-256.

### Certifications et documents

- Cadres cités : SOC 2 Type II, ISO 27001:2022, ISO 27018, ISO 27701, ISO/IEC 42001:2023, GDPR, HIPAA, CCPA, HDS.
- Tout est en libre service dans le Trust Center, après avoir cliqué sur « Request access » (en haut à droite) : rapport SOC 2 Type II, certificats ISO 27001 et 27018, attestation HIPAA, résumé de test d'intrusion, évaluation fournisseur, questionnaire Cloud Security Alliance, attestation d'assurance cyber, liste des sous-traitants, FAQ et livres blancs sur la sécurité des fonctions d'IA de Fin (agent, Copilot).
- Pratiques citées : tests d'intrusion externes deux fois par an, audits tiers du code et de l'infrastructure, programme de primes aux bugs public (Bugcrowd, pas de signalement par e-mail), analyse continue des propriétés web, revue de code par les pairs et tests automatiques, infrastructure gérée en code avec traçabilité, authentification à deux facteurs pour les comptes internes, aucun accès dérobé du réseau d'entreprise vers la production, plan de réponse aux incidents documenté, déploiements plusieurs dizaines de fois par jour.
- Paiements : Intercom ne stocke pas de données de paiement, tous les paiements passent par Stripe (donc la conformité PCI est celle de Stripe).
- Un contact de sécurité du client est à renseigner dans les paramètres de sécurité (champ « Security contact »), de préférence une adresse de groupe. Sans lui, un avertissement s'affiche. C'est l'adresse prévenue en cas d'incident touchant l'espace.
- Avis de confidentialité : l'éditeur publie un Product Privacy Notice (cookies, traitement en tant que prestataire, plateformes tierces, fonctions d'aide à la conformité). Le client doit informer ses propres utilisateurs finaux et, selon la juridiction, recueillir leur consentement : cette obligation reste la sienne.

Sources : https://www.intercom.com/help/en/articles/1385437-how-we-comply-with-gdpr, https://www.intercom.com/help/en/articles/7053674-accessing-security-and-compliance-documents, https://www.intercom.com/help/en/articles/264-security-at-fin, https://www.intercom.com/help/en/articles/194-furnishing-your-privacy-notices-consents-and-other-privacy-measures, https://www.intercom.com/help/en/articles/3966803-provide-a-security-contact-for-your-workspace, https://www.intercom.com/help/en/articles/1689224-how-to-contact-us-with-data-queries

---

## 3. Données collectées, rétention, export et suppression

### Données suivies automatiquement

Nom, e-mail, téléphone, sessions web, dernière et première visite, pages vues récentes, date d'inscription, ville et pays (déduits de l'adresse IP), dernier contact, dernière réponse reçue, dernier e-mail ouvert, dernier clic dans un e-mail, désabonnement, tags, système d'exploitation, langue et version du navigateur, langue forcée, messages et conversations. Intercom ne fournit pas les adresses IP des utilisateurs et visiteurs. Données optionnelles : celles venues d'intégrations. Données personnalisées : attributs personnalisés (CDA), données de qualification de leads.

### Exporter

- Interface : CSV des utilisateurs et leads, des messages et campagnes.
- API : JSON des équipiers, visiteurs, leads, utilisateurs, conversations (toutes, par équipier ou par utilisateur), et 90 derniers jours d'événements.
- Fonction Data export : conversations en JSON vers Amazon S3.
- Une pièce jointe ne s'exporte qu'une par une.
- Pour exporter des données d'un espace inactif, il faut un abonnement actif.

### Supprimer

| Quoi | Comment | Délai et conséquences |
|---|---|---|
| Un espace de travail entier | Settings > Workspace > General > section Delete workspace, saisir son nom complet (sensible à la casse) | Supprimé sous 14 jours, irréversible, supprime toutes les données et résilie les abonnements non contractuels. Impossible tant qu'un contrat annuel est actif (passer par le Messenger ou l'adresse de l'équipe). Il faut la permission de gérer la facturation. |
| Espace inactif sans abonnement | Automatique | Suppression après 180 jours d'inactivité sans abonnement ; avertissement par e-mail au créateur et au contact de sécurité 90 jours avant. Se connecter ne l'arrête pas, seul un abonnement payant le fait. Irréversible une fois lancée. Les pages Billing et Subscription affichent « No access » ou une erreur quand l'espace est inactif, même pour un admin complet. |
| Visiteurs | Automatique | Expiration à 9 mois sans visite (voir RGPD). |
| Un équipier | Settings > Workspace > Teammates > Edit > Remove teammate | Retrait (voir section 11). La suppression définitive de son enregistrement passe par Intercom. |
| Données personnelles d'une personne qui n'est pas cliente d'Intercom | Demande via le Messenger ou l'adresse de support | Traitée par le support. |
| Une pièce jointe ou un message | Bouton Delete | L'accès est révoqué immédiatement ; le fichier stocké n'est pas forcément purgé (voir section 9). |

- La FAQ sur les équipiers mentionne un délai de grâce de 7 jours pour libérer l'adresse e-mail d'un contact supprimé (il ne s'applique pas aux équipiers) ; la procédure API correspondante n'est pas décrite dans ce lot.
- Un schéma de suppression automatique des conversations existe : les journaux d'activité contiennent les événements « Conversation deletion schedule created / updated / state change / deleted », ce qui prouve qu'un calendrier d'auto-suppression des conversations peut être demandé pour un espace. Les pages de ce lot ne détaillent ni sa durée minimale ni son offre.
- Sans calendrier de suppression, le contenu des conversations est conservé tant que l'espace existe.

Sources : https://www.intercom.com/help/en/articles/1722980-how-intercom-tracks-and-stores-data, https://www.intercom.com/help/en/articles/1636975-how-to-export-your-intercom-data-for-gdpr, https://www.intercom.com/help/en/articles/3687072-how-to-delete-your-workspace-data, https://www.intercom.com/help/en/articles/5045792-intercom-s-inactive-workspace-deletion-process, https://www.intercom.com/help/en/articles/3687088-deleting-your-personal-data-from-intercom, https://www.intercom.com/help/en/articles/12323918-event-types-in-teammate-activity-logs

---

## 4. Authentification des équipiers : mot de passe, 2FA, Google, SAML

### Méthodes (Settings > Workspace > Security > Authentication methods)

| Méthode | Offres | Imposable | Sécurité |
|---|---|---|---|
| Email & Password | Toutes | Sans objet | Faible |
| Email & Password avec 2FA | Toutes | Oui | Améliorée |
| Require Google sign in | Toutes | Oui | Forte |
| Require SAML | Voir ci-dessous | Oui | Forte |

- Recommandation forte : désactiver le login par e-mail et mot de passe (bascule Email & Password) dès qu'on impose Google ou SAML, sinon les équipiers peuvent contourner le SSO.
- Il faut la permission « Can manage general and security settings ».
- Contradiction entre pages : l'article sur 2FA/Google/SAML dit SAML « Enterprise only », l'article d'intégration SAML dit « seulement sur l'offre Expert ». Dans les deux cas, c'est réservé au haut de gamme ; confirmer l'offre auprès d'Intercom.

### 2FA

- Application d'authentification (Google Authenticator, Authy) par code à 6 chiffres, QR code à scanner. Disponible sur toutes les offres, imposable à tout l'espace : chaque équipier est invité à configurer à sa prochaine connexion et ne peut pas continuer sans.
- Réglage personnel : Settings > Personal > Account security, bascule Enable 2FA, puis téléchargement des codes de récupération (à usage unique, à conserver). Si le compte a été créé via Google sans mot de passe, il faut d'abord définir un mot de passe via « Forgot your password? » pour voir l'option 2FA.
- Changer de téléphone : désactiver puis réactiver le 2FA et rescanner. Si le 2FA est imposé par l'espace, on ne peut pas le désactiver soi-même.
- Codes qui échouent : régler l'heure du téléphone en automatique, redémarrer, ou reconfigurer.
- Récupération après perte du téléphone : un autre équipier ayant la permission « Can manage teammates, seats and permissions » clique sur 2FA Recovery à côté du compte (Settings > Workspace > Teammates) ; un code est envoyé à l'e-mail enregistré de la personne bloquée, qui clique « Enter a recovery code » sur la page de 2FA. On ne peut pas demander un code pour soi-même. Le support d'Intercom n'envoie un code que si l'équipier est seul dans l'espace ou si personne n'a cette permission. Après connexion par code de récupération, le 2FA reste actif : pour le réinitialiser, il faut un deuxième code de récupération (le premier ne fonctionne pas pour la désactivation), puis réactiver et télécharger de nouveaux codes. Les deux personnes doivent être membres du même espace et le 2FA doit être activé.
- Les admins ne peuvent pas modifier le 2FA personnel d'un équipier, seulement l'imposer.

### Google Sign-In

- Toutes les offres. Chaque équipier doit avoir un compte Google dont l'e-mail correspond à son compte Intercom avant d'imposer. Restriction de domaine possible. Intercom lie le compte via l'identifiant Google, pas l'e-mail : changer l'e-mail du compte Google ne casse rien. En revanche, après un changement de domaine d'entreprise, le jeton SSO reste lié à l'ancienne adresse et l'invitation échoue (« No active invite with your email address... ») : il faut demander au support de délier le jeton.
- Retour au mot de passe : désactiver Require Google sign in, activer Email & Password ; les équipiers inscrits via Google n'ont pas de mot de passe et doivent passer par « Forgot your password? ».

### Protection contre les connexions suspectes

Vérification par e-mail en cas de connexion par mot de passe jugée suspecte, notifications de sécurité, protection de session. Si le code n'arrive pas : vérifier les spams et utiliser le code le plus récent non expiré.

### SAML SSO

- Étapes : activer SAML SSO (Authentication methods), noter l'URL SAML propre à l'espace, configurer le fournisseur d'identité (IdP) avec Single Sign-On URL `<URL SAML>/consume`, Recipient URL identique, Audience restriction / Entity ID, NameID = adresse e-mail, assertions signées, attributs `firstName` et `lastName`, chiffrement AES256_CBC avec le certificat fourni par Intercom ; revenir saisir l'URL de connexion de l'IdP et son certificat public X.509 ; ajouter et vérifier les domaines autorisés par un enregistrement DNS TXT (propagation parfois jusqu'à 48 h) ; tester en laissant Google et mot de passe actifs, se déconnecter et se reconnecter par « Sign in with SAML SSO », puis seulement alors retirer les autres méthodes.
- Pour décocher les autres méthodes il faut être soi-même connecté par SAML. Un équipier n'ayant jamais utilisé SAML est bloqué dès que les autres méthodes sont coupées. Les équipiers existants ne sont pas migrés automatiquement.
- Durée de session par défaut 3,5 jours si l'IdP n'en définit pas. Fonctionne aussi sur l'application mobile Conversations (iOS, Android). Sélecteur d'espace si l'e-mail est lié à plusieurs espaces SAML.
- L'e-mail de l'équipier devient en lecture seule dans son profil. Pour changer de domaine : réactiver le mot de passe, faire définir un mot de passe, désactiver SAML, laisser chacun changer son e-mail, mettre à jour l'IdP, réactiver SAML.
- Provisionnement à la volée (JIT) : crée le compte à la première connexion SAML (Provisioning > permissions par défaut), seulement s'il reste des sièges.
- IdP documentés : OneLogin (application « Intercom SAML 2.0 », vérifier la prise en charge en UE et AU), Okta (application « Intercom »). Pour les problèmes côté IdP (Entra, Okta, JumpCloud), Intercom renvoie vers le support de l'IdP.
- Échéance : le certificat de service SAML d'Intercom expire le 12 décembre 2026. Seuls sont concernés les espaces SAML dont l'IdP chiffre les assertions avec le certificat d'Intercom. Il faut charger le nouveau certificat dans l'IdP avant cette date, sinon les connexions SAML échouent. Une bannière apparaît dans Authentication methods si c'est nécessaire. SCIM n'est pas concerné.

Sources : https://www.intercom.com/help/en/articles/181-protect-your-account-with-2fa-google-sign-on-or-saml-sso, https://www.intercom.com/help/en/articles/3974587-integrate-with-an-identity-provider-and-log-in-with-saml-sso, https://www.intercom.com/help/en/articles/6926866-how-to-request-a-2fa-recovery-code, https://www.intercom.com/help/en/articles/13436367-update-your-identity-provider-with-intercom-s-new-saml-certificate-by-dec-2026

---

## 5. SCIM : provisionnement automatique des équipiers

- Protocole SCIM 2.0. Prérequis : SAML SSO d'abord, offre incluant SCIM, une application distincte dans l'IdP par espace Intercom. Pris en charge : Okta, OneLogin, Azure Active Directory ; pas Google Workspace (seulement JIT).
- Activer : Authentication methods > SAML SSO > Provisioning > Enable SCIM provisioning, enregistrer, copier Base URL et API Token vers l'IdP. Exclure son propre compte dans « Exclude from deprovisioning and role provisioning » pour ne pas se verrouiller.
- Réglages : sièges et permissions par défaut des nouveaux équipiers ; règle de déprovisionnement (qui reçoit conversations, messages, articles, contacts du partant : par défaut le premier équipier de l'espace).
- Création, mise à jour du nom, suppression. Attention : Intercom n'a que deux états d'équipier, actif ou supprimé. Désactiver quelqu'un dans l'IdP supprime définitivement son compte de l'espace (il garde ses autres espaces). Si un admin avec le même e-mail existe déjà, SCIM lui donne accès à l'espace. L'e-mail est insensible à la casse ; `displayName` prime sur `name`.
- Non pris en charge : ajout ou retrait d'un équipier d'une team, rôle par défaut au provisionnement (il passe par les groupes SCIM).
- Okta : politique de mot de passe d'au moins 10 caractères, option Application username format = Email, activer Create users, Update User Attributes, Deactivate Users, Sync Password (facultatif). L'onglet Assignments provisionne les personnes mais ne pousse pas les groupes ; ceux-ci passent par Push Groups.
- Groupes SCIM : limite de 100 groupes par espace et 2 500 utilisateurs par groupe. Les groupes poussés sont créés inactifs ; on les active en les associant à un rôle (Settings > Workspace > Teammates > SCIM Provisioning : rôle, type de siège, accès Copilot, Apply changes). Passer de siège Full à Lite réassigne les éléments de la personne. Les changements prennent quelques minutes et apparaissent dans les journaux d'activité. Bonnes pratiques : groupes dédiés à Intercom, l'IdP comme source de vérité, revue périodique.

Sources : https://www.intercom.com/help/en/articles/5798401-system-for-cross-domain-identity-management-scim-provisioning, https://www.intercom.com/help/en/articles/6719792-configure-scim-provisioning-with-okta, https://www.intercom.com/help/en/articles/12457965-assign-teammate-roles-automatically-with-scim-groups

---

## 6. Durcissement de l'espace : sessions, adresses IP, bilan de sécurité, ingénierie sociale

- Session personnalisée : par défaut une session web reste active tant qu'il y a de l'activité dans une fenêtre de 4 jours. Option « Force teammates to re-authenticate after a set period of time » (Settings > Workspace > Security). Si un équipier est dans plusieurs espaces, le délai le plus court s'applique ; en SAML, le délai de l'IdP prime ; « Keep me signed in » est neutralisé. Changer son mot de passe invalide immédiatement toutes les sessions.
- Liste d'adresses IP autorisées de l'interface (Workspace access restrictions) : IPv4 et notation CIDR ; inclure son adresse actuelle sous peine de se verrouiller ; ne couvre que l'application web et mobile, pas l'API REST.
- Liste d'adresses IP de l'API REST (Settings > Security > Workspace > REST API access restrictions, bascule « Enable REST API IP allowlist ») : IPv4 ou CIDR séparés par des virgules. Désactivé ou liste vide : toutes les adresses passent. Adresse non listée : réponse 403 « Your IP address is not on the allowlist for API access ». S'applique aux jetons OAuth et clés d'API. IPv6 non géré. Un journal d'activité est émis à chaque changement ; le sujet de webhook `api.request.completed` permet de suivre les appels réussis.
- Security Health Check (Settings > Workspace > Security > Health Check) : état global « Secure » ou « Issues found », sections Authentication & Access, Messenger Security, Data Protection, Mobile SDKs, liens directs pour corriger. Nécessite « Can manage general and security settings » pour modifier. À consulter après l'arrivée de nouveaux équipiers, un changement d'IdP, un nouveau domaine, une mise à jour mobile. « Needs review » signale par exemple mot de passe actif ou sécurité du Messenger désactivée.
- Ingénierie sociale : un lead (non connecté) fournit n'importe quelle adresse e-mail et Intercom ne vérifie pas qu'il en est propriétaire ; sans Messenger Security, un utilisateur apparaît avec l'étiquette « Unverified » dans l'Inbox. Mesures : JWT pour les utilisateurs connectés, Simple Automations pour demander e-mail, nom, identifiant de compte, workflows distinguant visiteur, utilisateur ayant oublié de se connecter, utilisateur bloqué (flux sécurisé, notes pour l'équipier, délai annoncé), Fin pour demander de se connecter ou escalader avec une étiquette, boîte de réception d'équipe séparée pour les leads non authentifiés, formation des équipiers à vérifier avant toute modification de compte, notes internes et tags. Un Data Connector peut servir à vérifier une adresse contre un système externe.
- Link security : avertissements de liens et politiques de domaines (mentionné comme fonction, détails ailleurs).

Sources : https://www.intercom.com/help/en/articles/8931217-setting-a-custom-session-length-for-teammates-on-your-workspace, https://www.intercom.com/help/en/articles/8931206-restricting-access-to-your-intercom-workspace-using-ip-restrictions, https://www.intercom.com/help/en/articles/13941009-restrict-rest-api-access-by-ip-allowlist, https://www.intercom.com/help/en/articles/12609760-workspace-security-health-check, https://www.intercom.com/help/en/articles/11930480-protecting-your-workspace-against-social-engineering

---

## 7. Sécuriser le Messenger : JWT, Identity Verification, domaines de confiance

### Pourquoi

Sans protection, quiconque connaît l'identifiant d'un utilisateur (e-mail ou `user_id`) peut se faire passer pour lui dans le Messenger : lire ses conversations passées, apparaître à l'équipe comme cet utilisateur, déclencher des actions de Fin ou de workflows sur son compte. Intercom marque comme « fortement recommandé » de sécuriser le Messenger dès qu'il est installé pour des utilisateurs connectés. Cela ne concerne pas les visiteurs et leads anonymes.

### Messenger Security avec JWT (méthode recommandée)

- Principe : le serveur du client signe un JSON Web Token (HS256 uniquement) avec le secret du Messenger, et le passe au boot : `Intercom('boot', { app_id, intercom_user_jwt })`. Le secret se génère dans Settings > Workspace > Security > Messenger ; l'installation se guide depuis Settings > Channels > Messenger > Security (journaux d'installation, décodeur de JWT, exemples de code). Les secrets se font tourner depuis Workspace > Security > Messenger. Un secret ne doit jamais apparaître dans du code front.
- Contenu : `user_id` est obligatoire (sans lui, erreur 400 « Missing user_id in payload »). Si l'on n'a que l'e-mail, on le met dans `user_id` et `email`. `exp` (Unix en secondes) est facultatif mais fortement conseillé, au moins 5 minutes. On peut y mettre d'autres attributs standard et personnalisés, et des données d'entreprise : elles doivent être imbriquées dans un objet `company` (avec `company_id`, `name`) ; des champs d'entreprise « à plat » ou passés hors JWT sont ignorés. Les attributs d'un JWT mettent toujours à jour le profil de la personne, jamais une seule conversation ou un seul ticket.
- Envoyer un JWT à chaque boot et à chaque mise à jour. Plusieurs utilisateurs avec la même adresse et sans `user_id` : conflit, requête rejetée.
- Session : après un JWT valide, un cookie de session de 7 jours par défaut (réglable plus court avec `session_duration` en millisecondes, ou un maximum sous Messenger > General > Keep your Messenger secure). Si la session expire sans nouveau JWT, la personne redevient visiteur sans historique. Si elle agit après l'expiration, un cookie de secours de 1 heure est émis. Au reboot avec un JWT valide, l'historique revient et l'activité anonyme du même appareil est fusionnée.
- Déconnexion : appeler `Intercom('shutdown')` quand l'utilisateur se déconnecte de l'application, surtout sur appareil partagé ; sinon le suivant voit l'historique jusqu'à expiration du cookie. Erreur « JWT identity mismatch » si on boote un autre utilisateur sans shutdown.
- Verrouiller les attributs : Settings > Data > People, bascule « Require verified updates » sur chaque attribut (standard ou personnalisé). Les mises à jour du Messenger non signées sont alors ignorées. Réglage valable pour tout l'espace : signer tous les attributs côté serveur avant de l'activer. Cela n'empêche pas de collecter des données directement auprès d'un lead via un bot. Les attributs qu'une action ou un workflow de Fin utilise de façon critique doivent être protégés.
- Enforcer : bascule dans Settings > Channels > Messenger > Security, confirmation « Enforce JWT authentication permanently? ». Irréversible, même pour le support. À tester sur chaque plateforme (web, iOS, Android se règlent séparément) et d'abord sur l'espace de test (secrets distincts de la production).
- Erreurs et pièges : 400 « user_hash and intercom_user_jwt cannot be provided simultaneously » (pas les deux ensemble, alterner reste permis pendant la migration) ; 400 « Invalid intercom_user_jwt payload » ; 400 « Intercom_user_jwt expired » sur iOS et Android uniquement ; sur le web un JWT expiré ne renvoie aucune erreur, le Messenger charge mais l'identité et les attributs sont ignorés et, sans session vivante, la personne est traitée en visiteur (Fin, workflows et messages ciblant les Users ne l'atteignent plus). Un JWT invalide (valeur factice, mauvais secret) empêche le Messenger de charger, même sans enforcement ; si l'on n'est pas prêt, retirer entièrement le champ plutôt que de laisser une valeur bidon. 403 sur un JWT valide : l'API Messenger web est désactivée (Settings > Channels > Messenger > Install > For users with logins > bascule « Enable the Messenger API to continue installation »). Pour des visiteurs sans `user_id`, ne pas tenter JWT : désactiver l'API pour le trafic utilisateur.
- Historique limité sans JWT : depuis avril 2026, un canal Messenger (web, iOS, Android) sans Messenger Security ne montre aux utilisateurs connectés que les 14 derniers jours de conversation. Une fenêtre fixe, non réglable. Les conversations plus anciennes sont masquées (404 si ouvertes par lien profond), pas supprimées, et restent entières dans l'Inbox. Les conversations purement sortantes restent visibles. Visiteurs et leads ne sont pas touchés. Fin répond normalement. Le plafond tombe automatiquement canal par canal dès que les JWT sont actifs.

### Identity Verification (obsolète)

- Ancien mécanisme : un hash HMAC-SHA256 (`user_hash`) calculé sur `user_id` (prioritaire) ou e-mail avec le secret de plateforme. Il ne protège pas les attributs, n'a pas d'expiration, et ne permet pas les mises à jour sécurisées. Le secret n'est plus affiché ; utiliser le secret client de l'application donne l'erreur « invalid user_hash ». Toujours accepté, mais « The Enforce Identity Verification option is no longer available » pour de nouvelles installations ou des changements ; impossible à désactiver une fois imposé. Si Identity Verification est déjà imposé, Intercom accepte un hash valide ou un JWT valide.
- Migration : arrêter de générer le hash, générer un JWT côté serveur, remplacer `user_hash` par `intercom_user_jwt`, déplacer les attributs dans le JWT et les verrouiller, puis imposer. Révocation d'une session : `exp` court ou rotation de clés.
- Dépannage de l'ancien système : hash manquant ou invalide, secret de la mauvaise plateforme (web, iOS, Android ont chacun le leur ; l'espace [TEST] a ses propres secrets), identifiant non envoyé avec le hash, nom de champ autre que `user_hash`, ancienne version d'application en cache.

### Domaines de confiance

- Messenger > General > Keep your Messenger secure : liste de domaines, séparés par des virgules, nom complet (`www.exemple.com`, pas `exemple.com`), un seul joker `*` en tête (`*.exemple.com`). Liste vide : le Messenger se charge partout. Pas de `localhost` mais `127.0.0.1` ou `0.0.0.0` fonctionnent. Un domaine de confiance ne règle pas un hash ou JWT manquant ; garder Messenger Security activé même avec une liste vide.

Sources : https://www.intercom.com/help/en/articles/10589769-authenticating-users-in-the-messenger-with-json-web-tokens-jwts, https://www.intercom.com/help/en/articles/10807823-migrating-from-identity-verification-to-messenger-security-with-jwts, https://www.intercom.com/help/en/articles/11087109-securing-the-data-you-send-via-the-messenger, https://www.intercom.com/help/en/articles/14811922-user-conversation-history-visibility, https://www.intercom.com/help/en/articles/7946878-what-is-identity-verification-deprecated, https://www.intercom.com/help/en/articles/7946881-troubleshooting-identity-verification-deprecated, https://www.intercom.com/help/en/articles/183-set-up-identity-verification-for-web-and-mobile-deprecated, https://www.intercom.com/help/en/articles/4418-list-trusted-domains-you-use-with-your-messenger

---

## 8. Masquage de données sensibles (redaction)

- Numéros de carte (PAN) : détection des nombres à 15 ou 16 chiffres qui passent le contrôle de Luhn, masqués en gardant les 4 derniers chiffres (`****9561`). Active par Settings > Security > Data Security Settings (case « Enable primary account number (PAN) redaction within conversations »), ou, dans la nouvelle interface, Settings > Workspace > Security > Data > Content redaction.
- Règles intégrées (activables une à une, non modifiables) : Credit Card (PAN) et Social Security Number (numéros à 9 chiffres avec ou sans tirets, entièrement masqués). Jusqu'à 10 règles personnalisées par expression régulière (nom de 100 caractères maximum, motif obligatoire, remplacement intégral par des astérisques, pas de conservation partielle). Les motifs sont validés (répétitions non bornées du type `(a+)+` refusées) et chaque règle a un délai d'exécution : une règle trop lente est ignorée pour ce message. Tester d'abord ses motifs (par exemple sur un outil d'expressions régulières). Plusieurs règles s'appliquent ensemble ; en cas de chevauchement, la correspondance la plus longue gagne.
- Quand : à la réception du message, avant que les équipiers le voient et avant que Fin ou toute fonction IA démarre dessus. Irréversible : l'original est écrasé en base, ni le client ni l'équipe ne peuvent le revoir. Faux positifs possibles (longs identifiants numériques).
- Canaux : Messenger web, SDK iOS, SDK Android, e-mail entrant, transcriptions d'appels (cartes seulement). Appels en direct, y compris Fin Voice : l'audio n'est pas masqué en temps réel, le fournisseur d'IA traite l'audio avant tout masquage ; seule la règle PAN s'applique aux transcriptions, et seulement aux chiffres transcrits en chiffres ; les résumés d'appel appliquent toutes les règles activées.
- Les réponses de Fin et des bots ne sont pas masquées (sauf les résumés).
- Création, modification et suppression des règles sont dans les journaux d'activité.

Sources : https://www.intercom.com/help/en/articles/8524626-redacting-primary-account-numbers-pan-in-conversations, https://www.intercom.com/help/en/articles/13925174-redacting-sensitive-data-in-conversations-with-custom-rules

---

## 9. Pièces jointes et e-mails de notification

### Pièces jointes

- Par défaut les clients peuvent envoyer des pièces jointes par Messenger, e-mail, API et Facebook. Scan antivirus à l'envoi (fichier mis en quarantaine si infecté).
- Limites : 100 Mo par pièce via le Messenger, pas de limite de nombre ; 20 Mo pour un e-mail entrant tout compris (au-delà : rejeté) ; 20 Mo au total pour toutes les pièces d'un e-mail sortant en mode « Attached » (limite globale, pas par fichier).
- Types acceptés par défaut : .gif, .jpeg, .jpg, .mov, .mp4, .pdf, .png, .txt, .heic, .oga, .ogg, .dng, .mp3. Les .xlsx, .docx, .pptx, .csv sont refusés tant qu'on ne les ajoute pas (Workspace > Security > Attachments > « Allow leads and users to send other file types », extensions avec le point séparées par des virgules ; pas d'option « tout autoriser », effet seulement pour les envois futurs). Exécutables et archives protégées par mot de passe sont bloqués pour tous.
- Restreindre qui peut envoyer : même écran, bascule « Allow leads and users to send attachments », ou règles d'audience par attribut ; les non éligibles ne voient plus le bouton, le glisser-déposer ni le collage. Un e-mail entrant avec pièce jointe désactivée n'est pas traité, avec une note dans la conversation.
- Liens signés : 30 minutes pour les pièces du Messenger et du chat (rechargement de la page ou retour dans la conversation pour en obtenir un nouveau) ; environ 6 mois pour les e-mails. Cela casse les systèmes externes qui stockent l'URL ; pour y accéder il faut un appel GET de l'API REST qui génère une URL fraîche. L'expiration ne supprime pas le fichier : par défaut Intercom conserve le fichier indéfiniment. Supprimer le message ou la pièce révoque l'accès tout de suite (page « not found »), mais la suppression standard peut ne pas purger le fichier physique ; contacter le support si nécessaire. Dans un e-mail on ne supprime pas une pièce seule, on supprime la partie de message qui la contient. Un e-mail déjà livré reste dans la boîte du client mais le lien est mort.
- Envoi dans les e-mails : par défaut les fichiers sont hébergés et envoyés comme liens (meilleure délivrabilité, pas de limite de taille) ; Settings > Channels > Email > Email settings > Sending files > « Attached » les joint (limite de 20 Mo).

### E-mails de notification sans contenu

- Par défaut, une notification e-mail à un utilisateur ou lead contient un résumé de la conversation et permet de répondre directement. Pour l'enlever : Settings > Workspace > Security > Data, décocher « Include conversation content in notification replies ». Ne concerne que les notifications de conversations du Messenger quand le client est hors ligne, pas les conversations du canal e-mail. Le message courant de l'équipier reste dans la notification ; il n'existe pas de réglage excluant tout contenu. Pour des exigences de type HIPAA, combiner avec la désactivation de l'historique dans Channels > Email > Email settings. Dès qu'une conversation passe du Messenger à l'e-mail, les réponses contiennent le contenu (non configurable).
- Désactiver ce contenu bloque les conversations de groupe (mise en copie par e-mail, ajout de participants depuis l'Inbox). Quand « Allow conversations to continue over email » est désactivé, le client n'a qu'un lien pour revenir au Messenger (ouvre l'application mobile si démarrée sur mobile, sinon le navigateur) ; sans visite web préalable, le lien peut ne pas fonctionner, d'où l'intérêt des notifications push. Le lien « Reply in Messenger » n'apparaît que pour la personne qui a démarré la conversation et seulement pour une conversation commencée dans le Messenger.
- Historique de conversation dans les e-mails (Settings > Channels > Email > Email settings > « Include conversation history in replies ») : si activé, les réponses contiennent l'historique que l'équipier peut supprimer du compositeur ; il est envoyé à tous les participants d'un groupe sauf suppression explicite. Pas d'historique dans les réponses de Fin ni des workflows (par sécurité), ni dans les réponses par API, ni dans les chats. Les conversations commencées après le 12 juillet 2023 génèrent l'historique à partir du dernier message.

Sources : https://www.intercom.com/help/en/articles/2339426-control-how-attachments-are-uploaded-and-used, https://www.intercom.com/help/en/articles/3527623-sending-email-notifications-without-conversation-content-or-history

---

## 10. Politique de sécurité de contenu (CSP) et pare-feu

- Intercom prend en charge une CSP stricte de niveau 3 (`script-src` avec nonce, `strict-dynamic`, `object-src 'none'`, `base-uri 'self'`) ; sinon, liste blanche de sources.
- Sources à autoriser : `script-src` app.intercom.io, widget.intercom.io, js.intercomcdn.com ; `connect-src` via, api, api-iam, api-ping (selon région : .eu, .au), `*.intercom-messenger.com` en https et wss, serveurs websocket nexus, uploads.intercomcdn et variantes régionales ; `img-src`, `media-src`, `font-src`, `form-action`, `child-src` (intercom-sheets.com, www.intercom-reporting.com, YouTube, Vimeo, Wistia), `style-src 'unsafe-inline'`. Les domaines CDN régionaux ne sont à ajouter que pour sa propre région. Pour l'Inbox derrière un pare-feu : autoriser app.intercom.com, app.eu.intercom.com ou app.au.intercom.com selon la région.
- Un second article donne la version simplifiée : `*.intercomcdn.com`, `*.intercom.io` et `*.intercom-chat.com` (websocket du Messenger, non couvert par `*.intercom.io`), plus `intercom-sheets.com` dans `frame-src` pour l'affichage des articles. Les deux listes de domaines ne sont pas identiques (la page principale mentionne `intercom-messenger.com`, la page de dépannage `intercom-chat.com`) : suivre la page principale et lire les erreurs de console.
- Symptômes : Messenger invisible, articles blancs dans le Messenger, images cassées, visites guidées qui ne s'enregistrent pas. Diagnostic : console du navigateur (erreur nommant la directive), onglet Network filtré sur `ping` pour vérifier que le Messenger tourne. Autres causes : `X-Frame-Options`, `frame-ancestors`, pare-feu. Procédure : mode `Content-Security-Policy-Report-Only` d'abord, ajouter directive par directive, rechargement forcé, purger le CDN. À éviter : `unsafe-inline` ou `unsafe-eval` comme raccourci. Avec Google Tag Manager, la région de l'hébergement GTM doit correspondre à la région d'Intercom (`api_base` correct).

Sources : https://www.intercom.com/help/en/articles/3894-using-intercom-with-content-security-policy, https://www.intercom.com/help/en/articles/12292300-resolving-content-security-policy-csp-errors

---

## 11. Rôles, permissions et accès aux conversations

### Principes

- Réglé dans Settings > Workspace > Teammates (Edit sur un équipier, ou cases à cocher puis « Edit permissions » pour plusieurs à la fois). Il faut soi-même « Can manage teammates, seats, and permissions ». Effet immédiat, sans reconnexion, consigné dans les journaux d'activité.
- On ne peut pas modifier ses propres permissions (garantit qu'il reste un admin) ; garder au moins deux personnes avec tous les droits. Pour un profil admin : « Can manage general and security settings » et « Can manage teammates, seats, and permissions ». Si plus aucun admin : en ajouter un avec la gestion d'équipiers pour restaurer l'accès. Les rôles personnalisés (Roles) existent sur certaines offres ; un compte « operator+{code}@intercom.io » existe dans chaque espace pour les actions automatisées (déprovisionnement), à filtrer dans les journaux. Les espaces de test héritent équipiers et permissions de l'espace principal. Les sièges Lite n'ont aucun accès aux profils d'utilisateurs ni aux listes de personnes, quelles que soient les permissions.
- En cas de restriction affichée malgré une permission active, faire un rechargement forcé du navigateur avant de contacter le support.

### Catalogue des permissions (par section)

- Copilot : usage inclus de 10 conversations ou tickets par mois et par équipier.
- Conversation access : toutes les conversations ; seulement les siennes (option : avec les non assignées) ; seulement celles de ses équipes (option : avec les non assignées) ; toutes sauf celles de certaines équipes (selon l'offre). Les conversations inaccessibles apparaissent masquées, mais l'équipier voit toujours celles qui lui sont assignées directement, les chiffres agrégés des rapports et le compteur de l'Inbox. S'applique à l'Inbox, aux rapports, aux profils, à l'application mobile et aux tickets liés à une conversation. Depuis juillet 2026, les jetons d'application OAuth sont limités par le réglage d'accès de l'équipier qui a autorisé l'application : pour tout lire par l'API, il faut « All conversations », et il faut régénérer le jeton après changement.
- Settings : gérer les réglages généraux et de sécurité (vérification d'identité, authentification des équipiers, pièces jointes, authentification de domaine e-mail, déblocage d'utilisateurs, filtre antispam, téléphone) ; gérer équipiers, sièges et permissions (donne accès aux Roles et Activity logs) ; modifier son profil ; modifier les profils des autres ; gérer les teams ; changer le statut ; accéder aux réglages du Messenger (intro, apparence, installation, domaines, vérification d'identité) ; gérer les heures d'ouverture (permission séparée, accordée d'office à qui avait le droit Messenger) ; gérer la facturation (abonnement, carte, contact de facturation, factures, résultats Fin ; requis aussi pour supprimer un espace) ; gérer les alertes d'usage ; gérer les plafonds stricts (hard limits) ; réglages Proactive Support ; modifier l'adresse d'expédition par défaut.
- Data and security : gérer les données de l'espace (tags, personnes, audiences, entreprises, conversations, objets personnalisés, imports et exports, heures d'ouverture) ; accéder aux listes de personnes, entreprises et comptes ; accéder aux profils ; exporter les données (et la plupart des CSV de rapports) ; importer ; gérer les tags ; voir tous les détails des équipiers et teams (sans cela, les données personnelles apparaissent « Redacted »). Pour modifier le nom de l'espace il faut à la fois les réglages généraux et la gestion des données de l'espace.
- Apps and integrations : Developer Hub ; installer, configurer, supprimer des applications (sinon demande à un admin) ; déclencher les Data Connectors à la main.
- Knowledge : contenu (snippets, articles internes, synchronisations) et articles du Help Center, chacun avec trois niveaux cumulatifs (voir, proposer dans une release brouillon, publier sur main) ; la publication du Help Center, de ses réglages et de ses collections est incluse au niveau publication.
- Fin AI Agent & Automation : permissions pour les workflows et toute la configuration de Fin, avec quatre niveaux (aucun accès, voir, proposer dans un brouillon, publier directement sur main) et, au niveau publication, deux cases : workflows entrants et configuration de Fin, workflows sortants. Couvre guidance, escalade, procédures, accès de Fin aux données, réponses personnalisées, évaluations, réglages de Fin Voice et workflows téléphone. L'accès de Fin au contenu relève de Knowledge. Publier inclut fusion sur main, déploiements progressifs et tests A/B.
- Proactive Support : envoyer des messages en masse (y compris programmer une date de début), publier News, envoyer depuis des adresses personnalisées, exporter, « Has to use default rules in new messages » (rôles personnalisés uniquement, règles d'audience par défaut préremplies mais modifiables, sans effet sur les messages existants), publier visites guidées, infobulles, listes de contrôle et enquêtes, gérer les données d'enquête. Publier un workflow sortant exige en plus le niveau publication Fin avec la case « Outbound workflows ».
- Inbox : tableau de bord temps réel ; réassigner et modifier la propriété de leads ; réassigner en partant en absence ; s'assigner une conversation ; se désassigner ; créer des conversations, tickets et appels ; gérer les participants ; fusionner ; supprimer des réponses ; supprimer des notes ; changer le type de ticket ; exporter les transcriptions .txt ; modifier les notes ; gérer les vues ; activer le délai d'annulation d'envoi (5, 10, 20 ou 30 s).
- Workload Management : règles, assignation équilibrée, round robin, mode absent automatique, présence des équipiers.
- Phone : écouter les appels (monitor, whisper, barge) ; supprimer des enregistrements.
- Macros : gérer, créer, modifier, supprimer les macros partagées, utiliser des macros personnelles.
- Reports : accéder aux rapports ; partager à l'extérieur et programmer ; exporter en CSV ; explorer les graphiques en détail ; gérer les dossiers ; supprimer ; créer, modifier et partager en interne.
- Evaluations (Monitors) : accéder aux revues des autres ; créer et gérer scorecards et monitors.
- Règle sur les messages sortants : les messages envoyés par rôle peuvent être contraints par des règles d'audience par défaut (par région ou produit par exemple).

### Retirer ou supprimer un équipier

- Retrait : Teammates > Edit > Remove teammate, réaffectation obligatoire des conversations (ou non assignées). On ne peut pas se retirer soi-même. Un équipier retiré ne se restaure pas, mais on peut le réinviter avec la même adresse ; les conversations réassignées ne reviennent pas. L'historique reste attribué à un « deleted user ».
- Suppression définitive de l'enregistrement : il faut d'abord le retirer de tous ses espaces, puis demander à Intercom ; pour soi-même, suppression automatique sous 30 jours ; annulation possible dans les 7 jours, ensuite définitif. N'efface pas l'historique de conversations, mentions, tags, macros. Libérer l'adresse e-mail d'un équipier supprimé passe uniquement par Intercom. Dans les rapports, le nom reste dans les graphiques mais devient « Former teammate » dans les exports CSV, et les métriques par « Teammate assigned » se déplacent vers le nouvel assigné.

Sources : https://www.intercom.com/help/en/articles/176-teammate-permissions-how-to-control-workspace-access, https://www.intercom.com/help/en/articles/4707721-limit-teammates-access-to-conversations, https://www.intercom.com/help/en/articles/5097371-set-default-audience-rules-for-all-messages-from-certain-teammates, https://www.intercom.com/help/en/articles/1892979-deleting-teammates-and-their-data

---

## 12. Journaux d'activité des équipiers (Teammate activity logs)

- Où : Settings > Workspace > Teammates > Activity logs ; permission « Can manage teammates, seats & permissions » requise. Toutes les offres. Conservation d'un an dans l'interface ; au-delà via l'API REST. Filtres par équipier, type d'action, dates ; export CSV. Chaque ligne : équipier, activité, date et heure, adresse IP. Les changements d'attributs de profils clients ne sont pas tracés. La raison d'une absence n'apparaît que dans le tableau de bord temps réel.
- API Activity Logs (liste, filtre par type, métadonnées) et webhooks sur les nouveaux journaux, utile pour une alerte temps réel ou un SIEM.
- Catégories d'événements : sécurité et accès (consentement et sessions d'impersonation par un employé d'Intercom, règles de masquage, liste d'IP, réglages de sécurité, connexions réussies et échouées y compris 2FA et mobile, codes de récupération, mots de passe, déblocage de compte, méthode d'authentification, domaine Google SSO), gestion d'équipiers (rôles, groupes et provisionnement SCIM, sièges, invitations, e-mail, nom, permissions, teams), configuration (nom, adresse sortante, fuseau, demande de suppression de l'espace, contact de facturation), Messenger (sécurité, secrets API, apparence, horaires), Fin (identité, personnalité, activation), applications et Developer Hub (jetons, secrets, installations), données (suppressions et exports en masse, imports CSV, exports de données, rapports, webhooks), téléphone, articles, canaux, boîte de réception (macros, calendriers de suppression automatique des conversations, suppression de parties de conversation, sujets). S'y ajoutent deux événements : réponse d'un équipier à une demande d'entrée d'une procédure ou d'une compétence (Skill) de Fin, avec le lieu de réponse (Inbox, Slack, API), l'identifiant de conversation et les attributs renseignés.

Sources : https://www.intercom.com/help/en/articles/4667982-review-actions-taken-in-your-workspace-with-teammate-activity-logs, https://www.intercom.com/help/en/articles/12323918-event-types-in-teammate-activity-logs

---

## 13. IA et données : Fin, filigrane et règlement européen sur l'IA

- À partir du 2 décembre 2026, le texte généré par Fin porte un filigrane invisible et lisible par machine, au titre de l'article 50(2) du règlement européen sur l'IA (délai donné par le Digital Omnibus, règlement (UE) 2026/1744, aux systèmes déjà sur le marché avant août 2026). Aucun réglage, impossible à désactiver, appliqué à tous les espaces dans le monde (pas seulement l'UE), sans effet sur prix ni performance. Couvre les réponses de Fin AI Agent, Fin Voice, Copilot et Operator.
- Fonctionnement du texte : une marque invisible placée en fin de phrase (survit en général au copier-coller) et, pour chaque réponse marquée, des empreintes chiffrées à sens unique (hachages de courtes suites de mots) conservées par Intercom, pas une copie du texte. Les modèles propres d'Intercom comme ceux de tiers sont marqués ; le filigrane propre à un fournisseur de modèle est activé quand il existe et n'est pas retiré. Même les textes courts sont marqués, mais la fiabilité de détection diminue sous environ 200 jetons.
- Voix : Fin Voice utilise des fournisseurs de synthèse vocale qui intègrent un filigrane audio imperceptible, activé par Intercom.
- Limites : une réécriture, une paraphrase, une traduction ou un nettoyage de texte peut effacer ou affaiblir la marque ; l'absence de filigrane ne prouve pas qu'un humain a écrit ; sa présence ne dit rien de l'exactitude ; le contenu antérieur n'est pas marqué rétroactivement.
- Vérification : à partir du 2 décembre 2026, un client d'Intercom peut demander par le support de vérifier un texte (joindre le texte et, si possible, l'identifiant ou le lien de conversation) ; pas d'outil public pour l'instant.
- Obligations du client : ne pas supprimer volontairement les caractères invisibles dans les sorties récupérées par API ou intégration (certains outils de nettoyage le font) ; continuer d'indiquer clairement qu'on parle à une IA (article 50(1)), notamment si l'on renomme Fin ou masque l'étiquette IA ; ses propres obligations de déployeur (article 50(4)) restent à analyser avec ses conseillers.
- Hors filigrane : le masquage de données (section 8) s'exécute avant tout traitement IA sur les messages écrits ; les appels vocaux sont traités avant masquage. L'historique de conversation n'est pas inclus dans les réponses de Fin par e-mail. Les livres blancs sur les modèles de langage de Fin sont au Trust Center.

Sources : https://www.intercom.com/help/en/articles/18671097-fin-ai-generated-content-marking-and-detection-eu-ai-act-art-50-2, https://www.intercom.com/help/en/articles/8524626-redacting-primary-account-numbers-pan-in-conversations, https://www.intercom.com/help/en/articles/7053674-accessing-security-and-compliance-documents

---

## Pour MEGGA

Contexte : support@megga.ai arrive déjà dans un espace Intercom ; MEGGA est une clientèle suisse et européenne, soumise à la nLPD suisse et au RGPD, avec une règle interne forte : l'équipe ne lit jamais le contenu de l'agent d'un titulaire.

Faits utiles et conséquences directes :

1. **Région de l'espace.** L'hébergement régional (UE) n'existe que pour les nouveaux espaces sur contrat, offres Advanced et Expert, hors programme Early Stage ; aucune migration de l'espace existant, ni de l'historique des conversations (export seulement, perdu à la fermeture de l'ancien espace). Un espace créé aux États-Unis reste aux États-Unis. Même en UE, nom, e-mail et carte (facturation aux États-Unis), données d'administrateur et métadonnées d'usage peuvent sortir de la région. L'installation du Messenger doit porter le paramètre de région. L'adresse de l'application dit la région (`app.eu.intercom.com` pour l'UE). À vérifier avant tout dépôt de données de titulaires : où est hébergé l'espace actuel de support@megga.ai.
2. **Cadre juridique.** Intercom est sous-traitant et MEGGA responsable de traitement pour les données de ses titulaires envoyées à Intercom. Le DPA d'Intercom n'est pas négociable (aucune modification acceptée). Transferts couverts par l'EU-U.S. Data Privacy Framework et le Swiss-U.S. Data Privacy Framework. Un DPO existe. Pas de page dédiée à la nLPD dans ce lot : seule la mention du cadre suisse-américain.
3. **Ce qui ne doit pas être confié.** Le contenu des agents (ce que le titulaire lit, écrit, retient) n'a pas de raison de passer par Intercom : tout ce qui entre dans une conversation Intercom est lisible par les équipiers autorisés et traité par Fin. Les cartes et numéros sensibles peuvent être masqués automatiquement (carte, SSN, 10 règles personnalisées) à l'arrivée, avant que les équipiers ou Fin les voient, mais l'audio d'un appel n'est pas masqué. Les paiements restent chez Stripe : Intercom lui-même ne stocke pas de données de paiement.
4. **Identité des titulaires.** L'identifiant de support (forme `MG-XXXX-XXXX`) pourrait servir de `user_id` d'un JWT signé par le serveur de MEGGA ; sans cela, tout visiteur peut se faire passer pour un titulaire connu par e-mail ou identifiant (risque de fuite d'historique de support et de manipulation du support). Sans JWT, les utilisateurs connectés ne voient que 14 jours de conversation. L'enforcement est irréversible, y compris pour le support d'Intercom, et se règle par canal (web, iOS, Android). Pour un contact non connecté (cas d'un e-mail à support@megga.ai, d'un lead), Intercom ne vérifie pas que l'adresse appartient à la personne : MEGGA doit prévoir sa propre vérification avant toute action sensible (remboursement, accès au portail Stripe, coupure d'agent).
5. **Attributs.** Les attributs envoyés à Intercom (offre, état de l'abonnement, statut de pause) servent à Fin et aux workflows : les verrouiller (« Require verified updates ») et les signer côté serveur pour qu'un titulaire ne puisse pas les modifier lui-même. Tout attribut critique pour une action de Fin doit être protégé.
6. **Équipe de deux associés.** Imposer la connexion Google ou le 2FA à tous, désactiver le mot de passe seul ; SAML et SCIM sont réservés aux offres hautes (Expert ou Enterprise, pages divergentes), donc hors de portée d'une petite équipe. Récupération 2FA : un seul autre équipier avec la permission de gestion d'équipiers peut débloquer l'autre ; si l'un des deux est seul admin, le support d'Intercom s'en charge. Garder les deux associés avec tous les droits. Renseigner le contact de sécurité (adresse de groupe). Surveiller le Health Check. Les permissions Fin séparent voir, proposer et publier : utile pour limiter qui peut modifier la configuration de Fin ou l'accès de Fin aux données, au contenu, aux procédures.
7. **Principe « jamais de contenu » côté équipe.** L'accès aux conversations peut être limité (aucun, assignées seulement, par équipe) mais les journaux d'activité d'Intercom enregistrent qui a exporté ou supprimé quoi, avec adresse IP, pendant un an. Un employé d'Intercom ne peut entrer dans l'espace qu'avec consentement approuvé et journalisé (événements d'impersonation). Les notifications e-mail peuvent être configurées sans contenu de conversation, au prix des conversations de groupe.
8. **Suppression et rétention.** Le contenu des conversations est conservé tant que l'espace existe, sauf calendrier d'auto-suppression à demander. Les visiteurs sont purgés après 9 mois d'inactivité. Les pièces jointes sont conservées indéfiniment par défaut ; supprimer un message ou une pièce coupe l'accès mais peut ne pas purger le fichier. Un espace sans abonnement est supprimé après 180 jours d'inactivité (préavis 90 jours avant) ; la suppression de l'espace prend jusqu'à 14 jours et est impossible sous contrat annuel actif. Une demande de suppression d'un titulaire (nLPD, RGPD) doit donc viser les contacts, les conversations et les pièces jointes dans Intercom en plus des systèmes de MEGGA, avec une vérification que le fichier est effectivement purgé en cas de demande formelle.
9. **Export.** Les conversations s'exportent en JSON (API, S3) mais ne s'importent pas : une sortie d'Intercom ou un changement de région perd l'historique de support structuré.
10. **IA et règlement européen.** Les textes de Fin seront filigranés à partir du 02.12.2026, sans coût ni réglage. Si MEGGA masque l'étiquette « IA » ou renomme Fin, il doit garantir que le client sait qu'il parle à une IA. Les appels (Fin Voice) ne sont pas masqués en direct.
11. **Pièges techniques.** Un JWT invalide empêche le chargement du Messenger même sans enforcement ; un JWT expiré sur le web est silencieusement ignoré (le titulaire devient un visiteur, Fin ne le reconnaît plus) ; une CSP stricte sur app.megga.ai ou megga.ai doit autoriser les domaines d'Intercom de sa région ; la liste d'adresses IP autorisées de l'API REST ne gère que l'IPv4. Les jetons OAuth suivent le niveau d'accès aux conversations de l'équipier qui les a autorisés : un équipier à accès restreint donne un jeton restreint (à refaire quand le réglage change).
12. **Coûts.** Aucune de ces pages ne donne de prix ; l'hébergement régional, SAML, SCIM, les rôles personnalisés et l'accès restreint aux conversations dépendent de l'offre et du contrat (prix et offres à revérifier au 01.12.2026). Le filigrane et l'accès au Trust Center n'ont pas de surcoût.
