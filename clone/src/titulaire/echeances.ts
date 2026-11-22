// Les échéances de l'instance, menées par ses alarmes : le point du jour, l'ingestion par lots.

import { EXTRACTION } from "./identite";
import type { Magasin } from "./magasin";
import { texteDe } from "./moteur";

const LOT_INGESTION = 20;

/** Le point du jour : composé dans l'instance, sans aucun modèle (rien ne sort). */
export async function pointDuJour(m: Magasin): Promise<void> {
  const depuis = Date.now() - 24 * 3600_000;
  const faits = m.compte("SELECT COUNT(*) AS n FROM episodes WHERE resultat IN ('fait','valide','retouche') AND le >= ?", depuis);
  const attente = m.compte("SELECT COUNT(*) AS n FROM a_valider WHERE etat = 'en_attente'");
  const nonLus = m.compte("SELECT COUNT(*) AS n FROM mails WHERE sens = 'recu' AND lu = 0 AND archive = 0");
  const texte = `Bonjour ${await m.prenom()} ! Depuis hier, j'ai mené ${faits} action${faits > 1 ? "s" : ""}. ${attente} attend${attente > 1 ? "ent" : ""} votre accord, et vous avez ${nonLus} mail${nonLus > 1 ? "s" : ""} non lu${nonLus > 1 ? "s" : ""}.`;
  m.sql("INSERT INTO notifications (texte_c, le) VALUES (?, ?)", await m.c(texte, "notifications:texte"), Date.now());
  const c = m.config();
  await m.planifier("point_du_jour", prochainHoraire(c.clone.point_du_jour, c.fuseau, Date.now() + 60_000));
}

