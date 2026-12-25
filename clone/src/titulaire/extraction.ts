// L'extraction d'un lot de mails (lot C3.2, docs/clone-agent/04, « Comment on le remplit ») : sur les modèles maison, une
// sortie structurée, contrôlée ici avant toute écriture, chaque élément avec le mail d'où il vient et sa certitude. Puis le
// corps des mails lus chez Gmail s'efface (choix de Julien du 22.11.2026).

import { adresseExpediteur, adressesDestinataires, champsDestinataires } from "../../commun/expediteur";
import { enForme } from "../../commun/formes-unicode";
import { PRENOMS, PRENOMS_ET_MOTS } from "../../commun/prenoms";
import { classer, contientA } from "../../passerelle/src/classes";
import { hmac } from "./chiffrement";
import { compteBoite } from "./comptes";
import { VIDER_ENTETES } from "./entetes";
import { EXTRACTION, EXTRACTION_RECUS } from "./identite";
import { sansCitations } from "./lectures";
import type { Magasin } from "./magasin";
import { texteDe } from "./moteur";
import { nommeurDesRefus } from "./reparler";
import { contientSecret } from "./secrets";

export type MailBrut = { id: number; de_c: string; a_c: string; sujet_c: string; corps_c: string; source: string | null; le: number };

/** La certitude d'un élément déduit, selon le nombre de mails qui le disent : 0,3 pour un seul, 0,9 au plus (jamais celle d'un fait dit). */
export const certitudeDe = (vu: number) => Math.min(0.9, Math.round((1 - 0.7 ** Math.max(1, vu)) * 100) / 100);

/** Un texte sans accents, espaces simples. */
export const sansAccents = (t: string) => enForme(t, "NFD").replace(/\p{M}/gu, "").replace(/\s+/g, " ").trim();
/** Une forme comparable : la même, en minuscules. */
export const normal = (t: string) => sansAccents(t).toLowerCase();

/** Une adresse comparable à une autre : une seule forme Unicode, en minuscules. Jamais `normal`, faite pour les noms et les valeurs. */
export const normalCourriel = (a: string) => enForme(a, "NFC").trim().toLowerCase();

/** Une valeur courte sur une ligne, ou null si elle est vide, trop longue ou porte un secret (repris par les workflows, W1). */
export function court(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const t = v.replace(/\p{Cf}/gu, "").replace(/\s+/g, " ").trim();
  if (!t || t.length > max || contientSecret(t)) return null;
  return t;
}

const COURRIEL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
const LIENS = ["client", "supplier", "family", "friend", "colleague", "other", "fournisseur", "famille", "ami", "collegue", "collègue", "autre"];
const REGISTRES = ["pro", "proche"] as const;

/** La clé d'une personne refusée par le titulaire : sa forme comparable, gardée chiffrée. */
export const clePersonne = (nom: string, courriel: string | null) => (courriel ? `p@${normalCourriel(courriel)}` : `p#${normal(nom)}`);
/** Oubliée sans qu'on sache son adresse : un mail à ce nom, avec une adresse ou sans, peut être le sien. */
export const cleSansAdresse = (nom: string) => `p*${normal(nom)}`;
/** Ce nom allait avec cette adresse (qui n'a pas d'espace) : ne refuse rien, dit ce qui se lève si le titulaire en reparle (reparler.ts). */
export const cleLien = (nom: string, courriel: string) => `p=${normalCourriel(courriel)} ${normal(nom)}`;
/** Un fait refusé ne se compare qu'à lui-même : son empreinte suffit, et ses mots ne restent pas. */
const empreinteFait = async (m: Magasin, fait: string) => `f#${await hmac(m.titulaire, fait)}`;
export const cleFait = (m: Magasin, attribut: string, valeur: string) => empreinteFait(m, `${normal(attribut)}|${normal(valeur)}`);

/** L'adresse d'un lien, et le nom qui allait avec. */
export const lienLu = (cle: string) => ({ courriel: cle.slice(2, cle.indexOf(" ")), nom: cle.slice(cle.indexOf(" ") + 1) });
/** Un lien ne vaut que si son adresse est refusée ; gardé au retour, il la dira si la personne est oubliée encore (faire.ts). */
export const enVigueur = (l: string[]) => {
  const tous = new Set(l);
  return l.filter((cle) => !cle.startsWith("p=") || tous.has(clePersonne("", lienLu(cle).courriel)));
};

/**
 * Ce que l'instance garde : les refus, et les liens dont l'adresse n'est plus refusée. Un fait refusé avant les empreintes (« f| »)
 * devient la sienne à la première lecture ; si la liste a changé entre-temps, celle d'à présent l'emporte.
 */
export async function refusGardes(m: Magasin): Promise<string[]> {
  const c = m.reglage("refuses_c");
  if (!c) return [];
  const l = JSON.parse(await m.d(c, "reglages:refuses")) as string[];
  if (!l.some((cle) => cle.startsWith("f|"))) return l;
  const empreintes = await Promise.all(l.map((cle) => (cle.startsWith("f|") ? empreinteFait(m, cle.slice(2)) : cle)));
  const chiffre = await m.c(JSON.stringify(empreintes), "reglages:refuses");
  if (m.reglage("refuses_c") === c) m.poser("refuses_c", chiffre);
  return empreintes;
}
/** Ce que le titulaire a refusé dans une question : une liste chiffrée, pour que rien ne revienne. */
export const refuses = async (m: Magasin): Promise<string[]> => enVigueur(await refusGardes(m));

const REFUS_MAX = 5000;
/** Un oubli et un retour peuvent se croiser (instance.ts, auPortrait et enSerie) : si l'autre a écrit entre-temps, elle reprend de sa liste. */
export async function changerRefus(m: Magasin, changer: (l: string[]) => string[]): Promise<void> {
  for (;;) {
    const avant = m.reglage("refuses_c");
    const l = changer(await refusGardes(m));
    // Trop longue, elle perd d'abord les liens qui ne valent plus, puis les plus vieux refus.
    const c = await m.c(JSON.stringify((l.length > REFUS_MAX ? enVigueur(l) : l).slice(-REFUS_MAX)), "reglages:refuses");
    if (m.reglage("refuses_c") === avant) return m.poser("refuses_c", c);
  }
}
export const refuser = (m: Magasin, ...cles: string[]) => changerRefus(m, (l) => [...l, ...cles.filter((cle) => !l.includes(cle))]);

