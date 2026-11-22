// L'extraction d'un lot de mails (lot C3.2, docs/clone-agent/04, « Comment on le remplit ») : sur les modèles maison, une
// sortie structurée, contrôlée ici avant toute écriture, chaque élément avec le mail d'où il vient et sa certitude. Puis le
// corps des mails lus chez Gmail s'efface (choix de Julien du 22.11.2026).

import { classer, contientA } from "../../passerelle/src/classes";
import { compteGoogle } from "./comptes";
import { EXTRACTION, EXTRACTION_RECUS } from "./identite";
import { sansCitations } from "./lectures";
import type { Magasin } from "./magasin";
import { texteDe } from "./moteur";
import { contientSecret } from "./secrets";

export type MailBrut = { id: number; de_c: string; a_c: string; sujet_c: string; corps_c: string; source: string | null; le: number };

/** La certitude d'un élément déduit, selon le nombre de mails qui le disent : 0,3 pour un seul, 0,9 au plus (jamais celle d'un fait dit). */
export const certitudeDe = (vu: number) => Math.min(0.9, Math.round((1 - 0.7 ** Math.max(1, vu)) * 100) / 100);

/** Une forme comparable : minuscules, sans accents, espaces simples. */
export const normal = (t: string) =>
  t
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

/** Une valeur courte sur une ligne, ou null si elle est vide, trop longue ou porte un secret. */
function court(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const t = v.replace(/\p{Cf}/gu, "").replace(/\s+/g, " ").trim();
  if (!t || t.length > max || contientSecret(t)) return null;
  return t;
}

const COURRIEL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
const LIENS = ["client", "supplier", "family", "friend", "colleague", "other", "fournisseur", "famille", "ami", "collegue", "collègue", "autre"];
const REGISTRES = ["pro", "proche"] as const;

