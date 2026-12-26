// Les outils communs des essais de C3 (lot C3.6) : un titulaire inscrit, une boîte synthétique branchée (faux-modeles.js,
// « code-boite-<nom> »), les lots joués par l'alarme, et ce que l'instance garde, déchiffré pour être vérifié.

import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import { expect } from "vitest";
import { instanceDe } from "../src/porte/instances";

export type Json = Record<string, any>;
export type Magasin = {
  c(t: string, ou: string): Promise<string>;
  d(t: string | null, ou: string): Promise<string>;
  sql(q: string, ...p: unknown[]): any[];
  dernier(): number;
  titulaire: string;
};

export async function appel(chemin: string, jeton?: string, corps?: unknown, methode?: string) {
  const r = await SELF.fetch(`https://clone.megga.ai${chemin}`, {
    method: methode ?? (corps === undefined ? "GET" : "POST"),
    headers: { "content-type": "application/json", ...(jeton ? { authorization: `Bearer ${jeton}` } : {}) },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
  return { statut: r.status, corps: (await r.json()) as any };
}

export const inscrire = async (courriel: string, prenom = "Camille") =>
  (await appel("/inscription", undefined, { courriel, prenom, pays: "FR", consentements: { traitement: true, comptes: true } })).corps as { jeton: string; titulaire: string };

/** Gmail branché sur une boîte synthétique. */
export async function brancherBoite(jeton: string, boite: string) {
  const u = new URL((await appel("/comptes/lien", jeton, { service: "gmail" })).corps.url);
  expect((await appel("/comptes/retour", jeton, { code: `code-boite-${boite}`, etat: u.searchParams.get("state") })).statut).toBe(200);
}

export async function dans<T>(titulaire: string, f: (m: Magasin) => Promise<T>): Promise<T> {
  return runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => f((o as unknown as { m: Magasin }).m));
}

/** Les échéances d'un genre, jouées l'une après l'autre par l'alarme, sans attendre leur heure. Rend le nombre d'alarmes. */
export async function jouer(titulaire: string, genre = "source", tours = 40): Promise<number> {
  const stub = await instanceDe(env, titulaire, "europe");
  for (let i = 0; i < tours; i++) {
    const reste = await dans(titulaire, async (m) => {
      m.sql("UPDATE echeances SET quand = 0 WHERE genre = ? AND quand < ?", genre, Date.now() + 2 * 86_400_000);
      return m.sql("SELECT COUNT(*) AS n FROM echeances WHERE genre = ? AND quand = 0", genre)[0].n as number;
    });
    if (!reste) return i;
    await runDurableObjectAlarm(stub);
  }
  return tours;
}

/** Du temps passe : les propositions, les reprises, les workflows et leurs échéances reculent d'autant. L'alarme n'est pas jouée. */
export const passer = (titulaire: string, ms: number) =>
  dans(titulaire, async (m) => {
    m.sql("UPDATE a_valider SET cree_le = cree_le - ?1, expire_le = expire_le - ?1", ms);
    m.sql("UPDATE reprises SET cree_le = cree_le - ?1, expire_le = expire_le - ?1", ms);
    m.sql("UPDATE workflows SET cree_le = cree_le - ?1, maj_le = maj_le - ?1", ms);
    m.sql("UPDATE echeances SET quand = quand - ?1 WHERE genre IN ('expiration', 'reprise', 'workflow')", ms);
  });

/** Les envoyés puis les reçus d'une boîte, lus et extraits jusqu'au bout. */
export async function ingerer(jeton: string, titulaire: string, tours = 40) {
  await appel("/sources", jeton, { genre: "gmail_envoyes" }, "PUT");
  await appel("/sources", jeton, { genre: "gmail_recus" }, "PUT");
  return jouer(titulaire, "source", tours);
}

export const journal = async () => (await (await env.FAUX.fetch("https://x/__journal")).json()) as { par: string; methode: string; hote: string; chemin: string; q: string; corps: string }[];
/** Régler le faux fournisseur de connexions (test/faux-modeles.js) : ses comptes, ses outils, les réponses de W3 et d'après. */
export const reglerConnexions = (d: Json) => env.FAUX.fetch("https://x/__connexions", { method: "POST", body: JSON.stringify(d) });
export const viderJournaux = async () => {
  await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
  await env.GARDE.fetch("https://x/__journal", { method: "DELETE" });
};

/** Tout ce que l'instance garde de lisible, déchiffré : chaque colonne chiffrée de chaque table, en une seule chaîne par table. */
export async function toutDechiffre(titulaire: string): Promise<Record<string, string>> {
  return dans(titulaire, async (m) => {
    const tables = m.sql("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'").map((x) => x.name as string);
    const sortie: Record<string, string> = {};
    for (const t of tables) {
      const parts: string[] = [];
      for (const ligne of m.sql(`SELECT * FROM "${t}"`))
        for (const [col, v] of Object.entries(ligne)) {
          if (v === null || v === undefined) continue;
          // Les réglages chiffrés : leur clé finit par _c.
          if (t === "reglages" && col === "valeur" && typeof ligne.cle === "string" && ligne.cle.endsWith("_c")) {
            parts.push(await m.d(v as string, `reglages:${ligne.cle.slice(0, -2)}`).catch(() => `[illisible reglages.${ligne.cle}]`));
            continue;
          }
          if (col.endsWith("_c") && typeof v === "string" && v) {
            try {
              // Le fil d'une tâche est scellé à son identifiant (moteur.ts), les jetons d'un compte à son fournisseur (comptes.ts).
              // Une reprise est scellée à sa tâche (reprise.ts), l'état d'un workflow à sa ligne (workflows.ts).
              parts.push(
                await m.d(v, t === "taches" && col === "fil_c" ? `taches:${ligne.id}` : t === "comptes" ? `comptes:${ligne.fournisseur}` : t === "reprises" ? `reprises:${col.slice(0, -2)}:${ligne.tache}` : t === "workflows" ? `workflows:etat:${ligne.id}` : `${t}:${col.slice(0, -2)}`),
              );
            } catch {
              parts.push(`[illisible ${t}.${col}]`);
            }
          } else if (typeof v === "string") parts.push(v);
          else if (v instanceof ArrayBuffer) parts.push(`[octets ${v.byteLength}]`);
        }
      sortie[t] = parts.join("\n");
    }
    return sortie;
  });
}
