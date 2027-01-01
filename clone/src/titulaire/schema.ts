// La base d'une instance : tout le modèle de soi d'un titulaire (docs/clone-agent/04), et rien d'autre.
// Une base par titulaire : aucune requête ne peut lire deux titulaires, parce qu'aucune base n'en contient deux.
// Les colonnes « _c » sont chiffrées avec la clé du titulaire.

export const VERSION_SCHEMA = 45;

/**
 * Le premier agent : le clone lui-même (lot A du multi-agents). Sa ligne ne porte ni prénom ni image : ils restent ceux du
 * profil choisi à l'onboarding (Zephi avant lui), écrits une seule fois. Posée à la naissance et par la migration 18 ;
 * rejouée, elle ne change rien.
 */
export const PREMIER_AGENT = "INSERT OR IGNORE INTO agents (id, cree_le, maj_le) VALUES (1, CAST(strftime('%s', 'now') AS INTEGER) * 1000, CAST(strftime('%s', 'now') AS INTEGER) * 1000)";

/**
 * Les migrations d'une instance déjà née, de la version d'avant à celle-ci (docs/clone-agent/15). Une instance neuve naît
 * avec le SCHEMA complet et la dernière version ; elle ne passe par aucune.
 */
export const MIGRATIONS: Record<number, string[]> = {
  // C2.1 : les missions tirées des corvées (la corvée dite, sa fréquence, l'autonomie suggérée) ; les cartes
  // que l'agent d'accueil fait apparaître dans la conversation.
  2: [
    "ALTER TABLE missions ADD COLUMN corvee_c TEXT",
    "ALTER TABLE missions ADD COLUMN frequence TEXT",
    "ALTER TABLE missions ADD COLUMN autonomie TEXT",
    "ALTER TABLE echanges ADD COLUMN cartes TEXT",
  ],
  // C3.1 : les mails et les événements lus chez Google (leur identifiant là-bas, leur fil, leur source), et les sources
  // choisies par le titulaire.
  3: [
    "ALTER TABLE mails ADD COLUMN externe TEXT",
    "ALTER TABLE mails ADD COLUMN fil TEXT",
    "ALTER TABLE mails ADD COLUMN source TEXT",
    "ALTER TABLE evenements ADD COLUMN externe TEXT",
    "ALTER TABLE evenements ADD COLUMN source TEXT",
    "ALTER TABLE styles ADD COLUMN source TEXT",
  ],
  // C3.2 : la classe de chaque mail lu, les reçus qui attendent une réponse ; ce qui est tiré des mails, avec le mail
  // d'où il vient (ref) et le nombre de mails qui le disent (vu) ; les exemples rangés par contexte. Les décisions et les
  // questions sont des tables neuves (SCHEMA).
  4: [
    "ALTER TABLE mails ADD COLUMN classe TEXT",
    "ALTER TABLE mails ADD COLUMN attend INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE faits ADD COLUMN ref INTEGER",
    "ALTER TABLE faits ADD COLUMN vu INTEGER NOT NULL DEFAULT 1",
    "ALTER TABLE personnes ADD COLUMN vu INTEGER NOT NULL DEFAULT 1",
    "ALTER TABLE personnes ADD COLUMN certitude REAL NOT NULL DEFAULT 0.3",
    "ALTER TABLE exemples ADD COLUMN ref INTEGER",
    "ALTER TABLE exemples ADD COLUMN qualite REAL NOT NULL DEFAULT 0",
  ],
  // C3.3 : les vecteurs, une table neuve (SCHEMA) ; rien à changer dans les tables d'avant.
  5: [],
  // C3.4 : les brouillons du premier service, une table neuve (SCHEMA).
  6: [],
  // C3.5 : le jeu « Qui a écrit ça ? », des tables neuves (SCHEMA).
  7: [],
  // C4.1 : ce qui a provoqué une tâche (la demande du titulaire, le mail reçu), et pourquoi une action attend son accord.
  // Les propositions déjà closes perdent leur entrée, comme celles qui se closent désormais.
  8: ["ALTER TABLE taches ADD COLUMN cause_c TEXT", "ALTER TABLE a_valider ADD COLUMN motif TEXT", "UPDATE a_valider SET entree_c = '' WHERE etat <> 'en_attente'"],
  // C4.2 : les sorties vers Google, une table neuve (SCHEMA).
  9: [],
  // C4.4 : le coût réel de chaque tâche (en millionièmes de dollar) et la mission qui l'a provoquée, pour le relevé chiffré.
  10: ["ALTER TABLE taches ADD COLUMN cout INTEGER NOT NULL DEFAULT 0", "ALTER TABLE taches ADD COLUMN mission INTEGER"],
  // C4.6a : les serveurs d'outils tiers branchés, une table neuve (SCHEMA).
  11: [],
  // C4.6b : la connexion d'un serveur du catalogue (où se connecter, le client, les jetons), chiffrée.
  12: ["ALTER TABLE serveurs ADD COLUMN connexion_c TEXT"],
  // C4, le journal de confidentialité (docs/clone-agent/12) : pour chaque tâche, si un partenaire IA externe en a vu une version
  // pseudonymisée, et combien d'éléments ont été masqués.
  // Les tâches d'avant : leur dernier tour dit au moins si elles sont parties ; les éléments masqués n'étaient pas comptés.
  13: [
    "ALTER TABLE taches ADD COLUMN exterieur INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE taches ADD COLUMN masques INTEGER NOT NULL DEFAULT 0",
    "UPDATE taches SET exterieur = 1 WHERE route = 'exterieur'",
  ],
  // C5 : les leçons du titulaire (ses « oui », retouches et « non »), une table neuve (SCHEMA).
  14: [],
  // L'activité de sécurité du compte (docs/clone-agent/24, étape 3), une table neuve (SCHEMA).
  15: [],
  // La page Utilisation (docs/clone-agent/25) : les applications que chaque tâche a utilisées, des identifiants seulement.
  16: ["ALTER TABLE taches ADD COLUMN services TEXT"],
  // Lot 6 de l'audit (l'onboarding de la console) : l'avatar importé, dans sa propre table (rien à migrer).
  17: [],
  // Lot A du multi-agents : les agents, une table neuve (SCHEMA) ; le clone d'avant devient le premier agent, sans rien
  // déplacer (son nom et son image restent au profil) ; chaque tâche garde l'agent qui l'a menée (NULL : le premier).
  18: ["ALTER TABLE taches ADD COLUMN agent INTEGER", PREMIER_AGENT],
  // Lot E du multi-agents : les routines, une table neuve (SCHEMA) ; rien à migrer.
  19: [],
  // Lot D du multi-agents : les documents des agents, des tables neuves (SCHEMA) ; rien à changer dans celles d'avant.
  20: [],
  // Lot C du multi-agents : chaque tâche connaît celle qui l'a confiée (parent) et la tâche de départ (trace) ; les reprises
  // et les étapes sont des tables neuves (SCHEMA).
  21: ["ALTER TABLE taches ADD COLUMN parent TEXT", "ALTER TABLE taches ADD COLUMN trace TEXT"],
  // Lot F du multi-agents (posé une fois pour F, G et H) : chaque échange appartient à un agent (les lignes d'avant restent au
  // clone), garde la tâche qui l'a produit et ses pièces jointes (lot H, des identifiants seulement).
  22: [
    "ALTER TABLE echanges ADD COLUMN agent INTEGER NOT NULL DEFAULT 1",
    "ALTER TABLE echanges ADD COLUMN tache TEXT",
    "ALTER TABLE echanges ADD COLUMN pieces TEXT",
  ],
  // Lot G du multi-agents : l'heure où le titulaire a arrêté une demande, sur sa tâche de départ (arret.ts).
  23: ["ALTER TABLE taches ADD COLUMN arret_le INTEGER"],
  // La recherche dans le passé de la conversation (conversations.ts) : le vecteur de chaque échange, et s'il peut être rendu.
  // Les échanges d'avant restent cherchables par leurs mots ; l'échéance « conversations » calcule leur vecteur.
  24: ["ALTER TABLE echanges ADD COLUMN v_c TEXT", "ALTER TABLE echanges ADD COLUMN cherche INTEGER NOT NULL DEFAULT 1"],
  // Tous les outils (sous-lot 26.2) : une ligne par outil, dans une table neuve (SCHEMA). Les listes gardées et celles qui
  // attendent un accord y sont recopiées outil par outil ; serveurs.attente ne garde plus que l'empreinte de la liste en
  // attente, serveurs.outils plus rien. Rejouée, elle ne change rien (l'attente n'est relue que si elle est encore en JSON).
  // Les vecteurs viendront de l'échéance « outils » : jusque-là, la recherche se fait par les mots. Une attente d'avant est
  // une pause (ajouts à 0) : le serveur reste en pause.
  25: [
    "ALTER TABLE serveurs ADD COLUMN ajouts INTEGER NOT NULL DEFAULT 0",
    "INSERT OR IGNORE INTO serveur_outils (serveur, liste, modele, outil, important) SELECT s.id, 'gardee', json_extract(j.value, '$.modele'), j.value, 0 FROM serveurs s, json_each(s.outils) j WHERE json_valid(s.outils) AND j.type = 'object'",
    "INSERT OR IGNORE INTO serveur_outils (serveur, liste, modele, outil, important) SELECT s.id, 'attente', json_extract(j.value, '$.modele'), j.value, 0 FROM serveurs s, json_each(s.attente, '$.outils') j WHERE s.attente LIKE '{%' AND json_valid(s.attente) AND j.type = 'object'",
    "UPDATE serveurs SET attente = json_extract(attente, '$.empreinte') WHERE attente LIKE '{%' AND json_valid(attente)",
    "UPDATE serveurs SET outils = '[]'",
  ],
  // L'ancien code a pu confirmer une personne tirée des mails sans montrer son adresse (une réponse à la séance, une
  // correction du Portrait) : elle repasse à confirmer, sauf celle que le titulaire a dite à l'accueil (choix de Julien du
  // 07.12.2026). Les questions sur une personne ont pu être posées sans l'adresse : la consolidation les repose, avec elle.
  // Aucune colonne : rien à ajouter aux PREUVES.
  26: [
    "UPDATE personnes SET confirme = 0 WHERE confirme = 1 AND courriel_c IS NOT NULL AND source <> 'accueil'",
    "DELETE FROM questions WHERE genre = 'personne'",
  ],
  // La routine dite (routines-proposees.ts) : les propositions, une table neuve (SCHEMA) ; le titre de chaque routine, NULL pour
  // celles d'avant.
  27: ["ALTER TABLE routines ADD COLUMN titre_c TEXT"],
  // Les noms vus (sous-lot 26.6, noms-vus.ts) : les paires qu'une proposition d'appel tiers nomme, chiffrées, vidées avec
  // son entrée ; NULL pour les propositions d'avant.
  28: ["ALTER TABLE a_valider ADD COLUMN noms_c TEXT"],
  // Les applications par défaut d'une famille (plan 29, lot S1, defauts.ts) : une table neuve (SCHEMA), rejouée à chaque réveil.
  // Aucune colonne ajoutée à une table d'avant, donc rien à ajouter aux PREUVES ; aucune ligne à recopier : une famille sans
  // ligne prend sa première application branchée (defauts.ts, retenue), comme la règle du défaut.
  29: [],
  // Les mesures par workflow et par geste (plan 29, lot S9) : deux tables neuves (SCHEMA), rejouées à chaque réveil, et l'index
  // workflows_etat (INDEX). Aucune colonne ajoutée à une table d'avant, donc rien à ajouter aux PREUVES ; rien à recopier : une
  // instance d'avant n'a mesuré aucun jour. L'index partiel a_valider_attente, que le plan range ici, est déjà dans INDEX.
  30: [],
  // Le Portrait de l'onboarding (lot O5b) : la tâche d'un spécialiste coché devient une mission confiée à son agent (agents.id ;
  // NULL pour les missions d'avant, qui n'ont pas d'agent).
  31: ["ALTER TABLE missions ADD COLUMN agent INTEGER"],
  // Le Journal du logiciel (lot J2) : la cause d'un blocage ou d'un échec, vidée après 30 jours (purges.ts) ; la clé de la fin
  // d'une tâche qui n'a pas réussi ; ce qui restait de la fenêtre d'un mail tenu pendant la confirmation. NULL pour les lignes
  // d'avant : rien à recopier. Les index episodes_raison et echanges_tache sont dans INDEX.
  32: [
    "ALTER TABLE episodes ADD COLUMN raison_c TEXT",
    "ALTER TABLE taches ADD COLUMN raison TEXT",
    "ALTER TABLE sorties ADD COLUMN reste INTEGER",
  ],
  // L'étape de workflow qui a écrit une action (lot J2), notée à la source pour que le Journal ne la devine plus : sur
  // l'épisode, et sur la proposition dont le « oui », le « non » ou l'échéance l'y recopie. NULL pour les lignes d'avant, que le
  // Journal relit par sa déduction d'avant (journal.ts, clesDuWorkflow) : rien à recopier. Aucun index : lue avec sa ligne.
  33: ["ALTER TABLE episodes ADD COLUMN etape TEXT", "ALTER TABLE a_valider ADD COLUMN etape TEXT"],
  // Le moteur d'Apprendre réparé (choix de Julien du 21.12.2026) : une décision dite ou confirmée par le titulaire (dit) et la
  // suite de leçons qui la contredisent (contraires) ; la fin de période d'une réponse du moment (expire_le, faits et
  // décisions) ; l'épisode d'une leçon (un envoi annulé devient un refus) ; le registre d'une préférence (NULL : tous) et
  // celle qu'une préférence proposée remplacerait (contredit) ; une source relue en direct, au budget du mois (direct). Les
  // décisions de séance sont dites par le titulaire. Les comptes reportés par la purge des épisodes ne servent plus : la
  // fidélité se compte sur 30 jours.
  34: [
    "ALTER TABLE decisions ADD COLUMN dit INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE decisions ADD COLUMN contraires INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE decisions ADD COLUMN expire_le INTEGER",
    "ALTER TABLE faits ADD COLUMN expire_le INTEGER",
    "ALTER TABLE lecons ADD COLUMN episode INTEGER",
    "ALTER TABLE regles ADD COLUMN registre TEXT",
    "ALTER TABLE regles ADD COLUMN contredit INTEGER",
    "ALTER TABLE sources ADD COLUMN direct INTEGER NOT NULL DEFAULT 0",
    "UPDATE decisions SET dit = 1, certitude = 1 WHERE source = 'seance'",
    "DELETE FROM reglages WHERE cle IN ('apprentissage_validations_purgees', 'apprentissage_sans_retouche_purgees')",
  ],
  // L'état d'un agent (lot M1 de la barre) : en pause (pause) et l'heure de son archive (archive_le, NULL : pas archivé), en
  // clair, deux drapeaux comme couleur. Les agents d'avant ne sont ni en pause ni archivés : rien à recopier. La ligne du
  // clone (id 1) garde ses défauts : sa pause reste le réglage « pause » du titulaire. Aucun index : 100 agents au plus.
  35: ["ALTER TABLE agents ADD COLUMN pause INTEGER NOT NULL DEFAULT 0", "ALTER TABLE agents ADD COLUMN archive_le INTEGER"],
  // La dernière fois qu'un mail a été cité (cite_le, entetes.ts ; durées de conservation, 22.12.2026). Un mail pas encore extrait
  // a pu être visé par une action : daté de son message, il garde ses en-têtes à l'extraction. Celui d'un brouillon à voir ou gardé
  // aussi, à la date du brouillon ; et tout autre mail du premier service, qu'une source peut reprendre et l'extraction vider
  // avant la première nuit. Les autres restent à NULL : cette nuit relève ceux que le Journal vise.
  36: [
    "ALTER TABLE mails ADD COLUMN cite_le INTEGER",
    "UPDATE mails SET cite_le = le WHERE externe IS NOT NULL AND lu_par_ingestion = 0",
    "UPDATE mails SET cite_le = (SELECT cree_le FROM brouillons WHERE mail = mails.id) WHERE cite_le IS NULL AND id IN (SELECT mail FROM brouillons WHERE etat <> 'ecarte')",
    "UPDATE mails SET cite_le = le WHERE cite_le IS NULL AND source = 'premier_service'",
  ],
  // À la fusion de deux personnes, l'ancien code passait la question de l'une à l'autre avec son texte : un « oui » pouvait
  // confirmer une autre personne que celle qu'elle nomme (choix de Julien du 23.12.2026). La consolidation repose celles qui
  // valent encore. Aucune colonne : rien à ajouter aux PREUVES.
  37: ["DELETE FROM questions WHERE genre = 'personne'"],
  // Oublier une personne en entier (choix de Julien du 23.12.2026). lien_dit : le lien vient du titulaire, et l'emporte sur un
  // lien lu ; d'avant, seul celui de l'accueil se reconnaît. faits.personne : la personne dont parle un fait dit en séance ;
  // NULL pour ceux d'avant, que leur nom désigne. Les deux tables sont refaites avec AUTOINCREMENT, chaque ligne sous son numéro.
  // Leurs colonnes sont celles de cette version : une colonne ajoutée plus tard passe par sa propre migration.
  38: [
    "ALTER TABLE personnes ADD COLUMN lien_dit INTEGER NOT NULL DEFAULT 0",
    "UPDATE personnes SET lien_dit = 1 WHERE source = 'accueil' AND lien_c IS NOT NULL",
    "ALTER TABLE faits ADD COLUMN personne INTEGER",
    `CREATE TABLE personnes_38 (
      id INTEGER PRIMARY KEY AUTOINCREMENT, nom_c TEXT NOT NULL, courriel_c TEXT, lien_c TEXT, tutoiement INTEGER NOT NULL DEFAULT 0,
      source TEXT NOT NULL, confirme INTEGER NOT NULL DEFAULT 0, cree_le INTEGER NOT NULL,
      vu INTEGER NOT NULL DEFAULT 1, certitude REAL NOT NULL DEFAULT 0.3, lien_dit INTEGER NOT NULL DEFAULT 0)`,
    `INSERT INTO personnes_38 (id, nom_c, courriel_c, lien_c, tutoiement, source, confirme, cree_le, vu, certitude, lien_dit)
      SELECT id, nom_c, courriel_c, lien_c, tutoiement, source, confirme, cree_le, vu, certitude, lien_dit FROM personnes`,
    "DROP TABLE personnes",
    "ALTER TABLE personnes_38 RENAME TO personnes",
    `CREATE TABLE faits_38 (
      id INTEGER PRIMARY KEY AUTOINCREMENT, attribut_c TEXT NOT NULL, valeur_c TEXT NOT NULL, source TEXT NOT NULL,
      certitude REAL NOT NULL, confirme INTEGER NOT NULL DEFAULT 0, sensible INTEGER NOT NULL DEFAULT 0, cree_le INTEGER NOT NULL,
      ref INTEGER, vu INTEGER NOT NULL DEFAULT 1, expire_le INTEGER, personne INTEGER)`,
    `INSERT INTO faits_38 (id, attribut_c, valeur_c, source, certitude, confirme, sensible, cree_le, ref, vu, expire_le, personne)
      SELECT id, attribut_c, valeur_c, source, certitude, confirme, sensible, cree_le, ref, vu, expire_le, personne FROM faits`,
    "DROP TABLE faits",
    "ALTER TABLE faits_38 RENAME TO faits",
  ],
  // Les groupes d'agents (lot M2 de la barre, groupes.ts) : deux tables neuves (SCHEMA), rejouées à chaque réveil. Aucune colonne
  // ajoutée à une table d'avant, donc rien à ajouter aux PREUVES ; rien à recopier : aucun groupe ne naît d'une migration.
  39: [],
  // La routine à relais (routines.ts, relayer) : le drapeau, et ce que le clone a fait de la dernière remise de l'agent (son état,
  // sa tâche, sa réponse chiffrée). Les routines d'avant ne passent pas le relais : rien à recopier.
  40: [
    "ALTER TABLE routines ADD COLUMN relais INTEGER NOT NULL DEFAULT 0",
    "ALTER TABLE routines ADD COLUMN relais_etat TEXT",
    "ALTER TABLE routines ADD COLUMN relais_tache TEXT",
    "ALTER TABLE routines ADD COLUMN relais_reponse_c TEXT",
  ],
  // Ce que la carte « À valider » dit de vérifier (moteur.ts, signaux). Une proposition qui attend déjà garde ce que son motif
  // en disait.
  41: [
    "ALTER TABLE a_valider ADD COLUMN signaux TEXT",
    "UPDATE a_valider SET signaux = motif WHERE etat = 'en_attente' AND motif IN ('inconnu', 'lien')",
    // Une routine née d'une proposition du clone : sa consigne est écrite par le modèle, pas par le titulaire.
    // Une proposition déjà purgée n'a plus de ligne : sa routine reste sans marque.
    "ALTER TABLE routines ADD COLUMN proposee INTEGER NOT NULL DEFAULT 0",
    "UPDATE routines SET proposee = 1 WHERE id IN (SELECT routine FROM routines_proposees WHERE routine IS NOT NULL)",
  ],
  // La voix d'un agent (agents.ts) : sa clé, sa vitesse, sa langue, en clair comme la couleur. NULL, pas choisi : la voix de
  // départ se lit de la mascotte du moment. Rien à recopier.
  42: ["ALTER TABLE agents ADD COLUMN voix TEXT", "ALTER TABLE agents ADD COLUMN voix_vitesse REAL", "ALTER TABLE agents ADD COLUMN voix_langue TEXT"],
  // Le spécialiste de l'agent qui a lancé un workflow (workflows.ts, specialisteDe) : l'identifiant du workflow ne le porte plus.
  // NULL pour les lignes d'avant, dont l'ancien identifiant le nomme encore : rien à recopier.
  43: ["ALTER TABLE workflows ADD COLUMN specialiste TEXT"],
  // Ce que le contrôle d'avant une proposition a laissé à vérifier, ou son silence (controle.ts). NULL pour les propositions
  // d'avant : rien à recopier.
  44: ["ALTER TABLE a_valider ADD COLUMN controle_c TEXT"],
  // Les photos d'une annonce (photos.ts) : celles d'un message, leurs identifiants sur sa ligne ; les photos, leurs octets et
  // leurs envois sont des tables neuves (SCHEMA). NULL pour les messages d'avant.
  45: ["ALTER TABLE echanges ADD COLUMN photos TEXT"],
};