/** Les traits de style qu'une extraction peut donner : des mots courts, sans adresse ni lien (un mail piégé n'y écrit pas de consigne). */
const TRAITS_STYLE = ["ouverture", "cloture", "longueur", "ton", "emoji"] as const;
export function styleSur(style: unknown): string | null {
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

/** La qualité d'un exemple : les passages d'une longueur moyenne (autour de 250 signes) montrent le mieux le style. */
const qualiteDe = (t: string) => Math.max(0, Math.round((1 - Math.abs(t.length - 250) / 600) * 100) / 100);

type Lu = { mail: MailBrut; n: number; de: string; a: string; sujet: string; texte: string; classe: string };

/**
 * Extraire un lot : les mails envoyés (personnes, faits, styles, exemples, décisions) ou reçus (qui écrit, les services
 * utilisés, ce qui attend une réponse). « reporte » : une panne ou un plafond, le lot reste à lire.
 */
export async function extraireLot(m: Magasin, lot: MailBrut[], recus: boolean): Promise<"fait" | "reporte"> {
  const lus: Lu[] = [];
  for (const [i, x] of lot.entries()) {
    const sujet = await m.d(x.sujet_c, "mails:sujet");
    // Sans ce qui est cité : un mail piégé, cité dans une réponse, n'entre pas dans l'extraction.
    const texte = sansCitations(await m.d(x.corps_c, "mails:corps"));
    // La classe du mail (docs/clone-agent/12) : un mail de classe A ne donne ni exemple ni décision, et ses faits sont sensibles.
    const classe = classer([sujet, texte], true).classe;
    lus.push({ mail: x, n: i + 1, de: await m.d(x.de_c, "mails:de"), a: await m.d(x.a_c, "mails:a"), sujet, texte, classe });
  }
  const r = await m.env.PASSERELLE.generer({
    titulaire: m.titulaire,
    tache: `ingestion-${crypto.randomUUID()}`,
    gamme: "simple",
    niveau: "strict",
    langue: m.config().langue,
    lecture: true,
    systeme: recus ? EXTRACTION_RECUS : EXTRACTION,
    outils: [],
    nouveaux: [texteDe(lus.map((l) => `[${l.n}] ${recus ? `From: ${l.de}` : `To: ${l.a}`}\nSubject: ${l.sujet}\n\n${l.texte}`).join("\n\n---\n\n"))],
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
    m.compter("ingestion_lot_saute");
    saute = true;
  }
  m.poser("ingestion_echecs", "");
  m.compter("ingestion_mails", lot.length);
  const source = lot[0].source ?? "ingestion";
  const texte = r.blocs.flatMap((b) => (b.type === "texte" ? [b.texte] : [])).join("");
  let e: Record<string, unknown> = {};
  try {
    e = JSON.parse(texte.slice(texte.indexOf("{"), texte.lastIndexOf("}") + 1));
  } catch {
    // Une extraction illisible : le lot est marqué lu, rien n'est retenu. La consolidation y reviendra.
  }
  if (!saute) {
    const parNumero = new Map(lus.map((l) => [l.n, l]));
    const mailDe = (v: unknown) => (typeof v === "number" ? parNumero.get(v) : undefined);
    const liste = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]).filter((x) => x && typeof x === "object") : []);
    // Le titulaire lui-même n'est jamais une personne : son adresse d'inscription et celle du compte Google.
    const moi = new Set([normal(await m.courriel()), normal((await compteGoogle(m))?.jetons.courriel ?? "")].filter(Boolean));
    const ix = await index(m);

    for (const p of liste(e.personnes)) {
      const mails = (Array.isArray(p.mails) ? p.mails : []).map(mailDe).filter((l): l is Lu => !!l);
      await noterPersonne(m, ix, p, source, mails[0]?.mail.id ?? null, Math.max(1, mails.length), recus, moi);
    }
    if (!recus) {
      for (const f of liste(e.faits)) {
        const l = mailDe(f.mail);
        const attribut = court(f.attribut, 60);
        const valeur = court(f.valeur, 200);
        if (!l || !attribut || !valeur) continue;
        await noterFait(m, ix, attribut, valeur, source, l.mail.id, l.classe === "A" || contientA(`${attribut} ${valeur}`));
      }
      for (const st of liste(e.styles)) {
        const langue = typeof st.langue === "string" && /^[a-z]{2}$/.test(st.langue) ? st.langue : null;
        const registre = REGISTRES.find((x) => x === st.registre);
        const description = styleSur(st);
        if (!langue || !registre || !description) continue;
        // Le style tiré des mails de Gmail : celui du premier lot (les mails les plus récents) reste, la consolidation le
        // reprendra ; il remplace celui de la boîte d'exemple, jamais l'inverse.
        m.sql(
          "INSERT INTO styles (contexte, description_c, maj_le, source) VALUES (?, ?, ?, ?) ON CONFLICT(contexte) DO UPDATE SET description_c = excluded.description_c, maj_le = excluded.maj_le, source = excluded.source WHERE styles.source IS NULL OR styles.source = 'ingestion'",
          `mail:${langue}:${registre}`,
          await m.c(description, "styles:description"),
          Date.now(),
          source,
        );
      }
      // Les exemples : deux par lot au plus, des passages que le titulaire a écrits lui-même (trouvés tels quels dans son mail,
      // sans ce qu'il cite), jamais d'un mail de classe A.
      let exemples = 0;
      for (const x of liste(e.exemples)) {
        const l = mailDe(x.mail);
        const t = typeof x.texte === "string" ? x.texte.replace(/\s+/g, " ").trim() : "";
        const registre = REGISTRES.find((r) => r === x.registre) ?? "pro";
        if (exemples >= 2 || !l || !lot[0].source || l.classe === "A" || t.length < 20 || t.length > 600 || contientA(t) || contientSecret(t)) continue;
        if (!l.texte.replace(/\s+/g, " ").includes(t)) continue;
        m.sql(
          "INSERT INTO exemples (contexte, texte_c, source, cree_le, ref, qualite) VALUES (?, ?, ?, ?, ?, ?)",
          `mail:${registre}`,
          await m.c(t, "exemples:texte"),
          source,
          Date.now(),
          l.mail.id,
          qualiteDe(t),
        );
        exemples++;
        m.compter("ingestion_exemples");
      }
      for (const d of liste(e.decisions)) {
        const l = mailDe(d.mail);
        const situation = court(d.situation, 200);
        const choix = court(d.choix, 200);
        const raison = d.raison ? court(d.raison, 200) : null;
        if (!l || l.classe === "A" || !situation || !choix || contientA(`${situation} ${choix} ${raison ?? ""}`)) continue;
        await noterDecision(m, ix, situation, choix, raison, source, l.mail.id);
      }
    } else {
      for (const s of liste(e.services)) {
        const l = mailDe(s.mail);
        const nom = court(s.nom, 60);
        if (!l || !nom || /@|https?:|www\.|[{}<>]/i.test(nom)) continue;
        await noterFait(m, ix, "service utilisé", nom, source, l.mail.id, l.classe === "A");
      }
      // Ce qui attend une réponse : un mail reçu ces trente derniers jours (le premier service, C3.4, s'en sert).
      for (const n of Array.isArray(e.attente) ? e.attente : []) {
        const l = mailDe(n);
        if (l && l.mail.le > Date.now() - 30 * 86_400_000) m.sql("UPDATE mails SET attend = 1 WHERE id = ?", l.mail.id);
      }
    }
  }
  // Les exemples bruts de la boîte d'exemple (le prototype), comme avant.
  if (!lot[0].source && !saute && !recus)
    for (const x of lot.slice(0, 3))
      m.sql("INSERT INTO exemples (contexte, texte_c, source, cree_le) VALUES ('mail', ?, ?, ?)", await m.c(await m.d(x.corps_c, "mails:corps"), "exemples:texte"), source, Date.now());
  const vide = await m.c("", "mails:corps");
  for (const l of lus) {
    m.sql("UPDATE mails SET lu_par_ingestion = 1, classe = ? WHERE id = ?", l.classe, l.mail.id);
    // Lu chez Gmail : le corps s'efface, l'original reste chez Gmail.
    if (l.mail.source) m.sql("UPDATE mails SET corps_c = ? WHERE id = ?", vide, l.mail.id);
  }
  return "fait";
}

