// Les échéances de l'instance, menées par ses alarmes : le point du jour, l'ingestion par lots.

import { accesGoogle, jetonsGoogle, servicesDe } from "./comptes";
import { EXTRACTION } from "./identite";
import { sansCitations } from "./lectures";
import type { Magasin } from "./magasin";
import { texteDe } from "./moteur";

const LOT_INGESTION = 20;

/** Le point du jour : composé dans l'instance, sans aucun modèle (rien ne sort). */
export async function pointDuJour(m: Magasin): Promise<void> {
  const depuis = Date.now() - 24 * 3600_000;
  const faits = m.compte("SELECT COUNT(*) AS n FROM episodes WHERE resultat IN ('fait','valide','retouche') AND le >= ?", depuis);
  const attente = m.compte("SELECT COUNT(*) AS n FROM a_valider WHERE etat = 'en_attente'");
  const nonLus = m.compte("SELECT COUNT(*) AS n FROM mails WHERE sens = 'recu' AND lu = 0 AND archive = 0 AND source IS NULL");
  const texte = `Bonjour ${await m.prenom()} ! Depuis hier, j'ai mené ${faits} action${faits > 1 ? "s" : ""}. ${attente} attend${attente > 1 ? "ent" : ""} votre accord, et vous avez ${nonLus} mail${nonLus > 1 ? "s" : ""} non lu${nonLus > 1 ? "s" : ""}.`;
  m.sql("INSERT INTO notifications (texte_c, le) VALUES (?, ?)", await m.c(texte, "notifications:texte"), Date.now());
  const c = m.config();
  await m.planifier("point_du_jour", prochainHoraire(c.clone.point_du_jour, c.fuseau, Date.now() + 60_000));
}

/** La dépense d'ingestion au plus, par titulaire, en millionièmes de dollar (choix de Julien du 22.11.2026 : 0,50 $). */
export const PLAFOND_INGESTION_MICRO = 500_000;

/**
 * Les sources qu'un titulaire peut choisir (docs/clone-agent/03, « L'ingestion de l'historique »), avec leur période par
 * défaut en mois et leur nombre de mails au plus (choix de Julien du 22.11.2026 : les volumes du cadrage).
 */
export const SOURCES = {
  gmail_envoyes: { service: "gmail", mois: 12, max: 2000 },
  gmail_recus: { service: "gmail", mois: 3, max: 2000 },
  agenda: { service: "google_agenda", mois: 6, max: 5000 },
} as const;
export type GenreSource = keyof typeof SOURCES;

type MailBrut = { id: number; a_c: string; sujet_c: string; corps_c: string; source: string | null };

/**
 * L'extraction d'un lot de mails envoyés, sur les modèles maison (données brutes, gamme simple) : les personnes, le style,
 * quelques exemples. Puis, pour un mail lu chez Gmail, le corps est effacé (choix de Julien du 22.11.2026) : seuls restent ce
 * qui en est tiré, les exemples choisis et l'identifiant du mail chez Gmail. « reporte » : une panne ou un plafond, le lot
 * reste à lire.
 */