/** Les index, posés après les migrations (ils portent sur des colonnes qu'une instance ancienne n'a qu'après elles). */
export const INDEX = `
CREATE UNIQUE INDEX IF NOT EXISTS mails_externe ON mails (externe) WHERE externe IS NOT NULL;
CREATE INDEX IF NOT EXISTS sorties_episode ON sorties (episode);
-- L'ingestion des envoyés cherche chaque mail lu parmi les sorties du clone (echeances.ts).
CREATE INDEX IF NOT EXISTS sorties_externe ON sorties (genre, externe);
CREATE UNIQUE INDEX IF NOT EXISTS evenements_externe ON evenements (externe) WHERE externe IS NOT NULL;
-- La décision avant chaque action (la première fois, le volume du contrôle de cohérence, C4.3) lit les épisodes par genre.
CREATE INDEX IF NOT EXISTS episodes_genre ON episodes (domaine, genre, le);
-- Les épisodes d'une tâche, relus à sa fin (moteur, délégation, routines, arrêt) : sans index, tout le journal à chaque fois.
CREATE INDEX IF NOT EXISTS episodes_tache ON episodes (tache);
-- Les validations d'une tâche (délégation, workflows), puis celles en attente avec leur échéance (validation, échéances).
CREATE INDEX IF NOT EXISTS a_valider_tache ON a_valider (tache, etat);
CREATE INDEX IF NOT EXISTS a_valider_attente ON a_valider (expire_le) WHERE etat = 'en_attente';
-- La page Utilisation (docs/clone-agent/25) lit les tâches de la période.
CREATE INDEX IF NOT EXISTS taches_cree_le ON taches (cree_le);
-- Les tâches d'un agent (lot A du multi-agents) : sa suppression, sa part de la page Utilisation.
CREATE INDEX IF NOT EXISTS taches_agent ON taches (agent);
-- Les tâches d'une routine (lot E) : sa suppression.
CREATE INDEX IF NOT EXISTS routines_taches_routine ON routines_taches (routine);
-- Les documents d'un agent (lot D du multi-agents) : la liste, la place prise, la recherche.
CREATE INDEX IF NOT EXISTS documents_agent ON documents (agent);
CREATE INDEX IF NOT EXISTS morceaux_agent ON morceaux (agent, document);
CREATE INDEX IF NOT EXISTS documents_lus_document ON documents_lus (document);
-- Les tâches d'une même demande (lot C) : la trace, la reprise, l'effacement avec un agent.
CREATE INDEX IF NOT EXISTS taches_trace ON taches (trace);
-- Les tâches qu'une tâche a lancées (sous-lot W1) : ses workflows, leurs bornes, leur arrêt avec la demande.
CREATE INDEX IF NOT EXISTS taches_parent ON taches (parent);
CREATE INDEX IF NOT EXISTS etapes_trace ON etapes (trace);
CREATE INDEX IF NOT EXISTS etapes_debut ON etapes (debut);
-- La conversation d'un agent (lot F) : son fil, la borne de la recherche, l'effacement avec lui.
CREATE INDEX IF NOT EXISTS echanges_agent ON echanges (agent, id);
-- Les échanges qui attendent leur vecteur (l'échéance « conversations »).
CREATE INDEX IF NOT EXISTS echanges_sans_vecteur ON echanges (id) WHERE v_c IS NULL AND cherche = 1;
-- Les routines proposées dans une conversation : leur effacement avec l'agent.
CREATE INDEX IF NOT EXISTS routines_proposees_conversation ON routines_proposees (conversation);
-- Les workflows d'un état, par ancienneté (plan 29, lot S9) : les perdus, les pauses trop longues, la purge des clos à 30 jours,
-- les simultanés (workflows.ts).
CREATE INDEX IF NOT EXISTS workflows_etat ON workflows (etat, maj_le);
-- Les épisodes qui gardent une cause (lot J2) : la purge des causes à 30 jours (purges.ts) ne lit qu'eux, par identifiant.
CREATE INDEX IF NOT EXISTS episodes_raison ON episodes (id) WHERE raison_c IS NOT NULL;
-- Les échanges d'une tâche (lot J2) : le lien d'une ligne du Journal vers le message qui l'a lancée ; servent aussi la
-- demande d'une reprise (instance.ts) et l'oubli des échanges d'un document ou d'un agent supprimé (conversations.ts).
CREATE INDEX IF NOT EXISTS echanges_tache ON echanges (tache) WHERE tache IS NOT NULL;
-- Les purges de nuit (choix de Julien du 22.12.2026), qui ne lisent que les lignes où il reste quelque chose : les tâches qui
-- gardent un fil (reprise.ts, purgerFils), celles qui gardent le texte d'une demande (purges.ts), et les messages d'une boîte
-- branchée qui gardent un en-tête, par leur date (entetes.ts).
CREATE INDEX IF NOT EXISTS taches_fil ON taches (id) WHERE fil_c IS NOT NULL;
CREATE INDEX IF NOT EXISTS taches_demande ON taches (cree_le) WHERE cause_c IS NOT NULL AND origine = 'titulaire';
CREATE INDEX IF NOT EXISTS mails_entetes ON mails (le) WHERE externe IS NOT NULL AND (de_c <> '' OR a_c <> '' OR sujet_c <> '');
-- Les photos d'un agent et d'un message (photos.ts) : leur effacement avec eux.
CREATE INDEX IF NOT EXISTS photos_agent ON photos (agent);
CREATE INDEX IF NOT EXISTS photos_echange ON photos (echange) WHERE echange IS NOT NULL;
`;