/** Un lot d'ingestion : 20 mails envoyés, lus par un modèle maison (données brutes, gamme simple). */
export async function lotIngestion(m: Magasin, fournisseur: string): Promise<void> {
  const lot = m.sql<{ id: number; a_c: string; sujet_c: string; corps_c: string }>(
    "SELECT id, a_c, sujet_c, corps_c FROM mails WHERE sens = 'envoye' AND lu_par_ingestion = 0 ORDER BY le LIMIT ?",
    LOT_INGESTION,
  );
  if (!lot.length) {
    m.sql("UPDATE comptes SET ingestion = ? WHERE fournisseur = ?", JSON.stringify({ fini: true }), fournisseur);
    return;
  }
  // Le plafond du jour atteint : l'ingestion reprend plus tard (six heures), au même point.
  if (m.depenseDuJour().atteint) {
    await m.planifier("ingestion", Date.now() + 6 * 3600_000, { fournisseur });
    return;
  }
  // Coupé par MEGGA (pendant l'attente de ce lot, par exemple) : le lot est remis de côté, marqué, et reprendra à la relance.
  if (m.reglage("coupe_megga") === "1") return m.planifier("ingestion", Date.now() + 365 * 86_400_000, { fournisseur, coupee: 1 });
  const textes = [];
  for (const x of lot) textes.push(`To: ${await m.d(x.a_c, "mails:a")}\nSubject: ${await m.d(x.sujet_c, "mails:sujet")}\n\n${await m.d(x.corps_c, "mails:corps")}`);
  const r = await m.env.PASSERELLE.generer({
    titulaire: m.titulaire,
    tache: `ingestion-${crypto.randomUUID()}`,
    gamme: "simple",
    niveau: "strict",
    langue: m.config().langue,
    lecture: true,
    systeme: EXTRACTION,
    outils: [],
    nouveaux: [texteDe(textes.join("\n\n---\n\n"))],
    connus: await m.connus(),
  });
  m.depenser(r.cout);
  m.compter(`route_${r.route}`);
  // Une extraction qui n'a pas pu se faire (une panne, un plafond) : le lot reste à lire, l'ingestion reprend plus tard.
  // Après trois échecs du même lot (un lot qui échoue toujours), il est passé, pour ne pas bloquer le reste.
  // Un plafond n'est pas un échec du lot : il ne compte pas. Le compteur est propre au lot (son premier mail).
  if (r.arret === "erreur") {
    const [lotEchoue, n] = (m.reglage("ingestion_echecs") ?? "").split(":");
    const echecs = r.motif === "plafond-maison" ? 0 : (lotEchoue === String(lot[0].id) ? Number(n) : 0) + 1;
    if (r.motif === "plafond-maison" || echecs < 3) {
      m.poser("ingestion_echecs", `${lot[0].id}:${echecs}`);
      m.compter("ingestion_reportee");
      await m.planifier("ingestion", Date.now() + 6 * 3600_000, { fournisseur });
      return;
    }
    // Le lot est marqué lu sans rien en retenir (son extraction est vide).
    m.compter("ingestion_lot_saute");
  }
  m.poser("ingestion_echecs", "");
  m.compter("ingestion_mails", lot.length);
  const texte = r.blocs.flatMap((b) => (b.type === "texte" ? [b.texte] : [])).join("");
  let extrait: { personnes?: { nom?: string; courriel?: string; lien?: string; tutoiement?: boolean }[]; style?: Record<string, unknown> } = {};
  try {
    extrait = JSON.parse(texte.slice(texte.indexOf("{"), texte.lastIndexOf("}") + 1));
  } catch {
    // Une extraction illisible : le lot est marqué lu, rien n'est retenu. La consolidation y reviendra.
  }
  const dejaLa = new Set((await m.connus()).map((c) => c.valeur.toLowerCase()));
  for (const p of extrait.personnes ?? []) {
    if (!p.nom || (p.courriel && dejaLa.has(p.courriel.toLowerCase())) || dejaLa.has(p.nom.toLowerCase())) continue;
    m.sql(
      "INSERT INTO personnes (nom_c, courriel_c, lien_c, tutoiement, source, confirme, cree_le) VALUES (?, ?, ?, ?, 'ingestion', 0, ?)",
      await m.c(p.nom, "personnes:nom"),
      p.courriel ? await m.c(p.courriel, "personnes:courriel") : null,
      typeof p.lien === "string" && p.lien ? await m.c(p.lien.slice(0, 80), "personnes:lien") : null,
      p.tutoiement ? 1 : 0,
      Date.now(),
    );
    dejaLa.add(p.nom.toLowerCase());
    if (p.courriel) dejaLa.add(p.courriel.toLowerCase());
  }
  if (extrait.style) {
    const description = Object.entries(extrait.style)
      .map(([k, v]) => `${k}: ${v}`)
      .join(", ");
    m.sql(
      "INSERT INTO styles (contexte, description_c, maj_le) VALUES ('mail', ?, ?) ON CONFLICT(contexte) DO UPDATE SET description_c = excluded.description_c, maj_le = excluded.maj_le",
      await m.c(description, "styles:description"),
      Date.now(),
    );
  }
  for (const x of lot.slice(0, 3))
    m.sql("INSERT INTO exemples (contexte, texte_c, source, cree_le) VALUES ('mail', ?, 'ingestion', ?)", await m.c(await m.d(x.corps_c, "mails:corps"), "exemples:texte"), Date.now());
  for (const x of lot) m.sql("UPDATE mails SET lu_par_ingestion = 1 WHERE id = ?", x.id);
  await m.planifier("ingestion", Date.now() + 1000, { fournisseur });
}

/** Le prochain instant (UTC, en ms) où il sera `heure` (« 07:30 ») dans le fuseau donné, après `apres`. */
export function prochainHoraire(heure: string, fuseau: string, apres: number): number {
  const [h, mn] = heure.split(":").map(Number);
  const parties = (t: number) =>
    Object.fromEntries(
      new Intl.DateTimeFormat("en-GB", { timeZone: fuseau, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })
        .formatToParts(new Date(t))
        .map((p) => [p.type, p.value]),
    );
  for (let jour = 0; jour < 3; jour++) {
    const p = parties(apres + jour * 86_400_000);
    const naif = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), h, mn);
    // Le décalage du fuseau à cet instant : l'heure locale lue moins l'heure UTC.
    const q = parties(naif);
    const decalage = Date.UTC(Number(q.year), Number(q.month) - 1, Number(q.day), Number(q.hour) % 24, Number(q.minute)) - naif;
    const t = naif - decalage;
    if (t > apres) return t;
  }
  return apres + 86_400_000;
}