async function extraireEnvoyes(m: Magasin, lot: MailBrut[]): Promise<"fait" | "reporte"> {
  const textes = [];
  // Ce que le titulaire a écrit, sans ce qu'il cite : un mail piégé, cité dans une réponse, n'entre pas dans l'extraction.
  for (const x of lot) textes.push(`To: ${await m.d(x.a_c, "mails:a")}\nSubject: ${await m.d(x.sujet_c, "mails:sujet")}\n\n${sansCitations(await m.d(x.corps_c, "mails:corps"))}`);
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
  m.compter("ingestion_cout_micro", r.cout);
  m.compter(`route_${r.route}`);
  // Une extraction qui n'a pas pu se faire (une panne, un plafond) : le lot reste à lire, l'ingestion reprend plus tard.
  // Après trois échecs du même lot (un lot qui échoue toujours), il est passé, pour ne pas bloquer le reste.
  // Un plafond n'est pas un échec du lot : il ne compte pas. Le compteur est propre au lot (son premier mail).
  let saute = false;
  if (r.arret === "erreur") {
    const [lotEchoue, n] = (m.reglage("ingestion_echecs") ?? "").split(":");
    const echecs = r.motif === "plafond-maison" ? 0 : (lotEchoue === String(lot[0].id) ? Number(n) : 0) + 1;
    if (r.motif === "plafond-maison" || echecs < 3) {
      m.poser("ingestion_echecs", `${lot[0].id}:${echecs}`);
      m.compter("ingestion_reportee");
      return "reporte";
    }
    // Le lot est marqué lu sans rien en retenir (son extraction est vide).
    m.compter("ingestion_lot_saute");
    saute = true;
  }
  m.poser("ingestion_echecs", "");
  m.compter("ingestion_mails", lot.length);
  const source = lot[0].source ?? "ingestion";
  const texte = r.blocs.flatMap((b) => (b.type === "texte" ? [b.texte] : [])).join("");
  let extrait: { personnes?: { nom?: string; courriel?: string; lien?: string; tutoiement?: boolean }[]; style?: Record<string, unknown> } = {};
  try {
    extrait = JSON.parse(texte.slice(texte.indexOf("{"), texte.lastIndexOf("}") + 1));
  } catch {
    // Une extraction illisible : le lot est marqué lu, rien n'est retenu. La consolidation y reviendra.
  }
  const dejaLa = new Set((await m.connus()).map((c) => c.valeur.toLowerCase()));
  for (const p of Array.isArray(extrait.personnes) ? extrait.personnes : []) {
    if (!p.nom || typeof p.nom !== "string" || (p.courriel && dejaLa.has(String(p.courriel).toLowerCase())) || dejaLa.has(p.nom.toLowerCase())) continue;
    m.sql(
      "INSERT INTO personnes (nom_c, courriel_c, lien_c, tutoiement, source, confirme, cree_le) VALUES (?, ?, ?, ?, ?, 0, ?)",
      await m.c(p.nom.slice(0, 120), "personnes:nom"),
      p.courriel ? await m.c(String(p.courriel).slice(0, 320), "personnes:courriel") : null,
      typeof p.lien === "string" && p.lien ? await m.c(p.lien.slice(0, 80), "personnes:lien") : null,
      p.tutoiement ? 1 : 0,
      source,
      Date.now(),
    );
    dejaLa.add(p.nom.toLowerCase());
    if (p.courriel) dejaLa.add(String(p.courriel).toLowerCase());
  }
  const style = styleSur(extrait.style);
  // Le style tiré des mails de Gmail : celui du premier lot (les mails les plus récents) reste, la consolidation (C3.2)
  // le reprendra ; il remplace celui de la boîte d'exemple, jamais l'inverse.
  if (style)
    m.sql(
      "INSERT INTO styles (contexte, description_c, maj_le, source) VALUES ('mail', ?, ?, ?) ON CONFLICT(contexte) DO UPDATE SET description_c = excluded.description_c, maj_le = excluded.maj_le, source = excluded.source WHERE styles.source IS NULL OR styles.source = 'ingestion'",
      await m.c(style, "styles:description"),
      Date.now(),
      source,
    );
  // Des exemples bruts, seulement pour la boîte d'exemple : ceux de Gmail seront choisis et courts (C3.2), jamais trois
  // corps entiers par lot ; un lot sauté n'en laisse aucun.
  if (!lot[0].source && !saute)
    for (const x of lot.slice(0, 3))
      m.sql("INSERT INTO exemples (contexte, texte_c, source, cree_le) VALUES ('mail', ?, ?, ?)", await m.c(await m.d(x.corps_c, "mails:corps"), "exemples:texte"), source, Date.now());
  const vide = await m.c("", "mails:corps");
  for (const x of lot) {
    m.sql("UPDATE mails SET lu_par_ingestion = 1 WHERE id = ?", x.id);
    // Lu chez Gmail : le corps s'efface, l'original reste chez Gmail.
    if (x.source) m.sql("UPDATE mails SET corps_c = ? WHERE id = ?", vide, x.id);
  }
  return "fait";
}

/** Les traits de style qu'une extraction peut donner : des mots courts, sans adresse ni lien (un mail piégé n'y écrit pas de consigne). */
const TRAITS_STYLE = ["ouverture", "cloture", "longueur", "ton", "emoji"] as const;
function styleSur(style: unknown): string | null {
  if (!style || typeof style !== "object") return null;
  const traits: string[] = [];
  for (const k of TRAITS_STYLE) {
    const v = (style as Record<string, unknown>)[k];
    if (typeof v === "boolean") traits.push(`${k}: ${v}`);
    else if (typeof v === "string") {
      const t = v.replace(/\p{Cf}/gu, "").replace(/\s+/g, " ").trim();
      if (t && t.length <= 60 && !/@|https?:|www\.|:\/\/|[{}<>]/i.test(t)) traits.push(`${k}: ${t}`);
    }
  }
  return traits.length ? traits.join(", ") : null;
}