/** Ce qui est déjà noté, déchiffré une fois par lot (et non à chaque élément) : sa forme comparable. */
type Index = {
  personnes: { id: number; nom: string; courriel: string | null; confirme: boolean; vu: number }[];
  faits: { id: number; attribut: string; valeur: string; confirme: boolean; vu: number }[];
  decisions: { id: number; cle: string; vu: number }[];
};

async function index(m: Magasin): Promise<Index> {
  const ix: Index = { personnes: [], faits: [], decisions: [] };
  for (const x of m.sql<{ id: number; nom_c: string; courriel_c: string | null; confirme: number; vu: number }>("SELECT id, nom_c, courriel_c, confirme, vu FROM personnes"))
    ix.personnes.push({ id: x.id, nom: normal(await m.d(x.nom_c, "personnes:nom")), courriel: x.courriel_c ? normal(await m.d(x.courriel_c, "personnes:courriel")) : null, confirme: !!x.confirme, vu: x.vu });
  for (const f of m.sql<{ id: number; attribut_c: string; valeur_c: string; confirme: number; vu: number }>("SELECT id, attribut_c, valeur_c, confirme, vu FROM faits"))
    ix.faits.push({ id: f.id, attribut: normal(await m.d(f.attribut_c, "faits:attribut")), valeur: normal(await m.d(f.valeur_c, "faits:valeur")), confirme: !!f.confirme, vu: f.vu });
  for (const d of m.sql<{ id: number; situation_c: string; choix_c: string; vu: number }>("SELECT id, situation_c, choix_c, vu FROM decisions"))
    ix.decisions.push({ id: d.id, cle: `${normal(await m.d(d.situation_c, "decisions:situation"))}|${normal(await m.d(d.choix_c, "decisions:choix"))}`, vu: d.vu });
  return ix;
}

/**
 * Une personne lue : déjà connue (même adresse, sinon même nom), elle est vue une fois de plus ; confirmée par le titulaire,
 * rien ne change. Jamais le titulaire lui-même.
 */
async function noterPersonne(m: Magasin, ix: Index, p: Record<string, unknown>, source: string, ref: number | null, vu: number, recus: boolean, moi: Set<string>): Promise<void> {
  const nom = court(p.nom, 120);
  const courriel = typeof p.courriel === "string" && COURRIEL.test(p.courriel.trim()) && p.courriel.length <= 320 ? p.courriel.trim() : null;
  if (!nom || nom.includes("@") || (courriel && moi.has(normal(courriel)))) return;
  const lien = !recus && typeof p.lien === "string" && LIENS.includes(normal(p.lien)) ? normal(p.lien) : null;
  const x = ix.personnes.find((y) => (courriel && y.courriel ? y.courriel === normal(courriel) : y.nom === normal(nom)));
  if (x) {
    if (!x.confirme) {
      x.vu += vu;
      m.sql(
        "UPDATE personnes SET vu = ?, certitude = ?, lien_c = COALESCE(lien_c, ?), courriel_c = COALESCE(courriel_c, ?) WHERE id = ?",
        x.vu,
        certitudeDe(x.vu),
        lien ? await m.c(lien, "personnes:lien") : null,
        courriel ? await m.c(courriel, "personnes:courriel") : null,
        x.id,
      );
      if (courriel && !x.courriel) x.courriel = normal(courriel);
    }
    return;
  }
  m.sql(
    "INSERT INTO personnes (nom_c, courriel_c, lien_c, tutoiement, source, confirme, cree_le, vu, certitude) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)",
    await m.c(nom, "personnes:nom"),
    courriel ? await m.c(courriel, "personnes:courriel") : null,
    lien ? await m.c(lien, "personnes:lien") : null,
    !recus && p.tutoiement === true ? 1 : 0,
    source,
    Date.now(),
    vu,
    certitudeDe(vu),
  );
  ix.personnes.push({ id: m.dernier(), nom: normal(nom), courriel: courriel ? normal(courriel) : null, confirme: false, vu });
  m.compter("ingestion_personnes");
}