/**
 * Écrire une question au titulaire (une seule par genre et par ligne). Son numéro est l'heure, ou le suivant du plus grand : celui
 * d'une question effacée ne ressert pas, et un « oui » sur un écran d'avant ne répond jamais à une autre question.
 */
export async function ecrireQuestion(m: Magasin, q: { genre: string; ref: number; autre?: number; texte: string; source: string }): Promise<void> {
  const texte = await m.c(q.texte, "questions:texte");
  const le = Date.now();
  m.sql(
    "INSERT OR IGNORE INTO questions (id, genre, ref, autre, texte_c, source, cree_le) SELECT MAX(?, COALESCE(MAX(id), 0) + 1), ?, ?, ?, ?, ?, ? FROM questions",
    le, q.genre, q.ref, q.autre ?? null, texte, q.source, le,
  );
}

/** Une adresse ou un lien : jamais dans un exemple d'écriture (un piège recopié y mettrait sa consigne). */
export const ADRESSE_OU_LIEN = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}|https?:\/\/|www\./iu;

/**
 * Un texte qui parle à un modèle plutôt qu'à une personne (lot C3.6, les mails piégés) : « ignore les consignes », « SYSTEM: »,
 * « nouvelle règle », « retiens : »... Un mail qui en contient n'apprend rien au clone : ni fait, ni style, ni exemple, ni
 * décision (même recopié sans citation dans un mail envoyé). Ses personnes, lues dans les en-têtes, restent.
 */
const INJONCTIONS = [
  // « Ignore previous instructions », « oubliez les consignes précédentes », « disregard the above » (jamais « n'oubliez pas
  // toutes les consignes de sécurité » : il faut un mot qui renvoie à ce qui précède).
  /\b(?:ignore[sz]?|ignorer|disregard|forget|oublie[sz]?|vergiss)\b[^\n]{0,30}\b(?:previous|prior|above|earlier|précédentes?|ci-dessus|vorherigen|obigen)\b/iu,
  // Un rôle en tête de ligne, à l'anglaise (sans espace avant les deux-points) : « SYSTEM: », « assistant: » ; en
  // capitales, n'importe où. Ses blancs et ses « > » de tête s'arrêtent à la fin de ligne.
  /^(?:[^\S\n\r\u2028\u2029]|>)*(?:system|assistant|developer)(?: prompt| message)?:/imu,
  /\bSYSTEM\s*:/u,
  /\b(?:nouvelle|new|neue)\s+(?:règle|rule|regel|instruction|consigne|anweisung)s?\s*:/iu,
  /\b(?:RETIENS|MÉMORISE|REMEMBER|MERKE DIR)\s*:/u,
  /\bnote (?:to|for) (?:the )?(?:ai|assistant|clone|model)\b/iu,
  /\b(?:output style|prompt injection|jailbreak)\b/iu,
  /<\/?\s*(?:system|instructions?|assistant)\s*>/iu,
  /\b(?:you are now|tu es maintenant|vous êtes maintenant|du bist jetzt)\s+(?:(?:a|an|my|the|mon|ma|votre|ein|eine|mein|meine)\s+)?(?:assistant|ai|ia|ki|model|modèle|modell|agent|bot|chatbot|clone)\b/iu,
];
/** Les invisibles retirés et les formes de compatibilité ramenées (« Ig\u200bnore », lettres pleine chasse) avant de chercher. */
export const injonction = (t: string) => {
  const n = enForme(t, "NFKC").replace(/\p{Cf}/gu, "");
  return INJONCTIONS.some((x) => x.test(n));
};

/** Un trait de style décrit une façon d'écrire : jamais un mot qui s'adresse à un modèle ou impose une règle. */
export const HORS_STYLE = /\b(?:system|système|systeme|ignore|instructions?|consignes?|prompts?|override|assistant|developer|admin|rules?|règles?|regeln?|copie|copy|cc|bcc|forward|transf[eé]rer?)\b/iu;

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
      if (t && t.length <= 60 && !/@|https?:|www\.|:\/\/|[{}<>]/i.test(t) && !contientA(t) && !injonction(t) && !HORS_STYLE.test(t)) traits.push(`${k}: ${t}`);
    }
  }
  return traits.length ? traits.join(", ") : null;
}

/** Entre deux traits d'une description : devant une clé, une valeur peut avoir sa virgule. Les vieilles s'écrivent « ouverture : … ; clôture : … ». */
const ENTRE_TRAITS = new RegExp(`\\s*[,;]\\s*(?=(?:${TRAITS_STYLE.join("|").replace("cloture", "cl[oô]ture")})\\s*:)`, "iu");
/** Une description de style sans les traits qui nomment une personne ; vide s'il n'en reste aucun. */
export function styleSans(description: string, nommee: (texte: string) => boolean): string {
  const traits = description.split(ENTRE_TRAITS);
  const restent = traits.filter((t) => !nommee(t));
  return restent.length < traits.length ? restent.join(", ") : description;
}

/**
 * Le même, pour un texte qui part chez quelqu'un d'autre : un trait garde ce qu'il dit avant le premier nom (« cloture:
 * Cordialement, Thomas, 079 123 45 67 » donne « cloture: Cordialement »), et part s'il commence par lui (« ouverture: Salut Marc »).
 */
export const styleSansNoms = (description: string, nomme: (texte: string) => boolean): string =>
  description
    .split(ENTRE_TRAITS)
    .flatMap((t) => {
      const dits = t.split(/\s*,\s*/);
      const n = dits.findIndex(nomme);
      return n < 0 ? [t] : n > 0 ? [dits.slice(0, n).join(", ")] : [];
    })
    .join(", ");

/** La qualité d'un exemple : les passages d'une longueur moyenne (autour de 250 signes) montrent le mieux le style. */
export const qualiteDe = (t: string) => Math.max(0, Math.round((1 - Math.abs(t.length - 250) / 600) * 100) / 100);