/**
 * Les corps des mails envoyés lus chez Gmail et pas encore extraits, effacés : la source s'arrête (plafond, arrêt, coupure)
 * avant leur extraction. Ils sont marqués lus ; rien n'en est tiré.
 */
export async function effacerEnAttente(m: Magasin): Promise<void> {
  const n = m.compte("SELECT COUNT(*) AS n FROM mails WHERE source = 'gmail_envoyes' AND lu_par_ingestion = 0");
  if (!n) return;
  m.sql("UPDATE mails SET corps_c = ?, lu_par_ingestion = 1 WHERE source = 'gmail_envoyes' AND lu_par_ingestion = 0", await m.c("", "mails:corps"));
  m.compter("ingestion_corps_effaces", n);
}

/** Un lot d'ingestion de la boîte d'exemple (connecteur demo) : 20 mails envoyés. */
export async function lotIngestion(m: Magasin, fournisseur: string): Promise<void> {
  const lot = m.sql<MailBrut>(
    "SELECT id, a_c, sujet_c, corps_c, source FROM mails WHERE sens = 'envoye' AND lu_par_ingestion = 0 AND source IS NULL ORDER BY le LIMIT ?",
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
  if ((await extraireEnvoyes(m, lot)) === "reporte") {
    await m.planifier("ingestion", Date.now() + 6 * 3600_000, { fournisseur });
    return;
  }
  await m.planifier("ingestion", Date.now() + 1000, { fournisseur });
}

const AN_MOIS_JOUR = (t: number) => new Date(t).toISOString().slice(0, 10).replace(/-/g, "/");

/**
 * Un lot d'une source choisie par le titulaire (lot C3.1), mené par les alarmes : lire chez Google par le relais, garder
 * chiffré, extraire, effacer les corps. Reprend au même point après une panne (la page suivante et la période sont gardées),
 * s'arrête au plafond d'ingestion, à la fin de la période ou au nombre de mails au plus, et quand l'autorisation n'existe plus.
 */
export async function lotSource(m: Magasin, genre: GenreSource): Promise<void> {
  const s = m.sql<{ etat: string; page: string | null; lus: number; depuis: number; jusqua: number }>("SELECT etat, page, lus, depuis, jusqua FROM sources WHERE genre = ?", genre)[0];
  if (!s || s.etat !== "en_cours") return;
  const plus_tard = (ms: number, coupee = false) => m.planifier("source", Date.now() + ms, { genre, ...(coupee ? { coupee: 1 } : {}) });
  const etat = (e: string) => m.sql("UPDATE sources SET etat = ?, maj_le = ? WHERE genre = ?", e, Date.now(), genre);
  // Coupé par MEGGA : mis de côté, marqué, repris à la relance ; rien d'attendu ne garde son corps entre-temps.
  if (m.reglage("coupe_megga") === "1") {
    await effacerEnAttente(m);
    return plus_tard(365 * 86_400_000, true);
  }
  // Seule l'extraction des mails envoyés coûte : les reçus et l'agenda ne passent par aucun modèle.
  const payante = genre === "gmail_envoyes";
  if (payante && m.compte("SELECT COALESCE(SUM(valeur), 0) AS n FROM compteurs WHERE nom = 'ingestion_cout_micro'") >= PLAFOND_INGESTION_MICRO) {
    await effacerEnAttente(m);
    etat("plafond");
    return;
  }
  if (payante && m.depenseDuJour().atteint) return plus_tard(6 * 3600_000);

  // D'abord les mails envoyés déjà lus et pas encore extraits (une extraction reportée) : jamais deux lectures pour un lot.
  if (payante) {
    const enAttente = m.sql<MailBrut>(
      "SELECT id, a_c, sujet_c, corps_c, source FROM mails WHERE source = ? AND lu_par_ingestion = 0 ORDER BY le DESC LIMIT ?",
      genre,
      LOT_INGESTION,
    );
    if (enAttente.length) {
      if ((await extraireEnvoyes(m, enAttente)) === "reporte") return plus_tard(6 * 3600_000);
      return plus_tard(1000);
    }
  }
  // La lecture finie (page vide) et plus rien à extraire : la source est finie.
  if (s.page === "") {
    etat("finie");
    return;
  }

  // Le service n'est plus couvert (un accès décoché chez Google, le compte à rebrancher) : rien ne se lit plus.
  const couvert = async () => (servicesDe(await jetonsGoogle(m)) as string[]).includes(SOURCES[genre].service);
  if (!(await couvert())) {
    etat("a_rebrancher");
    return;
  }
  let acces: string | null;
  try {
    acces = await accesGoogle(m);
  } catch {
    m.compter("google_en_panne");
    return plus_tard(3600_000);
  }
  if (!acces || !(await couvert())) {
    etat("a_rebrancher");
    return;
  }
  const max = SOURCES[genre].max;
  try {
    if (genre === "agenda") {
      const r = await m.env.RELAIS.lotAgenda({ acces, depuis: new Date(s.depuis).toISOString(), jusqua: new Date(s.jusqua).toISOString(), ...(s.page ? { page: s.page } : {}) });
      for (const e of r.evenements) {
        if (m.sql("SELECT 1 FROM evenements WHERE externe = ?", e.id).length) continue;
        m.sql(
          "INSERT INTO evenements (titre_c, debut, fin, avec_c, cree_le, externe, source) VALUES (?, ?, ?, ?, ?, ?, ?)",
          await m.c(e.titre, "evenements:titre"),
          e.debut,
          e.fin,
          e.avec.length ? await m.c(JSON.stringify(e.avec), "evenements:avec") : null,
          Date.now(),
          e.id,
          genre,
        );
      }
      const lus = s.lus + r.evenements.length;
      const fin = !r.suivante || lus >= max;
      m.sql("UPDATE sources SET page = ?, lus = ?, estimation = ?, maj_le = ? WHERE genre = ?", fin ? "" : r.suivante, lus, lus, Date.now(), genre);
      await plus_tard(1000);
      return;
    }
    // Les reçus : tout ce qui n'est pas envoyé (archivés compris), sans les discussions ni les brouillons.
    const recherche = payante ? `in:sent after:${AN_MOIS_JOUR(s.depuis)}` : `-in:sent -in:chats -in:drafts after:${AN_MOIS_JOUR(s.depuis)}`;
    const r = await m.env.RELAIS.lotGmail({ acces, recherche, nombre: Math.min(LOT_INGESTION, max - s.lus), corps: payante, ...(s.page ? { page: s.page } : {}) });
    for (const x of r.mails) {
      if (m.sql("SELECT 1 FROM mails WHERE externe = ?", x.id).length) continue;
      // Un mail reçu arrive sans corps (son extraction viendra en C3.2, en le relisant chez Gmail) ; un mail envoyé garde le
      // sien jusqu'à son extraction, au tour suivant. Ni l'un ni l'autre n'entre dans la boîte du clone (source non nulle).
      m.sql(
        "INSERT INTO mails (sens, de_c, a_c, sujet_c, corps_c, le, lu, lu_par_ingestion, externe, fil, source) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)",
        payante ? "envoye" : "recu",
        await m.c(x.de, "mails:de"),
        await m.c(x.a, "mails:a"),
        await m.c(x.sujet, "mails:sujet"),
        await m.c(payante ? x.corps : "", "mails:corps"),
        x.date,
        payante ? 0 : 1,
        x.id,
        x.fil,
        genre,
      );
    }
    const lus = s.lus + r.mails.length;
    // La lecture finie : la page vide le dit (null : pas encore commencée). Les mails envoyés de ce lot s'extraient au tour
    // suivant, au début de cette fonction, qui marque ensuite la source finie.
    const fin = !r.suivante || lus >= max;
    m.sql("UPDATE sources SET page = ?, lus = ?, estimation = ?, maj_le = ? WHERE genre = ?", fin ? "" : r.suivante, lus, fin ? lus : Math.min(max, Math.max(lus, r.estimation)), Date.now(), genre);
    await plus_tard(1000);
  } catch (x) {
    // Google en panne, ou l'accès refusé : la page n'a pas bougé, on reprend plus tard.
    m.compter("google_en_panne");
    console.log(JSON.stringify({ instance: "source-en-panne", genre, erreur: x instanceof Error ? x.name : "inconnue" }));
    await plus_tard(3600_000);
  }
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
