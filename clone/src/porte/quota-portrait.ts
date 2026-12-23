// Le quota des livrables du Portrait de l'onboarding (écran 7, migrations/0013_portrait.sql) : l'exemple de livrable coûte un
// appel de modèle, réservé ici avant l'appel, sous deux plafonds comptés dans l'annuaire. 2 par compte à vie, par l'empreinte
// de l'e-mail gardée après l'effacement (le choix de Julien du 20.12.2026) ; 6 par adresse sur 24 heures glissantes, tous
// comptes ensemble, parce qu'une adresse se partage entre comptes et que le débit à la minute ne sait pas compter sur 24 heures.
//
// La réservation est une seule écriture (INSERT ... SELECT) : des demandes simultanées ne dépassent jamais un plafond. Un
// livrable qui n'a rien coûté rend sa réservation. Les lectures du Portrait et son coût par compte restent dans l'instance,
// qui sérialise son titulaire.
//
// L'adresse est celle du visiteur que la console relaie signée (relayee, src/porte/dictee.ts) : l'appelant la vérifie, puis
// en tire l'empreinte ici (empreinteAdressePortrait). Jamais l'adresse en clair, ni ici ni dans un journal.

import type { Env } from "../env";
import { hmac } from "../titulaire/chiffrement";
import { cleAdresseDictee } from "./dictee";

/** Les livrables d'un compte, depuis toujours (le premier, puis le second après « Corriger »). */
export const PLAFOND_COMPTE = 2;
/** Les livrables d'une adresse, tous comptes ensemble, sur 24 heures glissantes. */
export const PLAFOND_ADRESSE = 6;
/** La fenêtre du plafond de l'adresse, en ms. */
export const FENETRE_MS = 24 * 3600_000;
/** Après quoi la purge du jour retire l'empreinte d'adresse d'une ligne, en ms : le double de la fenêtre. */
export const GARDE_ADRESSE_MS = 48 * 3600_000;

/** Une empreinte de l'annuaire : 64 signes hexadécimaux en minuscules. */
const EMPREINTE = /^[0-9a-f]{64}$/;

export type Reservation = { id: number } | { refuse: "adresse" | "compte" };

/**
 * L'empreinte d'une adresse pour le plafond du Portrait : HMAC de CLE_ANNUAIRE sur `portrait:` + cleAdresseDictee, une IPv4
 * entière, une IPv6 réduite à son /56 comme pour la dictée (un /64 de plus ne coûte rien à obtenir). Le préfixe est à part
 * de celui du débit et de la dictée (`adresse:`) : une empreinte de l'annuaire ne se rapproche pas d'une autre table.
 */
export const empreinteAdressePortrait = (env: Env, adresse: string) => hmac(env.CLE_ANNUAIRE, `portrait:${cleAdresseDictee(adresse)}`);

/**
 * Réserve un livrable : `adresse`, son empreinte (empreinteAdressePortrait) ; `compte`, titulaires.empreinte_courriel du
 * titulaire. Les deux plafonds sont vérifiés et la ligne écrite par la même instruction ; le titulaire est lu dans l'annuaire
 * par cette instruction aussi, pour que le plafond du compte tienne à un e-mail changé et que l'effacement retrouve la ligne.
 * Refusé : `compte` quand le compte a déjà ses 2 livrables (même si l'adresse est pleine aussi : c'est le refus qui dure),
 * sinon `adresse`. Rend l'id à donner à rendreLivrable.
 */
export async function reserverLivrable(env: Env, o: { adresse: string; compte: string; maintenant: number }): Promise<Reservation> {
  if (!EMPREINTE.test(o.adresse) || !EMPREINTE.test(o.compte)) throw new Error("portrait : empreinte mal formée");
  const a = env.ANNUAIRE;
  const depuis = o.maintenant - FENETRE_MS;
  // Le lot est une transaction : la seconde lecture voit l'annuaire juste après l'écriture, sans autre écriture entre les deux.
  const [reservee, comptes] = await a.batch<Record<string, number>>([
    a
      .prepare(
        `WITH t AS (SELECT id FROM titulaires WHERE empreinte_courriel = ?1)
         INSERT INTO portraits (titulaire, compte, adresse, le)
         SELECT (SELECT id FROM t), ?1, ?2, ?3
         WHERE (SELECT COUNT(*) FROM portraits WHERE compte = ?1 OR titulaire = (SELECT id FROM t)) < ?4
           AND (SELECT COUNT(*) FROM portraits WHERE adresse = ?2 AND le > ?5) < ?6
         RETURNING id`,
      )
      .bind(o.compte, o.adresse, o.maintenant, PLAFOND_COMPTE, depuis, PLAFOND_ADRESSE),
    a
      .prepare(
        `WITH t AS (SELECT id FROM titulaires WHERE empreinte_courriel = ?1)
         SELECT (SELECT COUNT(*) FROM portraits WHERE compte = ?1 OR titulaire = (SELECT id FROM t)) AS compte`,
      )
      .bind(o.compte),
  ]);
  const ligne = reservee.results[0];
  if (ligne) return { id: ligne.id };
  return { refuse: (comptes.results[0]?.compte ?? 0) >= PLAFOND_COMPTE ? "compte" : "adresse" };
}

/** Rend un livrable qui n'a rien coûté (le modèle en panne, une réponse inutilisable) : sa ligne disparaît, ses deux parts avec. */
export async function rendreLivrable(env: Env, id: number): Promise<void> {
  if (!Number.isSafeInteger(id) || id <= 0) return;
  await env.ANNUAIRE.prepare("DELETE FROM portraits WHERE id = ?").bind(id).run();
}

/**
 * La purge du jour : après 48 heures, une ligne sans compte (la part d'adresse d'un titulaire effacé) disparaît ; les autres
 * perdent leur adresse et gardent le compte. Dans cet ordre : une ligne n'est jamais sans compte ni adresse.
 */
export async function purgerPortraits(env: Env, maintenant = Date.now()): Promise<void> {
  const a = env.ANNUAIRE;
  const avant = maintenant - GARDE_ADRESSE_MS;
  await a.batch([
    a.prepare("DELETE FROM portraits WHERE compte IS NULL AND adresse IS NOT NULL AND le < ?").bind(avant),
    a.prepare("UPDATE portraits SET adresse = NULL WHERE compte IS NOT NULL AND adresse IS NOT NULL AND le < ?").bind(avant),
  ]);
}

/**
 * L'effacement d'un titulaire, dans le lot qui efface sa ligne (avant ou après elle : rien n'y est lu de titulaires). Rien
 * n'est rendu : la part de l'adresse passe dans une ligne sans compte ni titulaire, comptée jusqu'à sa purge ; la ligne
 * d'origine garde le compte, sans titulaire ni adresse.
 */
export const aEffacer = (env: Env, titulaire: string): D1PreparedStatement[] => [
  env.ANNUAIRE.prepare("INSERT INTO portraits (titulaire, compte, adresse, le) SELECT NULL, NULL, adresse, le FROM portraits WHERE titulaire = ? AND adresse IS NOT NULL").bind(
    titulaire,
  ),
  env.ANNUAIRE.prepare("UPDATE portraits SET titulaire = NULL, adresse = NULL WHERE titulaire = ?").bind(titulaire),
];