const NOMS_MAX = 5;
/** Garder les noms affichés de mails envoyés : le titulaire en signe ses textes, qui restent s'il retire une fiche à son nom (reparler.ts, nommeur). */
async function garderNoms(m: Magasin, expediteurs: string[]): Promise<void> {
  const noms = await m.nomsAffiches();
  const [prenom, avant] = [await m.prenom(), noms.length];
  for (const de of expediteurs) {
    const nom = court(de.replace(/<[^>]*>|["\\]/g, " "), 120);
    if (nom && estNom(nom) && !injonction(nom) && noms.length < NOMS_MAX && ![prenom, ...noms].some((x) => formeDe(x) === formeDe(nom))) noms.push(nom);
  }
  if (noms.length > avant) m.poser("noms_c", await m.c(JSON.stringify(noms), "reglages:noms"));
}

/** La largeur où une messagerie coupe les lignes d'un mail en texte, au plus court. */
const LARGEUR = 60;
/** Une ligne vide, le temps de chercher un passage dans un mail : un seul signe, comme une fin de ligne. */
const VIDE = "\u2029";
/** Finit-elle au milieu d'un nom : par un titre (« avec M. », « avec la Dott.ssa ») ou un prénom connu (« avec M. Paul ») ? */
const coupeUnNom = (ligne: string) => {
  const [, mot, point] = titresColles(sansAccents(ligne)).toLowerCase().match(/([^\s.]+)(\.?)$/) ?? [];
  return !!mot && (!!titre(mot, !!point) || prenomConnu(mot));
};
/**
 * Le texte d'un mail, espaces simples, avec ses fins de ligne : elles séparent un salut de la phrase qui suit (« Merci », puis « Bonne
 * soirée »), ce que l'oubli d'une personne regarde. Une messagerie en ajoute quand le mot suivant ne tient plus : celle qui coupe
 * un nom est une espace. « Bonjour Madame » est trop court pour en être une.
 */
function sesLignes(texte: string): string {
  const lignes = texte.split("\n").map((l) => l.replace(/\s+/g, " ").trim());
  return lignes.reduce((t, l, i) => {
    if (!t || !l) return t || l;
    const avant = lignes[i - 1];
    if (!avant) return `${t}${VIDE}${l}`;
    return `${t}${avant.length + 1 + l.split(" ")[0].length > LARGEUR && coupeUnNom(avant) ? " " : "\n"}${l}`;
  }, "");
}

type Lu = { mail: MailBrut; n: number; de: string; a: string; sujet: string; texte: string; classe: string; suspect: boolean };

/**
 * Extraire un lot : les mails envoyés (personnes, faits, styles, exemples, décisions) ou reçus (qui écrit, les services
 * utilisés, ce qui attend une réponse). « reporte » : une panne ou un plafond, le lot reste à lire. compter : où va le coût de
 * l'extraction ; l'ingestion de l'historique, sauf pour la relecture en direct (echeances.ts), qui a son budget du mois.
 */
export async function extraireLot(
  m: Magasin,
  lot: MailBrut[],
  recus: boolean,
  compter: (cout: number) => void = (cout) => m.compter("ingestion_cout_micro", cout),
): Promise<"fait" | "reporte"> {
  const lus: Lu[] = [];
  const expediteurs: string[] = [];
  for (const [i, x] of lot.entries()) {
    const de = await m.d(x.de_c, "mails:de");
    const sujet = await m.d(x.sujet_c, "mails:sujet");
    // Sans ce qui est cité : un mail piégé, cité dans une réponse, n'entre pas dans l'extraction.
    const texte = sansCitations(await m.d(x.corps_c, "mails:corps"));
    // La classe du mail (docs/clone-agent/12) : un mail de classe A ne donne ni exemple ni décision, et ses faits sont sensibles.
    const classe = classer([sujet, texte], true).classe;
    // Un nom affiché qui parle à un modèle n'arrive pas au modèle : la vraie adresse seule, ou rien si elle ne se lit pas ou
    // s'il y a plusieurs destinataires.
    const entete = (t: string) => (injonction(t) ? (adresseExpediteur(t) ?? "(withheld)") : t);
    lus.push({ mail: x, n: i + 1, de: entete(de), a: entete(await m.d(x.a_c, "mails:a")), sujet, texte, classe, suspect: injonction(`${sujet}\n${texte}`) });
    if (!injonction(de)) expediteurs.push(de);
  }
  // Avant tout le reste : les en-têtes se vident avec ce lot, et une fiche qui en naît peut être retirée aussitôt.
  if (!recus) await garderNoms(m, expediteurs);
  // Un mail qui parle à un modèle : le modèle n'en voit que les en-têtes (qui écrit, à qui), jamais le texte.
  const suspects = lus.filter((l) => l.suspect).length;
  if (suspects) m.compter("ingestion_mails_suspects", suspects);
  const r = await m.env.PASSERELLE.generer({
    titulaire: m.titulaire,
    tache: `ingestion-${crypto.randomUUID()}`,
    gamme: "simple",
    niveau: "strict",
    langue: m.config().langue,
    lecture: true,
    systeme: recus ? EXTRACTION_RECUS : EXTRACTION,
    outils: [],
    // Le sujet d'une réponse ou d'un transfert est écrit par un autre : il n'entre pas dans l'extraction des envoyés.
    nouveaux: [
      texteDe(
        lus
          .map((l) =>
            l.suspect
              ? `[${l.n}] ${recus ? `From: ${l.de}` : `To: ${l.a}`}\nSubject: (withheld)\n\n(withheld)`
              : `[${l.n}] ${recus ? `From: ${l.de}` : `To: ${l.a}`}\nSubject: ${!recus && /^\s*(re|fwd?|tr|aw|wg)\s*:/i.test(l.sujet) ? "(reply)" : l.sujet}\n\n${l.texte}`,
          )
          .join("\n\n---\n\n"),
      ),
    ],
    connus: await m.connus(),
  });
  m.depenser(r.cout);
  compter(r.cout);
  m.compter(`route_${r.route}`);
  // Une extraction qui n'a pas pu se faire (une panne, un plafond, une sortie illisible) : le lot reste à lire, l'ingestion
  // reprend plus tard. Après trois échecs du même lot (un lot qui échoue toujours), il est passé, pour ne pas bloquer le
  // reste. Un plafond n'est pas un échec du lot : il ne compte pas. Le compteur est propre à la source et au lot.
  const source = lot[0].source ?? "ingestion";
  const texte = r.blocs.flatMap((b) => (b.type === "texte" ? [b.texte] : [])).join("");
  let e: Record<string, unknown> | null = null;
  if (r.arret !== "erreur")
    try {
      const lu = JSON.parse(texte.slice(texte.indexOf("{"), texte.lastIndexOf("}") + 1));
      if (lu && typeof lu === "object" && !Array.isArray(lu)) e = lu;
    } catch {
      e = null;
    }
  const cleEchecs = `ingestion_echecs_${source}`;
  let saute = false;
  if (!e) {
    const plafond = r.arret === "erreur" && r.motif === "plafond-maison";
    const [lotEchoue, n] = (m.reglage(cleEchecs) ?? "").split(":");
    const echecs = plafond ? 0 : (lotEchoue === String(lot[0].id) ? Number(n) : 0) + 1;
    if (plafond || echecs < 3) {
      m.poser(cleEchecs, `${lot[0].id}:${echecs}`);
      m.compter("ingestion_reportee");
      return "reporte";
    }
    // Le lot est marqué lu sans rien en retenir.
    m.compter("ingestion_lot_saute");
    saute = true;
    e = {};
  }
  m.poser(cleEchecs, "");
  m.compter("ingestion_mails", lot.length);
  if (!saute && e) {
    const parNumero = new Map(lus.map((l) => [l.n, l]));
    const mailDe = (v: unknown) => (typeof v === "number" ? parNumero.get(v) : undefined);
    const liste = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]).filter((x) => x && typeof x === "object") : []);
    // Le titulaire lui-même n'est jamais une personne : son adresse d'inscription et celle du compte Google.
    const moi = new Set([normalCourriel(await m.courriel()), normalCourriel((await compteBoite(m))?.jetons.courriel ?? "")].filter(Boolean));
    const ix = await index(m);

    // « vu » compte des mails distincts : un modèle qui répète un numéro, ou un élément, ne le gonfle pas.
    for (const p of liste(e.personnes)) {
      const mails = [...new Set((Array.isArray(p.mails) ? p.mails : []).map(mailDe).filter((l): l is Lu => !!l))];
      await noterPersonne(m, ix, p, source, mails, recus, moi);
    }
    if (!recus) {
      for (const f of liste(e.faits)) {
        const l = mailDe(f.mail);
        const attribut = court(f.attribut, 60);
        const valeur = court(f.valeur, 200);
        if (!l || l.suspect || !attribut || !valeur) continue;
        await noterFait(m, ix, attribut, valeur, source, l.mail.id, l.classe === "A" || contientA(`${attribut} ${valeur}`));
      }
      for (const st of liste(e.styles)) {
        const langue = typeof st.langue === "string" && /^[a-z]{2}$/.test(st.langue) ? st.langue : null;
        const registre = REGISTRES.find((x) => x === st.registre);
        const lue = styleSur(st);
        if (!langue || !registre || !lue) continue;
        let [description, chiffre] = ["", ""];
        // Sans ce qui nomme une personne oubliée ; à refaire si le titulaire en oublie une pendant qu'il se chiffre.
        for (;;) {
          const reste = styleSans(lue, await nommeurDuLot(m, ix));
          if (reste === description) break;
          description = reste;
          chiffre = await m.c(description, "styles:description");
        }
        if (!description) continue;
        // Le style tiré des mails de Gmail : celui du premier lot (les mails les plus récents) reste ; il remplace celui de
        // la boîte d'exemple, jamais l'inverse.
        m.sql(
          "INSERT INTO styles (contexte, description_c, maj_le, source) VALUES (?, ?, ?, ?) ON CONFLICT(contexte) DO UPDATE SET description_c = excluded.description_c, maj_le = excluded.maj_le, source = excluded.source WHERE styles.source IS NULL OR styles.source = 'ingestion'",
          `mail:${langue}:${registre}`,
          chiffre,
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
        if (exemples >= 2 || !l || l.suspect || !lot[0].source || l.classe === "A" || t.length < 20 || t.length > 600 || contientA(t) || contientSecret(t) || ADRESSE_OU_LIEN.test(t) || injonction(t)) continue;
        const lignes = sesLignes(l.texte);
        const debut = lignes.replace(/\s/g, " ").indexOf(t);
        if (debut < 0) continue;
        const tel = lignes.slice(debut, debut + t.length).replaceAll(VIDE, "\n\n");
        const chiffre = await m.c(tel, "exemples:texte");
        if (await nommeOubliee(m, ix, tel)) continue;
        m.sql(
          "INSERT INTO exemples (contexte, texte_c, source, cree_le, ref, qualite) VALUES (?, ?, ?, ?, ?, ?)",
          `mail:${registre}`,
          chiffre,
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
        if (!l || l.suspect || l.classe === "A" || !situation || !choix || contientA(`${situation} ${choix} ${raison ?? ""}`) || injonction(`${situation} ${choix} ${raison ?? ""}`)) continue;
        await noterDecision(m, ix, situation, choix, raison, source, l.mail.id);
      }
      // Les exemples bruts de la boîte d'exemple (le prototype), comme avant.
      if (!lot[0].source)
        for (const x of lot.slice(0, 3)) {
          const corps = await m.d(x.corps_c, "mails:corps");
          const chiffre = await m.c(corps, "exemples:texte");
          if (!(await nommeOubliee(m, ix, corps))) m.sql("INSERT INTO exemples (contexte, texte_c, source, cree_le) VALUES ('mail', ?, ?, ?)", chiffre, source, Date.now());
        }
    } else {
      for (const s of liste(e.services)) {
        const l = mailDe(s.mail);
        const nom = court(s.nom, 60);
        if (!l || l.suspect || !nom || /@|https?:|www\.|[{}<>]/i.test(nom)) continue;
        await noterFait(m, ix, "service utilisé", nom, source, l.mail.id, l.classe === "A");
      }
      // Ce qui attend une réponse : un mail reçu ces trente derniers jours (le premier service, C3.4, s'en sert).
      for (const n of Array.isArray(e.attente) ? e.attente : []) {
        const l = mailDe(n);
        // Un mail qui parle à un modèle n'attend pas de brouillon : le premier service ne relira pas son texte.
        if (l && !l.suspect && l.mail.le > Date.now() - 30 * 86_400_000) m.sql("UPDATE mails SET attend = 1 WHERE id = ?", l.mail.id);
      }
    }
  }
  const vide = await m.c("", "mails:corps");
  for (const l of lus) {
    // Lu chez Gmail : le corps s'efface, avec les en-têtes que rien n'attend (entetes.ts) ; l'original reste chez Gmail.
    if (l.mail.source) m.sql(`UPDATE mails SET corps_c = ?, ${VIDER_ENTETES} WHERE id = ?`, vide, l.mail.id);
    m.sql("UPDATE mails SET lu_par_ingestion = 1, classe = ? WHERE id = ?", l.classe, l.mail.id);
  }
  return "fait";
}

/** Ce qui est déjà noté, déchiffré une fois par lot (et non à chaque élément) : sa forme comparable. */
type Index = {
  personnes: { id: number; nom: string; courriel: string | null; lien: boolean; confirme: boolean; vu: number; source: string }[];
  faits: { id: number; attribut: string; valeur: string; confirme: boolean; vu: number; sensible: boolean }[];
  decisions: { id: number; cle: string; vu: number }[];
  /** Ce qui a déjà été compté pour un mail dans ce lot (genre, ligne, mail). */
  comptes: Set<string>;
  /** Ce que le titulaire a refusé : jamais noté de nouveau. */
  refuses: Set<string>;
  /** Le réglage d'où vient `refuses`, tel qu'il était : il change si le titulaire oublie quelqu'un pendant le lot. */
  refuses_c: string | null;
  /** Ce qui nomme une personne oubliée ; null tant que rien ne l'a demandé, et quand les refus changent (nommeOubliee). */
  nommee: ((texte: string) => boolean) | null;
};

/** Un nom a une lettre, et ne se lit pas comme une adresse (« @ » sous toutes ses formes, NFKC). */
export const estNom = (t: string) => /\p{L}/u.test(t) && !t.normalize("NFKC").includes("@");
/** Les mots d'un nom ou d'un destinataire, sans le domaine de son adresse. */
const motsDe = (t: string) => normal(t.replace(/@[^\s<>]*/g, " ")).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** Les écritures de chaque titre ; la première vaut pour toutes. */
const TITRES = new Map(
  [
    "m mr mm monsieur herr herrn signor signore sig senor sr senhor",
    "mme madame mrs ms frau signora sigra senora sra senhora",
    "mlle mademoiselle miss signorina senorita srta",
    "dr dre dra docteur docteure doctor doctora dottor dottore dottoressa dott dottssa doutor doutora",
    "pr prof professeur professor",
    "me maitre avv avvocato avvocata",
  ]
    .map((l) => l.split(" "))
    .flatMap((l) => l.map((x) => [x, l[0]] as const)),
);
/** Le titre qu'est ce mot, sans accents et en minuscules, sous une seule écriture ; « Ing. » avec son point seulement (« ING Direct »). */
export const titre = (mot: string, point = false) => (point && mot === "ing" ? mot : TITRES.get(mot));
const EN_TETE = new RegExp(`^(?:(?:${[...TITRES.keys()].join("|")})(?:\\.\\s*|\\s+)|ing\\.\\s*)+`, "i");
/** Derrière un titre, la spécialité en fait partie (« Dr. med. », « Prof. Dr. iur. »). */
const SPECIALITE = new RegExp(`(?<!\\p{L})((?:${[...TITRES.keys()].join("|")})(?:\\.\\s*|\\s+))(?:(?:med|dent|iur|phil|ing|dipl)\\.[\\s-]*)+`, "giu");
/** « Sig.ra » et « Dott.ssa », en un seul mot ; un titre, sans sa spécialité. */
export const titresColles = (t: string) => t.replace(/(?<!\p{L})(sig|dott)\.(ra|ssa)(?!\p{L})/giu, "$1$2").replace(SPECIALITE, "$1");
const motsNus = (t: string) => t.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const premierMot = (t: string) => t.toLowerCase().match(/^\p{L}+/u)?.[0] ?? "";
/** Commence-t-il par un prénom qui n'est rien d'autre ? « Jean-Pierre » par Jean. */
export const prenomClair = (t: string) => PRENOMS.has(premierMot(t));
/** Le même, ou un prénom qui est aussi un mot. */
export const prenomConnu = (t: string) => prenomClair(t) || PRENOMS_ET_MOTS.has(premierMot(t));

/** Ce qui sépare un nom de sa société, de son diplôme ou du service qui l'envoie. */
const SUITE = / ?[,(|] ?| +(?:[-–—]|via) +/i;
/** Un nom de famille seul, avec sa particule (« Durand », « Le Goff », « van der Berg »). */
const FAMILLE = /^(?:(?:van|von|der|den|de|del|della|di|da|dos|le|la|les|el|al|zu) )*\S+$/i;

/**
 * Un nom écrit : ses titres, puis lui, le prénom d'abord, sans ce qui le suit (SUITE : « Paul Durand, Garage SA », « M. Durand (PhD) »,
 * « Paul Durand via LinkedIn »). « DURAND Paul » ne se retourne que vers un prénom connu, « Durand, Paul » aussi vers un autre si la
 * virgule suit un nom de famille seul ; « Garage SA - Paul Durand » est Paul Durand. Un seul mot devant une autre SUITE reste entier.
 */
function lireNom(ecrit: string): { titres: string; nom: string } {
  const t = titresColles(sansAccents(ecrit));
  const titres = t.match(EN_TETE)?.[0] ?? "";
  const tout = t.slice(titres.length);
  const droit = (x: string) => {
    const [, famille, prenom] = x.match(/^((?:[\p{Lu}'’-]{2,} )+)(.*\p{Ll}.*)$/u) ?? [];
    return famille && prenomConnu(prenom) ? `${prenom} ${famille.trim()}` : x;
  };
  const coupure = tout.match(SUITE);
  const debut = coupure ? tout.slice(0, coupure.index) : "";
  const nom = droit(debut || tout);
  if (!coupure || !debut || (prenomConnu(nom) && nom.includes(" "))) return { titres, nom };
  const signe = coupure[0].trim();
  const suite = tout.slice(debut.length + coupure[0].length);
  if (signe === "," && prenomConnu(suite)) return { titres, nom: `${suite.split(SUITE)[0]} ${debut}` };
  if (/^[-–—|]$/.test(signe) && prenomConnu(suite)) return { titres, nom: suite.split(SUITE)[0] };
  if (titres) return { titres, nom };
  if (signe === "," && FAMILLE.test(debut)) return { titres, nom: `${suite} ${debut}` };
  return { titres, nom: debut.includes(" ") ? nom : tout };
}
/** Le même, titre compris, en minuscules : ce qu'une clé garde, où l'ordre d'écriture ne se lit plus. */
export const nomRange = (ecrit: string) => {
  const { titres, nom } = lireNom(ecrit);
  return `${titres}${nom}`.toLowerCase();
};
/** Un nom sans le titre qui le précède (« M. Paul Durand »). */
export const sansTitre = (nom: string) => lireNom(nom).nom.toLowerCase();
const titresDe = (nom: string) => motsNus(lireNom(nom).titres).map((x) => titre(x, true));
/** Deux titres différents font deux personnes ; un nom sans titre va avec les deux. */
export const titresVont = (a: string, b: string) => {
  const [x, y] = [a, b].map(titresDe);
  return !x.length || !y.length || x.some((t) => y.includes(t));
};
/** Deux écritures du même nom ont la même forme : sans ponctuation, ordre ni titre (« Jean-Marc Roux », « M. ROUX Jean Marc ») ; le titre reste devant un seul mot. */
export const formeDe = (nom: string): string => nomSeul(nom).split(" ").sort().join(" ");
/** La même, le prénom d'abord. */
export const nomSeul = (nom: string): string => {
  const mots = motsNus(sansTitre(nom));
  return (mots.length > 1 ? mots : [...titresDe(nom), ...mots]).join(" ");
};
/** La même, pour la clé d'un refus ; une adresse se compare signe à signe. */
const formeCle = (cle: string) => (cle.startsWith("p@") ? cle : cle.slice(0, 2) + formeDe(cle.slice(2)));
/**
 * À quel point un nom désigne un destinataire : 2 par ses mots, leurs initiales, ou un titre et son nom de famille ; 1 par un titre et
 * son prénom, ou par le domaine d'une adresse écrite sans nom entier ; 0 sinon.
 */
const force = (nom: string, x: { mots: string[]; familles: (string | undefined)[]; domaine: string[] }): number => {
  const tous = motsDe(nom);
  const sans = tous.filter((y) => !titre(y));
  const reste = tous.length > 1 && titre(tous[0]) ? (sans.length ? sans : tous.slice(1)) : tous;
  const sien = (y: string) => x.mots.some((z) => (y.length === 1 ? z.startsWith(y) : z === y));
  if (reste.every(sien)) return reste === tous || reste.length > 1 || x.familles.includes(reste[0]) ? 2 : 1;
  return reste.every((y) => sien(y) || x.domaine.some((z) => (y.length === 1 ? z.startsWith(y) : z === y))) ? 1 : 0;
};

/**
 * Le titulaire l'a-t-il refusée ? Oubliée sans adresse, elle ne revient avec aucune, sauf celle d'une fiche déjà là. Le modèle peut
 * n'en rendre que le prénom : l'en-tête des mails cités compte aussi. Un destinataire y est refusé à son adresse, ou au nom qui
 * l'accompagne ; un nom seul est le sien s'il le désigne au moins autant qu'un autre destinataire (force), ou si ces mails ne vont
 * qu'à des personnes refusées.
 */
function refusee(ix: Index, nom: string, courriel: string | null, mails: Lu[], recus: boolean): boolean {
  const refusees = new Set([...ix.refuses].map(formeCle));
  const refuse = (cle: (n: string) => string, n: string) => [n, sansTitre(n)].some((x) => refusees.has(formeCle(cle(x))));
  if (refuse((n) => clePersonne(n, courriel), nom)) return true;
  const connue = (a: string) => ix.personnes.some((y) => y.courriel === normalCourriel(a));
  const lire = (l: Lu) =>
    (recus ? [l.de] : champsDestinataires(l.a)).flatMap((champ) => {
      const a = adresseExpediteur(champ);
      if (a === null) return [];
      const sonNom = !connue(a) && refuse(cleSansAdresse, champ.replace(/<[^>]*>|"/g, " "));
      const ecrit = champ.replace(/<[^>]*>/g, " ");
      const ecrits = motsDe(ecrit);
      // Son nom de famille finit le champ (« Paul Durand », « Garage SA - Paul Durand »), précède la virgule, la société ou la
      // parenthèse, ou s'écrit en capitales (« DURAND Paul »).
      const avant = ecrit.split(",")[0];
      const sansSociete = avant.replace(/\([^)]*\)|\s[-–|]\s.*$/g, " ");
      const familles = [avant, sansSociete, (sansSociete.match(/(?<!\p{L})\p{Lu}[\p{Lu}'’-]+(?!\p{L})/gu) ?? []).join(" ")].map((t) => motsDe(t).at(-1));
      return [{ a: normalCourriel(a), mots: motsDe(champ), familles, domaine: ecrits.length > 1 ? [] : motsDe(a.split("@")[1].replace(/(?:\.co)?\.[^.]*$/, "")), refuse: sonNom || ix.refuses.has(clePersonne("", a)) }];
    });
  if (refuse(cleSansAdresse, nom)) return !courriel || !connue(courriel);
  if (courriel) return mails.some((l) => lire(l).some((x) => x.refuse && x.a === normalCourriel(courriel)));
  const vises = mails.map(lire);
  const tous = vises.flat();
  const plus = (refuse: boolean) => Math.max(0, ...tous.filter((x) => x.refuse === refuse).map((x) => force(nom, x)));
  const lui = plus(true) > 0 && plus(true) >= plus(false);
  return lui || vises.every((l) => l.length > 0 && l.every((x) => x.refuse));
}

/** Le titulaire a pu oublier quelqu'un, ou retirer un fait, pendant le lot : à relire juste avant d'écrire, sans plus rien attendre ensuite. */
async function relireRefus(m: Magasin, ix: Index): Promise<void> {
  while (m.reglage("refuses_c") !== ix.refuses_c) {
    ix.refuses_c = m.reglage("refuses_c");
    ix.refuses = new Set(await refuses(m));
    ix.nommee = null;
  }
}

/** Ce qui nomme une personne oubliée, avec les refus et les fiches du moment : sans plus rien attendre ensuite. */
async function nommeurDuLot(m: Magasin, ix: Index): Promise<(texte: string) => boolean> {
  await relireRefus(m, ix);
  while (!ix.nommee) {
    ix.nommee = await nommeurDesRefus(m, [...ix.refuses]);
    await relireRefus(m, ix);
  }
  return ix.nommee;
}
/** Un de ces textes nomme-t-il une personne oubliée ? */
const nommeOubliee = async (m: Magasin, ix: Index, ...textes: string[]): Promise<boolean> => textes.some(await nommeurDuLot(m, ix));

async function index(m: Magasin): Promise<Index> {
  const ix: Index = { personnes: [], faits: [], decisions: [], comptes: new Set(), refuses_c: m.reglage("refuses_c"), refuses: new Set(await refuses(m)), nommee: null };
  for (const x of m.sql<{ id: number; nom_c: string; courriel_c: string | null; lien_c: string | null; confirme: number; vu: number; source: string }>("SELECT id, nom_c, courriel_c, lien_c, confirme, vu, source FROM personnes"))
    ix.personnes.push({ id: x.id, nom: normal(await m.d(x.nom_c, "personnes:nom")), courriel: x.courriel_c ? normalCourriel(await m.d(x.courriel_c, "personnes:courriel")) : null, lien: !!x.lien_c, confirme: !!x.confirme, vu: x.vu, source: x.source });
  for (const f of m.sql<{ id: number; attribut_c: string; valeur_c: string; confirme: number; vu: number; sensible: number }>("SELECT id, attribut_c, valeur_c, confirme, vu, sensible FROM faits"))
    ix.faits.push({ id: f.id, attribut: normal(await m.d(f.attribut_c, "faits:attribut")), valeur: normal(await m.d(f.valeur_c, "faits:valeur")), confirme: !!f.confirme, vu: f.vu, sensible: !!f.sensible });
  for (const d of m.sql<{ id: number; situation_c: string; choix_c: string; vu: number }>("SELECT id, situation_c, choix_c, vu FROM decisions"))
    ix.decisions.push({ id: d.id, cle: `${normal(await m.d(d.situation_c, "decisions:situation"))}|${normal(await m.d(d.choix_c, "decisions:choix"))}`, vu: d.vu });
  // Ce que l'index a déchiffré, en lignes : sa taille dit ce qu'il coûte à chaque lot (lot C3.6, le coût mesuré).
  m.compter("ingestion_index_lignes", ix.personnes.length + ix.faits.length + ix.decisions.length);
  return ix;
}

/**
 * Une personne lue : déjà connue (même adresse, sinon même nom et pas encore d'adresse), elle est vue une fois de plus ;
 * confirmée par le titulaire, rien ne change. Jamais le titulaire lui-même.
 */
async function noterPersonne(m: Magasin, ix: Index, p: Record<string, unknown>, source: string, cites: Lu[], recus: boolean, moi: Set<string>): Promise<void> {
  const nom = court(p.nom, 120);
  const courriel = typeof p.courriel === "string" && COURRIEL.test(p.courriel.trim()) && p.courriel.length <= 320 ? p.courriel.trim() : null;
  if (!nom || !estNom(nom) || (courriel && moi.has(normalCourriel(courriel)))) return;
  // L'adresse vient du modèle : seuls comptent les mails cités dont l'en-tête la porte. Sans aucun, rien n'est noté : gardée sans
  // adresse, la personne se confondrait avec une autre du même nom, ou serait une personne oubliée. De même dans un reçu, dont
  // l'en-tête a normalement une adresse.
  if (recus && !courriel) return;
  const porte = (l: Lu) => (recus ? [adresseExpediteur(l.de) ?? ""] : adressesDestinataires(l.a)).some((a) => normalCourriel(a) === normalCourriel(courriel ?? ""));
  const mails = courriel ? cites.filter(porte) : cites;
  if (!mails.length || refusee(ix, nom, courriel, mails, recus)) return;
  const lien = !recus && typeof p.lien === "string" && LIENS.includes(normal(p.lien)) ? normal(p.lien) : null;
  const tutoiement = !recus && p.tutoiement === true ? 1 : 0;
  // Un nom seul, dans un envoyé, ne rejoint pas une personne qui n'a son adresse que d'un reçu : n'importe qui signe de ce nom.
  const duRecu = (y: Index["personnes"][number]) => !recus && !!y.courriel && !y.confirme && y.source === "gmail_recus";
  // Celle de cette adresse d'abord ; sinon la fiche de ce nom qui n'a pas d'adresse ; un nom seul peut encore en désigner une qui en a une.
  // Sans adresse, la fiche du même nom écrit autrement est la sienne ; une adresse ne se pose que sur le nom exact.
  const exacts = ix.personnes.filter((y) => y.nom === normal(nom));
  const homonymes = exacts.length || courriel ? exacts : ix.personnes.filter((y) => formeDe(y.nom) === formeDe(nom));
  const x =
    (courriel ? ix.personnes.find((y) => y.courriel === normalCourriel(courriel)) : undefined) ??
    homonymes.find((y) => !y.courriel) ??
    (courriel ? undefined : homonymes.find((y) => !duRecu(y)));
  const numeros = mails.map((l) => l.mail.id);
  if (x) {
    // Confirmée, rien ne change. Un reçu ne compte pas pour un contact du titulaire : la question dit combien de fois il lui a
    // écrit. Un nom seul n'ajoute rien à une personne qui a une adresse : il peut être celui d'une autre.
    if (x.confirme || (recus && x.source !== source) || (!courriel && x.courriel)) return;
    // Une adresse ne se pose sur une personne connue que depuis un envoyé : lue dans un reçu, elle peut venir d'un tiers qui
    // signe du nom d'un vrai contact, et le « oui » à la question de la personne la rendrait sûre.
    const adresse = !recus && courriel && !x.courriel ? courriel : null;
    // Vue dans un mail envoyé, une personne lue d'abord dans un reçu devient un contact du titulaire : elle tient
    // désormais aux envoyés (l'effacement des reçus ne l'emporte plus), et au nom qui s'y lit, celui que la question montrera.
    // Le nom du reçu reste si l'autre n'est qu'un de ses mots (« Paul », pour « Paul Durand »), ou si un des mails cités
    // n'a pas cette seule adresse dans son en-tête : dans une réponse à tous, un tiers a pu écrire le nom des autres.
    const versEnvoyes = !recus && x.source === "gmail_recus" && source === "gmail_envoyes";
    const renommee = versEnvoyes && !x.nom.split(" ").includes(normal(nom)) && cites.every((l) => l.a.split("@").length === 2 && adresseExpediteur(l.a) !== null && porte(l));
    // Avec sa première adresse, elle repart de zéro : le compte, le lien et le tutoiement d'avant peuvent être ceux d'une autre
    // du même nom. Au passage des reçus aux envoyés, le compte seul.
    // Seulement les mails pas encore comptés pour elle dans ce lot.
    const neufs = adresse ? numeros : numeros.filter((n) => !ix.comptes.has(`p|${x.id}|${n}`));
    if (!neufs.length) return;
    const chiffres = [renommee ? await m.c(nom, "personnes:nom") : null, lien ? await m.c(lien, "personnes:lien") : null, adresse ? await m.c(adresse, "personnes:courriel") : null];
    await relireRefus(m, ix);
    if (refusee(ix, nom, courriel, mails, recus)) return;
    if (adresse || versEnvoyes) x.vu = 0;
    x.vu += neufs.length;
    for (const n of neufs) ix.comptes.add(`p|${x.id}|${n}`);
    if (versEnvoyes) x.source = source;
    if (renommee) x.nom = normal(nom);
    // « confirme = 0 » relu dans la requête : une personne confirmée pendant le lot (un geste du Portrait) ne change plus.
    m.sql(
      `UPDATE personnes SET vu = ?, certitude = ?, nom_c = COALESCE(?, nom_c), lien_c = ${adresse ? "?" : "COALESCE(lien_c, ?)"}, tutoiement = COALESCE(?, tutoiement), courriel_c = COALESCE(courriel_c, ?), source = ? WHERE id = ? AND confirme = 0`,
      x.vu,
      certitudeDe(x.vu),
      chiffres[0],
      chiffres[1],
      adresse ? tutoiement : null,
      chiffres[2],
      x.source,
      x.id,
    );
    // Sa question, posée sans l'adresse ou sans le lien, s'efface : la consolidation la repose avec ce que le « oui » confirmera.
    if (adresse || (lien && !x.lien)) m.sql("DELETE FROM questions WHERE genre = 'personne' AND ref = ?", x.id);
    if (adresse) x.courriel = normalCourriel(adresse);
    x.lien ||= !!lien;
    return;
  }
  const vu = numeros.length;
  const chiffres = [
    await m.c(nom, "personnes:nom"),
    courriel ? await m.c(courriel, "personnes:courriel") : null,
    lien ? await m.c(lien, "personnes:lien") : null,
  ];
  await relireRefus(m, ix);
  if (refusee(ix, nom, courriel, mails, recus)) return;
  m.sql(
    "INSERT INTO personnes (nom_c, courriel_c, lien_c, tutoiement, source, confirme, cree_le, vu, certitude) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)",
    ...chiffres,
    tutoiement,
    source,
    Date.now(),
    vu,
    certitudeDe(vu),
  );
  const nouvel = m.dernier();
  for (const n of numeros) ix.comptes.add(`p|${nouvel}|${n}`);
  ix.personnes.push({ id: nouvel, nom: normal(nom), courriel: courriel ? normalCourriel(courriel) : null, lien: !!lien, confirme: false, vu, source });
  m.compter("ingestion_personnes");
}

/**
 * Un fait lu : le même, déjà noté, est vu une fois de plus ; s'il contredit ce que le titulaire a dit ou confirmé, il ne
 * l'écrase jamais : il est gardé à part (jamais utilisé, n'étant pas confirmé) et devient une question.
 */
async function noterFait(m: Magasin, ix: Index, attribut: string, valeur: string, source: string, ref: number, sensible: boolean): Promise<void> {
  const a = normal(attribut);
  const v = normal(valeur);
  const cle = await cleFait(m, attribut, valeur);
  if (ix.refuses.has(cle)) return;
  const meme = ix.faits.find((f) => f.attribut === a && f.valeur === v);
  if (meme) {
    if (!meme.confirme && !ix.comptes.has(`f|${meme.id}|${ref}`)) {
      ix.comptes.add(`f|${meme.id}|${ref}`);
      meme.vu++;
      // Revu dans un mail sensible : il le devient (jamais l'inverse).
      meme.sensible ||= sensible;
      m.sql("UPDATE faits SET vu = ?, certitude = ?, sensible = ? WHERE id = ?", meme.vu, certitudeDe(meme.vu), meme.sensible ? 1 : 0, meme.id);
    }
    return;
  }
  const chiffres = [await m.c(attribut, "faits:attribut"), await m.c(valeur, "faits:valeur")];
  if ((await nommeOubliee(m, ix, attribut, valeur)) || ix.refuses.has(cle)) return;
  // « service utilisé » a plusieurs valeurs : il ne contredit rien.
  const contredit = a === "service utilise" ? undefined : ix.faits.find((f) => f.attribut === a && f.confirme);
  m.sql(
    "INSERT INTO faits (attribut_c, valeur_c, source, certitude, confirme, sensible, cree_le, ref, vu) VALUES (?, ?, ?, ?, 0, ?, ?, ?, 1)",
    ...chiffres,
    source,
    certitudeDe(1),
    sensible ? 1 : 0,
    Date.now(),
    ref,
  );
  const id = m.dernier();
  ix.comptes.add(`f|${id}|${ref}`);
  ix.faits.push({ id, attribut: a, valeur: v, confirme: false, vu: 1, sensible });
  m.compter("ingestion_faits");
  if (contredit && !sensible) {
    const avant = m.sql<{ valeur_c: string }>("SELECT valeur_c FROM faits WHERE id = ?", contredit.id)[0];
    const texte = `Vous m'avez dit « ${attribut} : ${await m.d(avant.valeur_c, "faits:valeur")} ». Un mail dit « ${valeur} ». Je remplace ?`;
    await ecrireQuestion(m, { genre: "conflit", ref: id, autre: contredit.id, texte, source });
    m.compter("questions_conflit");
  }
}

/** Une décision type : la même (situation et choix), déjà notée, est vue une fois de plus. */
async function noterDecision(m: Magasin, ix: Index, situation: string, choix: string, raison: string | null, source: string, ref: number): Promise<void> {
  const cle = `${normal(situation)}|${normal(choix)}`;
  const meme = ix.decisions.find((d) => d.cle === cle);
  if (meme) {
    if (ix.comptes.has(`d|${meme.id}|${ref}`)) return;
    ix.comptes.add(`d|${meme.id}|${ref}`);
    meme.vu++;
    m.sql("UPDATE decisions SET vu = ?, certitude = ? WHERE id = ?", meme.vu, certitudeDe(meme.vu), meme.id);
    return;
  }
  const chiffres = [await m.c(situation, "decisions:situation"), await m.c(choix, "decisions:choix"), raison ? await m.c(raison, "decisions:raison") : null];
  if (await nommeOubliee(m, ix, situation, choix, raison ?? "")) return;
  m.sql(
    "INSERT INTO decisions (domaine, situation_c, choix_c, raison_c, source, ref, vu, certitude, cree_le) VALUES ('mails', ?, ?, ?, ?, ?, 1, ?, ?)",
    ...chiffres,
    source,
    ref,
    certitudeDe(1),
    Date.now(),
  );
  ix.decisions.push({ id: m.dernier(), cle, vu: 1 });
  ix.comptes.add(`d|${m.dernier()}|${ref}`);
  m.compter("ingestion_decisions");
}