/**
 * Un identifiant du catalogue dans une mesure (plan 29, lot S9) : des minuscules, des chiffres et « . _ : - », 120 signes au
 * plus. La base refuse tout le reste, un nom, une adresse, une phrase : aucune donnée personnelle n'entre dans une mesure, même
 * par erreur. vide : la valeur peut être vide (un motif absent est '', jamais NULL, pour que la clé primaire tienne).
 */
const IDENTIFIANT = (colonne: string, vide = false) =>
  `${colonne} TEXT NOT NULL${vide ? " DEFAULT ''" : ""} CHECK (length(${colonne}) BETWEEN ${vide ? 0 : 1} AND 120 AND ${colonne} NOT GLOB '*[^a-z0-9._:-]*')`;

/** La version qu'ont les tables d'une instance pas encore née (construite sous une version passée, sa naissance ratée). */
export const PREUVES: [number, string, string][] = [
  [1, "missions", "corvee_c"],
  [2, "mails", "externe"],
  [3, "mails", "classe"],
  [7, "taches", "cause_c"],
  [9, "taches", "cout"],
  [11, "serveurs", "connexion_c"],
  [12, "taches", "masques"],
  [15, "taches", "services"],
  [17, "taches", "agent"],
  [20, "taches", "parent"],
  [21, "echanges", "agent"],
  [22, "taches", "arret_le"],
  [23, "echanges", "v_c"],
  [24, "serveurs", "ajouts"],
  [26, "routines", "titre_c"],
  [27, "a_valider", "noms_c"],
  [30, "missions", "agent"],
  [31, "episodes", "raison_c"],
  [31, "taches", "raison"],
  [31, "sorties", "reste"],
  [32, "episodes", "etape"],
  [32, "a_valider", "etape"],
  [33, "decisions", "dit"],
  [34, "agents", "pause"],
  [35, "mails", "cite_le"],
  [37, "personnes", "lien_dit"],
  [37, "faits", "personne"],
  [39, "routines", "relais"],
  [40, "a_valider", "signaux"],
  [40, "routines", "proposee"],
  [41, "agents", "voix"],
  [42, "workflows", "specialiste"],
  [43, "a_valider", "controle_c"],
  [44, "echanges", "photos"],
];

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS reglages (cle TEXT PRIMARY KEY, valeur TEXT NOT NULL);

