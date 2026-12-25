import "server-only";
import type { Base } from "./donnees/base";

// Les accords d'un compte (lot 1 de l'audit, B3) : ce que la personne a accepté, la version du texte, et quand. Les textes
// vivent sur le site, megga.ai, jamais dans le logiciel (décision de Julien du 01.12.2026) : le logiciel n'y renvoie que par
// des liens (lib/textes-clone.ts, LIENS_LEGAUX).
// - conditions : « J'accepte les conditions d'utilisation », à l'inscription ;
// - majeur : « J'ai 18 ans ou plus », dit dans la même case ; la date de naissance n'est jamais demandée ;
// - confidentialite : « J'ai lu la politique de confidentialité », à l'inscription ;
// - boite : « J'accepte que mon clone lise mes e-mails, données sensibles comprises », à la connexion de Gmail ou d'Outlook
//   (RGPD, art. 9, par. 2, let. a ; politique de confidentialité, § 3) ; retiré quand la boîte est déconnectée.
// La version d'un texte est la date de sa dernière mise à jour sur le site : elle change ici avec lui. Une ligne par compte et
// par accord, la dernière version acceptée ; effacée avec le compte (lib/clone.ts, effacerCompte).
// Le clone supprimé seul (delierDuClone) : les accords de l'inscription restent, celui de la boîte est retiré.

export const ACCORDS = ["conditions", "confidentialite", "boite", "majeur"] as const;
export type Accord = (typeof ACCORDS)[number];

/**
 * La version en vigueur de chaque texte : sa date « Dernière mise à jour » sur megga.ai ; celle de la politique pour la boîte ;
 * pour l'âge, le jour où la phrase de l'écran a pris sa forme (lib/textes-clone.ts, accordConditions).
 */
export const VERSIONS: Readonly<Record<Accord, string>> = { conditions: "2026-12-01", confidentialite: "2026-12-01", boite: "2026-12-01", majeur: "2026-12-25" };

export async function creerTableAccords(b: Base): Promise<void> {
  await b.executer(`CREATE TABLE IF NOT EXISTS compte_accord (
    utilisateur TEXT NOT NULL,
    accord TEXT NOT NULL,
    version TEXT NOT NULL,
    donne_le TEXT NOT NULL,
    retire_le TEXT,
    PRIMARY KEY (utilisateur, accord)
  )`);
}

/** Noter des accords donnés à l'instant, dans leur version en vigueur ; un accord retiré puis redonné repart à neuf. */
export async function noterAccords(b: Base, utilisateur: string, accords: readonly Accord[], maintenant = new Date()): Promise<void> {
  for (const a of accords)
    await b.ecrire(
      "INSERT INTO compte_accord (utilisateur, accord, version, donne_le, retire_le) VALUES (?, ?, ?, ?, NULL) ON CONFLICT (utilisateur, accord) DO UPDATE SET version = excluded.version, donne_le = excluded.donne_le, retire_le = NULL",
      utilisateur,
      a,
      VERSIONS[a],
      maintenant.toISOString(),
    );
}

/** Noter le retrait d'un accord (la boîte déconnectée) ; rien s'il n'a jamais été donné ou s'il est déjà retiré. */
export async function retirerAccord(b: Base, utilisateur: string, accord: Accord, maintenant = new Date()): Promise<void> {
  await b.ecrire("UPDATE compte_accord SET retire_le = ? WHERE utilisateur = ? AND accord = ? AND retire_le IS NULL", maintenant.toISOString(), utilisateur, accord);
}

export type AccordNote = { accord: string; version: string; donne_le: string; retire_le: string | null };

/** Les accords d'un compte, pour l'export de ses données. */
export async function accordsDe(b: Base, utilisateur: string): Promise<AccordNote[]> {
  return b.tous<AccordNote>("SELECT accord, version, donne_le, retire_le FROM compte_accord WHERE utilisateur = ? ORDER BY accord", utilisateur);
}