/**
 * Un fait lu : le même, déjà noté, est vu une fois de plus ; s'il contredit ce que le titulaire a dit ou confirmé, il ne
 * l'écrase jamais : il est gardé à part (jamais utilisé, n'étant pas confirmé) et devient une question.
 */
async function noterFait(m: Magasin, ix: Index, attribut: string, valeur: string, source: string, ref: number, sensible: boolean): Promise<void> {
  const a = normal(attribut);
  const v = normal(valeur);
  const meme = ix.faits.find((f) => f.attribut === a && f.valeur === v);
  if (meme) {
    if (!meme.confirme) {
      meme.vu++;
      m.sql("UPDATE faits SET vu = ?, certitude = ? WHERE id = ?", meme.vu, certitudeDe(meme.vu), meme.id);
    }
    return;
  }
  // « service utilisé » a plusieurs valeurs : il ne contredit rien.
  const contredit = a === "service utilise" ? undefined : ix.faits.find((f) => f.attribut === a && f.confirme);
  m.sql(
    "INSERT INTO faits (attribut_c, valeur_c, source, certitude, confirme, sensible, cree_le, ref, vu) VALUES (?, ?, ?, ?, 0, ?, ?, ?, 1)",
    await m.c(attribut, "faits:attribut"),
    await m.c(valeur, "faits:valeur"),
    source,
    certitudeDe(1),
    sensible ? 1 : 0,
    Date.now(),
    ref,
  );
  const id = m.dernier();
  ix.faits.push({ id, attribut: a, valeur: v, confirme: false, vu: 1 });
  m.compter("ingestion_faits");
  if (contredit && !sensible) {
    const avant = m.sql<{ valeur_c: string }>("SELECT valeur_c FROM faits WHERE id = ?", contredit.id)[0];
    const texte = `Vous m'avez dit « ${attribut} : ${await m.d(avant.valeur_c, "faits:valeur")} », un mail dit « ${valeur} ». Le mail a raison ?`;
    m.sql("INSERT OR IGNORE INTO questions (genre, ref, autre, texte_c, source, cree_le) VALUES ('conflit', ?, ?, ?, ?, ?)", id, contredit.id, await m.c(texte, "questions:texte"), source, Date.now());
    m.compter("questions_conflit");
  }
}

/** Une décision type : la même (situation et choix), déjà notée, est vue une fois de plus. */
async function noterDecision(m: Magasin, ix: Index, situation: string, choix: string, raison: string | null, source: string, ref: number): Promise<void> {
  const cle = `${normal(situation)}|${normal(choix)}`;
  const meme = ix.decisions.find((d) => d.cle === cle);
  if (meme) {
    meme.vu++;
    m.sql("UPDATE decisions SET vu = ?, certitude = ? WHERE id = ?", meme.vu, certitudeDe(meme.vu), meme.id);
    return;
  }
  m.sql(
    "INSERT INTO decisions (domaine, situation_c, choix_c, raison_c, source, ref, vu, certitude, cree_le) VALUES ('mails', ?, ?, ?, ?, ?, 1, ?, ?)",
    await m.c(situation, "decisions:situation"),
    await m.c(choix, "decisions:choix"),
    raison ? await m.c(raison, "decisions:raison") : null,
    source,
    ref,
    certitudeDe(1),
    Date.now(),
  );
  ix.decisions.push({ id: m.dernier(), cle, vu: 1 });
  m.compter("ingestion_decisions");
}