-- Le modèle de soi.
-- ref : le mail d'où vient un élément tiré d'un mail (C3.2) ; vu : le nombre de mails qui le disent ; expire_le : la fin de
-- la période d'une réponse du moment (banque.ts), effacée la nuit qui suit ; NULL pour tout le reste ; personne : la personne
-- dont parle un fait dit en séance ; lien_dit : le lien vient du titulaire. Un numéro ne ressert jamais (AUTOINCREMENT) : un
-- geste sur un écran d'avant ne touche pas une autre ligne.
CREATE TABLE IF NOT EXISTS faits (
  id INTEGER PRIMARY KEY AUTOINCREMENT, attribut_c TEXT NOT NULL, valeur_c TEXT NOT NULL, source TEXT NOT NULL,
  certitude REAL NOT NULL, confirme INTEGER NOT NULL DEFAULT 0, sensible INTEGER NOT NULL DEFAULT 0, cree_le INTEGER NOT NULL,
  ref INTEGER, vu INTEGER NOT NULL DEFAULT 1, expire_le INTEGER, personne INTEGER);
CREATE TABLE IF NOT EXISTS personnes (
  id INTEGER PRIMARY KEY AUTOINCREMENT, nom_c TEXT NOT NULL, courriel_c TEXT, lien_c TEXT, tutoiement INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL, confirme INTEGER NOT NULL DEFAULT 0, cree_le INTEGER NOT NULL,
  vu INTEGER NOT NULL DEFAULT 1, certitude REAL NOT NULL DEFAULT 0.3, lien_dit INTEGER NOT NULL DEFAULT 0);
-- Une préférence (dure 0) : registre, celui des mails où elle vaut (pro, proche ; NULL : tous) ; contredit, proposée, la
-- préférence qu'elle remplacerait au « oui » du titulaire.
CREATE TABLE IF NOT EXISTS regles (
  id INTEGER PRIMARY KEY, texte_c TEXT NOT NULL, domaine TEXT, motif_c TEXT, dure INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL DEFAULT 1, cree_le INTEGER NOT NULL, registre TEXT, contredit INTEGER);
-- Une mission naît d'une corvée (etat « corvee »), devient « proposee » quand l'agent d'accueil la propose, puis
-- « acceptee » ou « refusee » par le titulaire. agent : l'agent du titulaire à qui la mission est confiée (agents.id), NULL sinon.
CREATE TABLE IF NOT EXISTS missions (
  id INTEGER PRIMARY KEY, description_c TEXT NOT NULL, domaine TEXT NOT NULL, etat TEXT NOT NULL DEFAULT 'proposee', cree_le INTEGER NOT NULL,
  corvee_c TEXT, frequence TEXT, autonomie TEXT, agent INTEGER);
-- L'avatar importé à l'onboarding (lot 6 de l'audit) : une seule image, chiffrée.
CREATE TABLE IF NOT EXISTS avatar (id INTEGER PRIMARY KEY CHECK (id = 1), type TEXT NOT NULL, image_c TEXT NOT NULL, maj_le INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS styles (contexte TEXT PRIMARY KEY, description_c TEXT NOT NULL, maj_le INTEGER NOT NULL, source TEXT);
CREATE TABLE IF NOT EXISTS exemples (id INTEGER PRIMARY KEY, contexte TEXT NOT NULL, texte_c TEXT NOT NULL, source TEXT NOT NULL, cree_le INTEGER NOT NULL,
  ref INTEGER, qualite REAL NOT NULL DEFAULT 0);
-- Les décisions types tirées des mails envoyés (C3.2) : la situation, le choix, la raison. dit : dite ou confirmée par le
-- titulaire (une séance, un « oui » à une contradiction) ; contraires : les leçons qui la contredisent, à la suite
-- (apprendre.ts) ; expire_le : comme pour les faits.
CREATE TABLE IF NOT EXISTS decisions (
  id INTEGER PRIMARY KEY, domaine TEXT NOT NULL, situation_c TEXT NOT NULL, choix_c TEXT NOT NULL, raison_c TEXT,
  source TEXT NOT NULL, ref INTEGER, vu INTEGER NOT NULL DEFAULT 1, certitude REAL NOT NULL, cree_le INTEGER NOT NULL,
  dit INTEGER NOT NULL DEFAULT 0, contraires INTEGER NOT NULL DEFAULT 0, expire_le INTEGER);
-- Les brouillons du premier service (C3.4) : une réponse proposée à un mail reçu, gardée dans l'app, jamais envoyée.
-- mail : la ligne du mail (son corps est déjà effacé ; il est relu chez Gmail le temps d'écrire). etat : propose, garde, ecarte.
CREATE TABLE IF NOT EXISTS brouillons (
  id INTEGER PRIMARY KEY, mail INTEGER NOT NULL UNIQUE, texte_c TEXT NOT NULL, etat TEXT NOT NULL DEFAULT 'propose', cree_le INTEGER NOT NULL, maj_le INTEGER NOT NULL);
-- Le jeu « Qui a écrit ça ? » (C3.5). Une partie : cinq tours au plus ; trompes, les tours où le titulaire a pris la
-- réponse du clone pour la sienne. Un tour : un fil de Gmail (fil, et le mail envoyé par le titulaire) ; ses textes (le mail
-- reçu, les deux réponses) n'existent que le temps du tour, puis s'effacent : il ne reste que le résultat.
CREATE TABLE IF NOT EXISTS jeu_parties (id INTEGER PRIMARY KEY, cree_le INTEGER NOT NULL, finie INTEGER NOT NULL DEFAULT 0, tours INTEGER NOT NULL DEFAULT 0, trompes INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS jeu_tours (
  id INTEGER PRIMARY KEY, partie INTEGER NOT NULL, rang INTEGER NOT NULL, fil TEXT NOT NULL, envoye TEXT NOT NULL, etat TEXT NOT NULL DEFAULT 'a_jouer',
  de_c TEXT, sujet_c TEXT, recu_c TEXT, a_c TEXT, b_c TEXT, vrai TEXT, choix TEXT, cree_le INTEGER NOT NULL, essais INTEGER NOT NULL DEFAULT 0, pret_le INTEGER);
-- Les vecteurs (C3.3) : un par exemple, décision ou fait confirmé, chiffré (v_c : un octet signé par dimension, en base64).
CREATE TABLE IF NOT EXISTS vecteurs (genre TEXT NOT NULL, ref INTEGER NOT NULL, v_c TEXT NOT NULL, PRIMARY KEY (genre, ref));
-- Les questions au titulaire (C3.2), posées dans le point du jour, trois au plus : une personne lue souvent, un fait lu qui
-- contredit ce qu'il a dit. genre : personne, conflit ; ref : la ligne en question ; etat : nouvelle, posee, repondue.
-- Les leçons (C5, apprendre.ts) : chaque geste du titulaire sur une proposition. cle, situation, personne : ce qu'on compare
-- d'une décision à l'autre ; avant, apres : le texte proposé et celui qu'il a envoyé, pour une retouche, gardés le temps d'en
-- lire des préférences ; traite : lue pour les décisions ; lue : lue pour les préférences ; regle : la préférence qu'elle a
-- fait naître ; oubliee : cette préférence retirée par le titulaire (elle ne revient pas) ; episode : l'épisode du geste (un
-- envoi annulé dans sa fenêtre fait de sa leçon un refus).
CREATE TABLE IF NOT EXISTS lecons (
  id INTEGER PRIMARY KEY, domaine TEXT NOT NULL, genre TEXT NOT NULL, outil TEXT NOT NULL, resultat TEXT NOT NULL,
  cle_c TEXT NOT NULL, situation_c TEXT NOT NULL, personne_c TEXT, avant_c TEXT, apres_c TEXT, le INTEGER NOT NULL,
  traite INTEGER NOT NULL DEFAULT 0, lue INTEGER NOT NULL DEFAULT 0, regle INTEGER, oubliee INTEGER NOT NULL DEFAULT 0, episode INTEGER);
CREATE TABLE IF NOT EXISTS questions (
  id INTEGER PRIMARY KEY, genre TEXT NOT NULL, ref INTEGER NOT NULL, autre INTEGER, texte_c TEXT NOT NULL, source TEXT NOT NULL,
  etat TEXT NOT NULL DEFAULT 'nouvelle', cree_le INTEGER NOT NULL, UNIQUE (genre, ref));

-- Le travail du clone. services : les applications que la tâche a utilisées (gmail, google_agenda, un service tiers), en
-- JSON, pour la page Utilisation ; des identifiants seulement ; NULL pour une tâche d'avant ce suivi (schéma 15 et avant).
-- agent : l'agent qui a mené la tâche (lot A du multi-agents) ; NULL pour le premier, le clone.
-- raison (lot J2) : la clé de la fin d'une tâche qui n'a pas réussi (la passerelle en panne, la limite du jour, la pause,
-- l'erreur du modèle, le motif d'un workflow, la panne d'une routine), d'une liste fermée ; aucune donnée du titulaire ; NULL sinon.
-- fil_c : le fil d'une demande qui peut reprendre, vidé dès que rien ne l'attend plus (reprise.ts). cause_c : pour une demande
-- du titulaire, son texte, vidé avec la conversation (garde.ts). La ligne s'efface à treize mois (purges.ts).
CREATE TABLE IF NOT EXISTS taches (
  id TEXT PRIMARY KEY, origine TEXT NOT NULL, gamme TEXT NOT NULL, etat TEXT NOT NULL, fil_c TEXT,
  route TEXT, credits INTEGER NOT NULL DEFAULT 0, cree_le INTEGER NOT NULL, cause_c TEXT,
  cout INTEGER NOT NULL DEFAULT 0, mission INTEGER, exterieur INTEGER NOT NULL DEFAULT 0, masques INTEGER NOT NULL DEFAULT 0,
  services TEXT, agent INTEGER, parent TEXT, trace TEXT, arret_le INTEGER, raison TEXT);
-- La reprise d'une tâche du clone (lot C, reprise.ts), une ligne par tâche de départ : ce qu'elle attend (attend_c, chiffré :
-- les numéros de la file « À valider », les services à connecter) et l'état figé de sa boucle (etat_c, chiffré : ce qu'elle a
-- lu, sa route, les services ouverts, ses tours, sa dépense, ses délégations, la demande ; vidé à la clôture). Le fil reste
-- dans taches.fil_c.
-- etat : attend, prete, en_cours, faite, abandonnee ; declencheur : validation ou connexion ; nombre : les reprises faites.
CREATE TABLE IF NOT EXISTS reprises (
  tache TEXT PRIMARY KEY, attend_c TEXT NOT NULL, etat_c TEXT NOT NULL, etat TEXT NOT NULL, declencheur TEXT,
  nombre INTEGER NOT NULL DEFAULT 0, cree_le INTEGER NOT NULL, expire_le INTEGER NOT NULL);
-- Les workflows des spécialistes (plan 26, sous-lot W0, workflows.ts), une ligne par workflow lancé, du même identifiant que
-- sa tâche. etape : le rang de la prochaine étape ; attend : la proposition de « À valider » qui le tient en pause ; etat_c,
-- chiffré et lié à la ligne : l'entrée, les résultats des étapes, ce qui a été lu (vidé à la fin). etat : en_cours,
-- en_pause, prete, finie, echec, abandonnee. specialiste : celui de l'agent du catalogue qui l'a lancé, NULL pour le clone.
CREATE TABLE IF NOT EXISTS workflows (
  id TEXT PRIMARY KEY, workflow TEXT NOT NULL, etape INTEGER NOT NULL DEFAULT 0, attend INTEGER, etat TEXT NOT NULL, etat_c TEXT NOT NULL,
  cree_le INTEGER NOT NULL, maj_le INTEGER NOT NULL, specialiste TEXT);
-- Les étapes d'une trace (lot C, trace.ts) : la structure seule (le genre, le nom d'un outil de MEGGA ou, pour un outil tiers,
-- son service et son genre, un palier, la décision, les heures), jamais un texte, un argument ni un résultat. 30 jours, dans
-- l'export du titulaire.
CREATE TABLE IF NOT EXISTS etapes (
  id INTEGER PRIMARY KEY, trace TEXT NOT NULL, tache TEXT NOT NULL, agent INTEGER, genre TEXT NOT NULL, nom TEXT, decision TEXT,
  debut INTEGER NOT NULL, duree INTEGER);
-- Les agents du titulaire (lot A du multi-agents, agents.ts). Le premier (id 1) est le clone : ses colonnes restent vides,
-- son prénom et son image sont ceux du profil. Pour les autres : prenom_c ; specialite_c, un spécialiste du catalogue
-- ({"catalogue": identifiant}) ou un texte libre ({"libre": texte}) ; consigne_c, le texte libre du titulaire (jamais le
-- gabarit d'un spécialiste, relu du catalogue à chaque tâche) ; outils, les noms des outils permis, en JSON (des
-- identifiants de MEGGA seulement) ; couleur ; image, son genre en clair (mascotte, importee) pour ne pas ouvrir l'image
-- à chaque lecture ; image_c, la mascotte ou l'image importée, en JSON ; pause, 1 s'il est en pause ; archive_le, l'heure
-- de son archive (NULL : pas archivé). Le clone garde pause à 0 : sa pause est le réglage « pause » du titulaire. voix (une
-- clé de commun/voix.ts), voix_vitesse, voix_langue : ce que le titulaire a choisi, le clone compris (NULL : rien). Un
-- identifiant ne resert jamais (AUTOINCREMENT) : les tâches d'un agent supprimé ne passent pas à un autre.
CREATE TABLE IF NOT EXISTS agents (
  id INTEGER PRIMARY KEY AUTOINCREMENT, prenom_c TEXT, specialite_c TEXT, consigne_c TEXT, outils TEXT, couleur TEXT, image TEXT, image_c TEXT,
  cree_le INTEGER NOT NULL, maj_le INTEGER NOT NULL, pause INTEGER NOT NULL DEFAULT 0, archive_le INTEGER,
  voix TEXT, voix_vitesse REAL, voix_langue TEXT);
-- Les groupes d'agents (lot M2 de la barre, groupes.ts) : nom_c, le nom ; maj_le, l'heure de son dernier nom. Un identifiant ne
-- resert jamais (AUTOINCREMENT), sauf pour rétablir le même groupe.
CREATE TABLE IF NOT EXISTS groupes (
  id INTEGER PRIMARY KEY AUTOINCREMENT, nom_c TEXT NOT NULL, cree_le INTEGER NOT NULL, maj_le INTEGER NOT NULL) STRICT;
-- La place de chacun dans la barre : genre et ref, un agent (agents.id), une conversation ou un groupe (groupes.id) ; groupe, le
-- groupe où il est (NULL : le premier niveau) ; rang, sa position dans cette liste. La clé primaire interdit d'être à deux
-- places, le contrôle un groupe dans un autre. Le lot M2 n'y écrit que les groupes et leurs membres. Aucun index : 200 lignes.
CREATE TABLE IF NOT EXISTS places (
  genre TEXT NOT NULL CHECK (genre IN ('agent', 'conversation', 'groupe')), ref INTEGER NOT NULL, groupe INTEGER, rang INTEGER NOT NULL,
  PRIMARY KEY (genre, ref), CHECK (genre <> 'groupe' OR groupe IS NULL)) STRICT, WITHOUT ROWID;
-- Les documents des agents (lot D du multi-agents, documents.ts), le clone compris (agent 1) : chacun ne sert qu'à son agent.
-- nom_c ; type, le type reçu ; taille, en octets ; origine, qui l'a donné (titulaire) ; sensible, 1 s'il est classé A à son
-- dépôt (sa lecture garde la tâche sur les modèles maison) ; texte, les caractères extraits (0 : une image, un PDF scanné).
-- Un numéro ne resert jamais (AUTOINCREMENT). documents_parts : le fichier d'origine en morceaux chiffrés de 1 Mio. morceaux :
-- le texte extrait, découpé, et son vecteur (v_c, NULL tant qu'il n'est pas calculé) ; à part de la table des vecteurs, que
-- la recherche du dossier déchiffre en entier. Les données associées de chaque valeur chiffrée portent l'agent et le document.
CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT, agent INTEGER NOT NULL, nom_c TEXT NOT NULL, type TEXT NOT NULL, taille INTEGER NOT NULL,
  origine TEXT NOT NULL, sensible INTEGER NOT NULL DEFAULT 0, texte INTEGER NOT NULL DEFAULT 0, cree_le INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS documents_parts (document INTEGER NOT NULL, agent INTEGER NOT NULL, rang INTEGER NOT NULL, octets_c BLOB NOT NULL, PRIMARY KEY (document, rang));
CREATE TABLE IF NOT EXISTS morceaux (id INTEGER PRIMARY KEY, document INTEGER NOT NULL, agent INTEGER NOT NULL, rang INTEGER NOT NULL, texte_c TEXT NOT NULL, v_c TEXT);
-- Les photos jointes à un message pour une annonce (photos.ts), chacune à un seul agent. id : des lettres tirées au hasard.
-- type, taille, largeur, hauteur : de l'original gardé, telles qu'on la voit. vignette : la taille de sa petite image. echange :
-- le dernier message qui la porte, NULL tant qu'aucun, 0 le temps de sa demande. depuis : l'heure d'où courent ses délais (le
-- dépôt, puis ce message). original : 0 quand l'original est effacé. photos_parts : l'original en morceaux de 1 Mio.
CREATE TABLE IF NOT EXISTS photos (
  id TEXT PRIMARY KEY, agent INTEGER NOT NULL, type TEXT NOT NULL, taille INTEGER NOT NULL, largeur INTEGER NOT NULL, hauteur INTEGER NOT NULL,
  vignette INTEGER NOT NULL, echange INTEGER, depuis INTEGER NOT NULL, original INTEGER NOT NULL DEFAULT 1, vignette_c BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS photos_parts (photo TEXT NOT NULL, agent INTEGER NOT NULL, rang INTEGER NOT NULL, octets_c BLOB NOT NULL, PRIMARY KEY (photo, rang));
-- L'envoi des photos d'une proposition (photos-envoi.ts), une ligne par proposition. photos : leurs ids, dans l'ordre (JSON).
-- resultat : valide ou retouche, ce que le « oui » en a dit. deja : celles que l'annonce a déjà, NULL si ce n'est pas lu. etat : NULL avant le « oui », puis en_route, refusee, coupee,
-- ajoutees. deposees_c : ce que l'application a rendu pour chacune, avec son heure. essais : les reprises de suite. photo et
-- raison : celle qui est refusée. liste_c : la liste envoyée au rattachement, tant que son issue n'est pas connue.
CREATE TABLE IF NOT EXISTS photos_envois (
  proposition INTEGER PRIMARY KEY, agent INTEGER NOT NULL, photos TEXT NOT NULL, deja INTEGER, etat TEXT, deposees_c TEXT, essais INTEGER NOT NULL DEFAULT 0,
  photo TEXT, raison TEXT, liste_c TEXT, resultat TEXT, maj_le INTEGER NOT NULL);
-- Les documents dont une tâche a lu un extrait (il est dans son fil) : la suppression du document vide ce fil. Un numéro
-- négatif n'est pas un document : c'est l'agent que la demande a fait travailler, noté avant que son fil ou sa tâche ne s'efface
-- (reprise.noterAnciennes, purges.effacerTaches), pour que la suppression de cet agent retire encore ses échanges de la recherche.
CREATE TABLE IF NOT EXISTS documents_lus (tache TEXT NOT NULL, document INTEGER NOT NULL, agent INTEGER NOT NULL, PRIMARY KEY (tache, document));
-- La file « À valider » (C4.1). motif : pourquoi l'action attend (reglage, contenu, inconnu, engagement, premiere, ..., routine) ; seul
-- « reglage » peut se valider en lot. entree_c est vidée dès que la proposition est close (le journal garde ce qui est parti).
-- noms_c (sous-lot 26.6) : les noms lus avec les identifiants de ses arguments, pour l'aperçu ; vidés avec entree_c.
-- etape (lot J2) : l'étape du workflow qui l'a proposée, comme episodes.etape ; recopiée sur l'épisode qui la tranche.
-- signaux : ce que la carte dit de vérifier, séparés par une virgule (inconnu, non_verifie, lien, public : l'écriture se verra de
-- tous) ; NULL sans rien à dire. controle_c (controle.ts) : ce que le contrôle d'avant la proposition a laissé à vérifier, ou son
-- silence ; NULL sans contrôle ou si tout est bon ; vidé avec entree_c.
CREATE TABLE IF NOT EXISTS a_valider (
  id INTEGER PRIMARY KEY, tache TEXT NOT NULL, domaine TEXT NOT NULL, genre TEXT NOT NULL, outil TEXT NOT NULL,
  entree_c TEXT NOT NULL, raison TEXT NOT NULL, etat TEXT NOT NULL DEFAULT 'en_attente', cree_le INTEGER NOT NULL, expire_le INTEGER NOT NULL,
  motif TEXT, noms_c TEXT, etape TEXT, signaux TEXT, controle_c TEXT);
-- Les sorties vers Google (C4.2) : ce que le clone fait vraiment chez Gmail ou dans l'agenda, confirmé par Google. genre :
-- mail, archive, evenement, et (C4.2c) etiquette, modification, invitation ; etat : en_attente (un mail, dans sa fenêtre d'annulation), parti, annule, echec ; episode : la
-- ligne du journal ; entree_c : le mail à envoyer, vidé dès qu'il est parti, annulé ou en échec ; externe, fil : chez Google ;
-- lien : vers l'objet chez Google, chiffré (il porte l'adresse du titulaire) ; signature : celle partie avec un mail.
-- reste (lot J2) : ce qui restait de la fenêtre d'un mail quand son envoi a été tenu, le temps de la confirmation de
-- l'annulation, en ms ; -1 quand il a été lâché depuis (il part à part_le) ; NULL quand l'envoi n'est pas tenu.
CREATE TABLE IF NOT EXISTS sorties (
  id INTEGER PRIMARY KEY, episode INTEGER, genre TEXT NOT NULL, entree_c TEXT, part_le INTEGER NOT NULL, etat TEXT NOT NULL,
  externe TEXT, fil TEXT, lien TEXT, essais INTEGER NOT NULL DEFAULT 0, cree_le INTEGER NOT NULL, signature TEXT, reste INTEGER);
-- raison_c (lot J2) : la cause d'un blocage ou d'un échec, en JSON ({ cle, regle?: { id, texte } }) : une clé d'une liste
-- fermée, jamais le message d'un service tiers ; pour une règle, son texte au moment du blocage. Vidée après 30 jours (purges.ts).
-- etape (lot J2) : l'étape de workflow qui a écrit l'action, « <workflow>:<étape> » (« relance-facture:envoi »), deux
-- identifiants du catalogue et rien d'autre ; NULL hors workflow, et pour les lignes d'avant le schéma 33.
CREATE TABLE IF NOT EXISTS episodes (
  id INTEGER PRIMARY KEY, tache TEXT, domaine TEXT NOT NULL, genre TEXT NOT NULL, resume_c TEXT NOT NULL,
  resultat TEXT NOT NULL, distance REAL, le INTEGER NOT NULL, raison_c TEXT, etape TEXT);
-- La conversation du titulaire avec son clone (app, puis WhatsApp au lot C1.5c) : chaque message, chiffré, gardé 30 jours, un an
-- ou toujours, au choix du titulaire (garde.ts). fil : 1 si
-- l'échange peut être redonné au clone (sa tâche est partie vers l'extérieur, donc sans donnée de classe A). canal : app,
-- whatsapp, ou accueil (l'onboarding, au début du même fil). cartes : ce que l'agent d'accueil a fait apparaître avec sa
-- réponse, en JSON : des genres et des identifiants seulement, jamais de contenu. agent : à qui appartient l'échange (lot F ;
-- 1 le clone, accueil compris). tache : la tâche qui a produit la réponse ou que la demande a lancée. pieces : les pièces
-- jointes (lot H), en JSON : des identifiants de documents seulement, jamais de contenu ; photos, de même (photos.ts). v_c : le
-- vecteur du texte (un octet signé par dimension, en base64), chiffré avec l'agent et l'échange dans ses données associées ; NULL, à calculer ; vide,
-- rien à calculer (un texte trop court). cherche : 0, jamais rendu par la recherche (un secret, un document supprimé qu'il
-- citait) ; ne repasse jamais à 1.
CREATE TABLE IF NOT EXISTS echanges (id INTEGER PRIMARY KEY, auteur TEXT NOT NULL, canal TEXT NOT NULL, texte_c TEXT NOT NULL, fil INTEGER NOT NULL DEFAULT 0, le INTEGER NOT NULL,
  cartes TEXT, agent INTEGER NOT NULL DEFAULT 1, tache TEXT, pieces TEXT, v_c TEXT, cherche INTEGER NOT NULL DEFAULT 1, photos TEXT);
CREATE TABLE IF NOT EXISTS notifications (id INTEGER PRIMARY KEY, texte_c TEXT NOT NULL, lue INTEGER NOT NULL DEFAULT 0, le INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS echeances (id INTEGER PRIMARY KEY, genre TEXT NOT NULL, quand INTEGER NOT NULL, donnees TEXT NOT NULL DEFAULT '{}');
-- Les routines (lot E du multi-agents, routines.ts) : une consigne du titulaire qu'un agent mène seul, à heure dite. consigne_c,
-- chiffrée ; frequence, en JSON (une_fois, jour, semaine, mois ; des nombres et des heures seulement) ; prochaine, l'instant UTC
-- de la prochaine occurrence (NULL : aucune) ; derniere, l'instant prévu de la dernière occurrence menée ou sautée, son état
-- (dernier_etat), sa tâche et sa réponse (derniere_reponse_c, chiffrée). Le fuseau reste celui de la config, jamais copié ici.
-- titre_c : le titre, chiffré ; NULL pour une routine sans titre (celles d'avant le schéma 27). relais : ce que l'agent rend passe
-- au clone (jamais 1 pour une routine du clone) ; relais_etat, relais_tache, relais_reponse_c : ce que le clone en a fait la
-- dernière fois, NULL s'il n'a rien reçu. proposee : 1 quand le clone a écrit la consigne (une routine proposée puis acceptée),
-- jusqu'à ce que le titulaire la réécrive.
CREATE TABLE IF NOT EXISTS routines (
  id INTEGER PRIMARY KEY AUTOINCREMENT, agent INTEGER NOT NULL, consigne_c TEXT NOT NULL, frequence TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1,
  prochaine INTEGER, derniere INTEGER, dernier_etat TEXT, derniere_tache TEXT, derniere_reponse_c TEXT, cree_le INTEGER NOT NULL, maj_le INTEGER NOT NULL,
  titre_c TEXT, relais INTEGER NOT NULL DEFAULT 0, relais_etat TEXT, relais_tache TEXT, relais_reponse_c TEXT, proposee INTEGER NOT NULL DEFAULT 0);
-- Les tâches menées par chaque routine : sa suppression ferme leurs propositions et vide leur fil.
CREATE TABLE IF NOT EXISTS routines_taches (routine INTEGER NOT NULL, tache TEXT NOT NULL);
-- Les routines proposées dans la conversation (la routine dite, routines-proposees.ts) : la carte ne porte que l'identifiant.
-- titre_c, consigne_c : chiffrées ; consigne_c vidée dès que la proposition est tranchée ou close. conversation : l'agent de
-- l'échange ; agent : la cible, puis celle que le titulaire a gardée. tache : la tâche qui l'a proposée. frequence : en JSON,
-- la forme d'une routine. borne : jour ou mois, quand la demande était plus fréquente que permis. etat : attente, acceptee,
-- refusee, close ; routine : celle que l'acceptation a créée.
CREATE TABLE IF NOT EXISTS routines_proposees (
  id INTEGER PRIMARY KEY AUTOINCREMENT, conversation INTEGER NOT NULL, agent INTEGER NOT NULL, tache TEXT NOT NULL,
  titre_c TEXT NOT NULL, consigne_c TEXT NOT NULL, frequence TEXT NOT NULL, borne TEXT,
  etat TEXT NOT NULL DEFAULT 'attente', routine INTEGER, cree_le INTEGER NOT NULL, tranchee_le INTEGER);

-- L'application par défaut de chaque famille d'applications (plan 29, lot S1, defauts.ts) : la première que le titulaire a
-- branchée, ou celle qu'il a choisie ensuite. Une ligne par famille ; des noms courts de MEGGA seulement, jamais un contenu lu.
-- Écrite par le branchement d'une application et par la route du titulaire, jamais par le modèle.
CREATE TABLE IF NOT EXISTS applications_defaut (famille TEXT PRIMARY KEY, application TEXT NOT NULL, maj_le INTEGER NOT NULL) STRICT;

-- Les mesures (plan 29, lot S9) : une ligne par jour et par combinaison de dimensions, augmentée à chaque événement (INSERT ...
-- ON CONFLICT DO UPDATE SET n = n + excluded.n, ...). jour : minuit UTC, en ms, comme titulaires.vu_le dans l'annuaire. Des
-- identifiants du catalogue et des issues ou motifs d'une liste fermée seulement (IDENTIFIANT) ; des nombres entiers (STRICT :
-- un coût fractionnaire est refusé, il s'arrondit avant). Sans rowid : la clé primaire est la table, une seule écriture par
-- événement. Treize mois, puis effacées par jour (la clé commence par jour) ; dans l'export du titulaire. Les jours clos partent
-- vers l'annuaire la nuit (0007_mesures.sql) : le réglage « mesures_poussees » garde le dernier jour poussé, et une panne entre
-- la poussée et le réglage peut compter un jour deux fois (limite acceptée).
-- mesures_workflows, à chaque clôture d'un workflow : specialiste, celui de l'agent qui l'a lancé, '' pour le clone ;
-- lanceur : titulaire, agent ou routine ; issue, motif : comment il s'est clos ; credits, cout (en millionièmes de dollar, comme taches.cout), duree_ms : des sommes.
CREATE TABLE IF NOT EXISTS mesures_workflows (
  jour INTEGER NOT NULL, ${IDENTIFIANT("workflow")}, ${IDENTIFIANT("specialiste", true)}, ${IDENTIFIANT("lanceur")},
  ${IDENTIFIANT("issue")}, ${IDENTIFIANT("motif", true)},
  n INTEGER NOT NULL DEFAULT 0, credits INTEGER NOT NULL DEFAULT 0, cout INTEGER NOT NULL DEFAULT 0, duree_ms INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (jour, workflow, specialiste, lanceur, issue, motif)) STRICT, WITHOUT ROWID;
-- mesures_gestes, à chaque appel d'un geste par le pont : version, celle de la correspondance de l'application ; duree_ms, une somme.
CREATE TABLE IF NOT EXISTS mesures_gestes (
  jour INTEGER NOT NULL, ${IDENTIFIANT("geste")}, ${IDENTIFIANT("application")}, version INTEGER NOT NULL CHECK (version >= 0),
  ${IDENTIFIANT("issue")}, ${IDENTIFIANT("motif", true)},
  n INTEGER NOT NULL DEFAULT 0, duree_ms INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (jour, geste, application, version, issue, motif)) STRICT, WITHOUT ROWID;

-- Les comptes branchés. Le connecteur « demo » range la boîte mail et l'agenda ici même ; un vrai connecteur
-- (Gmail, Outlook) n'y garderait que ses jetons d'accès, chiffrés.
CREATE TABLE IF NOT EXISTS comptes (fournisseur TEXT PRIMARY KEY, etat TEXT NOT NULL, jetons_c TEXT, ingestion TEXT NOT NULL DEFAULT '{}', cree_le INTEGER NOT NULL);
-- Les mails : ceux de la boîte d'exemple (demo), et ceux lus chez Gmail (C3.1), dont le corps est effacé dès l'extraction
-- (choix de Julien du 22.11.2026) : externe, l'identifiant chez Gmail, garde le lien vers l'original. Leurs en-têtes se vident
-- aussi ('' en clair : vidé ; choix du 22.12.2026, entetes.ts), comme le titre et les participants d'un événement de l'extérieur.
-- cite_le : la dernière fois qu'une action, une proposition ou un brouillon l'a cité ; NULL : jamais. Une ligne de source
-- « efface » est vide : elle tient un numéro, pour qu'il ne resserve pas (entetes.effacerMails).
CREATE TABLE IF NOT EXISTS mails (
  id INTEGER PRIMARY KEY, sens TEXT NOT NULL, de_c TEXT NOT NULL, a_c TEXT NOT NULL, sujet_c TEXT NOT NULL, corps_c TEXT NOT NULL,
  le INTEGER NOT NULL, lu INTEGER NOT NULL DEFAULT 0, archive INTEGER NOT NULL DEFAULT 0, lu_par_ingestion INTEGER NOT NULL DEFAULT 0,
  externe TEXT, fil TEXT, source TEXT, classe TEXT, attend INTEGER NOT NULL DEFAULT 0, cite_le INTEGER);
CREATE TABLE IF NOT EXISTS evenements (id INTEGER PRIMARY KEY, titre_c TEXT NOT NULL, debut TEXT NOT NULL, fin TEXT NOT NULL, avec_c TEXT, cree_le INTEGER NOT NULL,
  externe TEXT, source TEXT);

-- Les sources que le titulaire a choisies (C3.1) : où l'ingestion en est, en nombres. etat : en_cours, finie, arretee,
-- plafond (la dépense d'ingestion atteinte), a_rebrancher (l'autorisation retirée chez Google). La période (depuis, jusqua,
-- en ms) est figée au choix : la même recherche d'une page à l'autre. direct : 1 quand le mode Learning la relit au fil de
-- l'eau (apprentissage.direct), au budget du mois et non plus à celui de l'historique ; 0 quand le titulaire la choisit.
CREATE TABLE IF NOT EXISTS sources (
  genre TEXT PRIMARY KEY, mois INTEGER NOT NULL, etat TEXT NOT NULL, page TEXT, lus INTEGER NOT NULL DEFAULT 0,
  estimation INTEGER NOT NULL DEFAULT 0, cree_le INTEGER NOT NULL, maj_le INTEGER NOT NULL, depuis INTEGER NOT NULL, jusqua INTEGER NOT NULL,
  direct INTEGER NOT NULL DEFAULT 0);

-- Les serveurs d'outils tiers (C4.6a) : un serveur du catalogue, branché par le titulaire. etat : actif, pause (sa liste
-- d'outils a changé depuis son branchement : il attend un nouvel accord) ; empreinte : celle de la liste figée ; attente : en
-- pause, l'empreinte de la nouvelle liste annoncée, que le titulaire accepte telle qu'il l'a vue ; ajouts : 1 si elle n'ajoute
-- que des outils à la liste gardée (le serveur reste actif, ses outils ajoutés attendent l'accord), 0 si c'est une pause
-- (sous-lot 26.2, choix de Julien : « ajouts en attente »). Les deux listes sont dans
-- serveur_outils, un outil par ligne (sous-lot 26.2) ; outils n'est plus écrit (« [] »). C4.6b : etat a_rebrancher (la
-- connexion retirée chez l'éditeur) ; connexion_c : où se connecter, le client et les jetons, chiffrés.
CREATE TABLE IF NOT EXISTS serveurs (
  id TEXT PRIMARY KEY, nom TEXT NOT NULL, url TEXT NOT NULL, etat TEXT NOT NULL, empreinte TEXT NOT NULL, outils TEXT NOT NULL,
  attente TEXT, cree_le INTEGER NOT NULL, maj_le INTEGER NOT NULL, connexion_c TEXT, ajouts INTEGER NOT NULL DEFAULT 0);

-- Les outils des serveurs (sous-lot 26.2) : une ligne par outil, publique comme la liste d'où il vient, sans donnée du
-- titulaire. liste : gardee (la liste figée) ou attente (celle qui attend l'accord du titulaire) ; modele : son nom pour le
-- modèle ; outil : l'outil gardé en JSON (nom, description bornée, schéma de 4 000 signes au plus, genre) ; important : la
-- marque du fournisseur, qui ne choisit que les outils montrés d'abord ; vecteur : bge-m3 de son nom et de sa description
-- (un octet signé par dimension), NULL tant que l'échéance « outils » ne l'a pas calculé.
CREATE TABLE IF NOT EXISTS serveur_outils (
  serveur TEXT NOT NULL, liste TEXT NOT NULL, modele TEXT NOT NULL, outil TEXT NOT NULL, important INTEGER NOT NULL DEFAULT 0, vecteur BLOB,
  PRIMARY KEY (serveur, liste, modele));

-- Les compteurs du relevé chiffré : des nombres seulement.
CREATE TABLE IF NOT EXISTS compteurs (nom TEXT PRIMARY KEY, valeur INTEGER NOT NULL DEFAULT 0);

-- Chaque connexion du titulaire (une session ouverte par la console, hors renouvellement), que lui seul peut lire :
-- une session ouverte par quelqu'un d'autre que lui laisse une trace qu'il voit.
CREATE TABLE IF NOT EXISTS connexions (id INTEGER PRIMARY KEY, le INTEGER NOT NULL);

-- Les événements de Stripe déjà appliqués : Stripe relivre un événement, qui ne doit jamais compter deux fois.
CREATE TABLE IF NOT EXISTS stripe_vus (id TEXT PRIMARY KEY, le INTEGER NOT NULL);
-- Les crédits offerts déjà donnés (le parrainage, docs/parrainage.md) : l'empreinte de leur clé, jamais purgée, pour qu'un
-- don rejoué ne compte jamais deux fois. L'empreinte seule : l'identifiant de l'autre titulaire ne reste pas ici.
CREATE TABLE IF NOT EXISTS credits_vus (cle TEXT PRIMARY KEY, le INTEGER NOT NULL);

-- L'activité de sécurité du compte, écrite par la console (docs/clone-agent/24, étape 3) : les connexions de la personne (son
-- appareil, sa ville, jamais son adresse IP) et chaque modification du compte. Les 1 000 dernières, treize mois au plus, lisibles
-- par le titulaire seul (GET /activite, l'export).
CREATE TABLE IF NOT EXISTS activite (id INTEGER PRIMARY KEY, le INTEGER NOT NULL, genre TEXT NOT NULL, appareil_c TEXT, ville_c TEXT);

-- Le pont avec l'agent d'une entreprise (docs/pont-agent-clone.md, pont.ts) : les questions que cet agent a passées au
-- titulaire, son gestionnaire. client : l'entreprise ; ref : la question chez elle (une fois par couple). La question, le nom
-- du visiteur et le sujet, chiffrés ; etat : recue, preparee, repondue, refusee, expiree, fermee, indisponible. proposition :
-- la carte d'« À valider » qui porte la réponse ; tache : celle qui l'a rédigée ; reponse_c : la réponse validée, chiffrée ;
-- remis_le : l'entreprise a relevé son état. id : AUTOINCREMENT, pour qu'un rang ne resserve jamais après une purge (une
-- proposition gardée plus longtemps ne montrerait pas une autre question). Une table neuve, posée ici sans migration : le
-- SCHEMA est rejoué à chaque réveil.
CREATE TABLE IF NOT EXISTS pont_questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, client TEXT NOT NULL, ref TEXT NOT NULL, question_c TEXT NOT NULL, nom_c TEXT, sujet_c TEXT, langue TEXT,
  recu_le INTEGER NOT NULL, etat TEXT NOT NULL, reponse_c TEXT, proposition INTEGER, tache TEXT, remis_le INTEGER, UNIQUE (client, ref));
`;
