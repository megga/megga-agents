// Plusieurs devises dans Argent (toile Console MEGGA, Argent.dc.html, 07.12.2026 ; décisions de Julien) : chaque entreprise
// a sa devise (CHF, EUR ou USD), réglée dans sa fiche ou proposée d'après son pays ; ses montants restent dans cette devise.
// Les totaux (revenu, coût des modèles, marge) se lisent dans une devise de lecture, choisie en haut d'Argent (?devise=) ;
// par défaut celle du catalogue si on la vend, sinon CHF (lectureParDefaut). La conversion se fait au taux du jour de chaque facture, celui que son paiement a réglé (atelier, GET
// /factures : la transaction de Stripe, gardée avec la facture) ; aucune autre source de taux. Fonctions pures : le serveur
// et le navigateur s'en servent.

export const DEVISES = ["CHF", "EUR", "USD"] as const;
export type Devise = (typeof DEVISES)[number];
/** La devise de lecture sans choix dans l'adresse, quand le catalogue n'en donne pas une qu'on vend. */
export const DEVISE_LECTURE = "CHF" satisfies Devise;

export const estDevise = (v: unknown): v is Devise => typeof v === "string" && (DEVISES as readonly string[]).includes(v);

/** La zone euro au 1er janvier 2026 et les quatre États qui battent l'euro par accord (atelier/devises.py, ZONE_EURO). */
const ZONE_EURO = new Set("AT BE BG CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK AD MC SM VA".split(" "));

/** La devise proposée d'après le pays : CHF pour la Suisse et le Liechtenstein, EUR pour la zone euro, USD pour les États-Unis, CHF ailleurs. */
export function deviseProposee(pays: string | null | undefined): Devise {
  const code = (pays ?? "").toUpperCase();
  if (code === "CH" || code === "LI") return "CHF";
  if (ZONE_EURO.has(code)) return "EUR";
  if (code === "US") return "USD";
  return "CHF";
}

/**
 * La devise d'une entreprise (atelier/devises.py, de) : celle de sa fiche ; sinon celle du catalogue d'avant (son champ
 * devise), si elle se vend ; sinon celle que son pays propose. Un client d'avant, sans devise dans sa fiche, garde ainsi son
 * prix et son lien de paiement ; la proposition du pays sert à la création (Nouvelle entreprise l'écrit dans la fiche).
 * Sans `catalogue`, on saute la deuxième étape : passer la devise du catalogue pour lire ce que l'atelier lit.
 */
export const deviseDe = (reglee: string | null | undefined, pays: string | null | undefined, catalogue?: string | null): Devise =>
  estDevise(reglee) ? reglee : estDevise(catalogue) ? catalogue : deviseProposee(pays);

/** La devise de lecture sans ?devise= : celle du catalogue quand on la vend (CHF, EUR, USD), sinon CHF. */
export const lectureParDefaut = (catalogue: string | null | undefined): Devise => (estDevise(catalogue) ? catalogue : DEVISE_LECTURE);

/** La devise de lecture demandée par l'adresse (?devise=EUR) ; CHF sinon. */
export const deviseDeLecture = (v: string | string[] | undefined): Devise => (estDevise(v) ? v : DEVISE_LECTURE);

/** Le signe d'un montant dans les listes (toile) : CHF, €, $. */
const SIGNES: Record<string, string> = { CHF: "CHF", EUR: "€", USD: "$" };
export const signe = (d: string) => SIGNES[d] ?? d;

/**
 * Un nombre écrit à la main, comme Intl fr-CH sur le serveur (« 12'345,50 ») : le même texte au serveur et au navigateur,
 * dont l'Intl peut grouper autrement (une erreur d'hydratation sinon).
 */
export function ecrire(n: number, decimales = 0): string {
  const negatif = n < 0;
  const [entier, fraction] = Math.abs(n).toFixed(decimales).split(".");
  const groupe = entier.replace(/\B(?=(\d{3})+(?!\d))/g, "'");
  return (negatif && Number(entier + (fraction ?? "")) !== 0 ? "-" : "") + groupe + (fraction ? "," + fraction : "");
}

/** Un montant dans sa devise (toile : « 990 CHF », « 540,00 € », « 90 $ »). */
export const montantDevise = (n: number, d: string, decimales = 0) => `${ecrire(n, decimales)} ${signe(d)}`;

/**
 * Les prix d'un forfait ou d'une recharge, devise par devise (jamais convertis) ; un atelier d'avant le 07.12.2026 n'a que
 * l'ancien prix, dans la devise du catalogue.
 */
export function prixDe(
  x: { prix_devises?: Partial<Record<Devise, number>> | null } | null | undefined,
  ancien: number | undefined,
  devise: string,
): Partial<Record<Devise, number>> {
  if (!x) return {};
  if (x.prix_devises) return x.prix_devises;
  return estDevise(devise) && ancien !== undefined ? { [devise]: ancien } : {};
}

// Les taux

/** Ce qu'une facture payée a réglé : `taux` unités de `vers` pour 1 unité de `de` (la devise de la facture), à l'instant `quand`. */
export type Taux = { de: string; vers: string; taux: number; quand: number };

/** Une facture comme l'atelier la rend (GET /factures) ; quand : en secondes. */
export type FactureAtelier = {
  id: string;
  client: string;
  quand: number;
  /** usage : les conversations au-delà du forfait, facturées après la fin du mois. */
  genre: "abonnement" | "recharge" | "usage";
  statut: "payee" | "refusee";
  devise: string;
  montant: number;
  forfait: string | null;
  /** Ce que son paiement a réglé (la devise du compte, le montant, le taux du jour) ; null : pas encore lu, ou hors Stripe. */
  reglement: { devise: string; montant: number; taux: number } | null;
};

/** Les taux que les paiements ont réglés : un par facture payée dans une autre devise que celle du compte. */
export function tauxDesFactures(factures: readonly FactureAtelier[]): Taux[] {
  return factures.flatMap((f) =>
    f.statut === "payee" && f.reglement && f.reglement.devise !== f.devise && f.reglement.taux > 0
      ? [{ de: f.devise, vers: f.reglement.devise, taux: f.reglement.taux, quand: f.quand }]
      : [],
  );
}

/** Le taux le plus proche de cet instant, de `de` vers `vers` (direct, ou inverse). */
function proche(de: string, vers: string, quand: number, connus: readonly Taux[]): number | null {
  let meilleur: { ecart: number; taux: number } | null = null;
  for (const t of connus) {
    const taux = t.de === de && t.vers === vers ? t.taux : t.de === vers && t.vers === de ? 1 / t.taux : null;
    if (taux === null) continue;
    const ecart = Math.abs(t.quand - quand);
    if (!meilleur || ecart < meilleur.ecart) meilleur = { ecart, taux };
  }
  return meilleur?.taux ?? null;
}

/**
 * Le taux de `de` vers `vers` à cet instant (secondes) : 1 dans la même devise ; sinon celui d'un paiement réglé le plus près
 * de cet instant, direct ou inverse ; sinon par la devise du compte, deux paiements, chacun le plus proche. null : aucun
 * paiement ne le donne (jamais un taux venu d'ailleurs).
 */
export function taux(de: string, vers: string, quand: number, connus: readonly Taux[]): number | null {
  if (de === vers) return 1;
  const direct = proche(de, vers, quand, connus);
  if (direct !== null) return direct;
  const comptes = new Set(connus.map((t) => t.vers));
  for (const pivot of comptes) {
    if (pivot === de || pivot === vers) continue;
    const a = proche(de, pivot, quand, connus);
    const b = proche(vers, pivot, quand, connus);
    if (a !== null && b !== null) return a / b;
  }
  return null;
}

/** Un montant converti dans la devise de lecture ; null sans taux. */
export function convertir(montant: number, de: string, vers: string, quand: number, connus: readonly Taux[]): number | null {
  const t = taux(de, vers, quand, connus);
  return t === null ? null : montant * t;
}

/**
 * Le taux d'une facture dans la devise de lecture : le sien, celui de son paiement, quand on lit dans la devise du compte ;
 * sinon par la devise du compte, avec le paiement le plus proche de son jour ; sinon le plus proche de son jour.
 */
export function tauxDeLaFacture(f: FactureAtelier, vers: string, connus: readonly Taux[]): number | null {
  if (f.devise === vers) return 1;
  const r = f.statut === "payee" ? f.reglement : null;
  if (r && r.taux > 0) {
    if (r.devise === vers) return r.taux;
    const suite = taux(r.devise, vers, f.quand, connus);
    if (suite !== null) return r.taux * suite;
  }
  return taux(f.devise, vers, f.quand, connus);
}

/** Le taux écrit une seule fois dans le dossier d'une facture (toile : « 1 EUR = 0,94 CHF »). */
export const tauxEcrit = (de: string, vers: string, t: number) => `1 ${de} = ${ecrire(t, 2)} ${vers}`;

// Les rentrées du mois (toile, page « Rentrées » et dossier d'une facture)

export type GenreRentree = FactureAtelier["genre"] | "refusee";

/** Une rentrée prête à montrer : les textes sont écrits au serveur, le navigateur filtre et additionne. */
export type Rentree = {
  id: string;
  client: string;
  nom: string;
  quand: number;
  /** « 27 nov. » dans la liste, « 27.11.2026, 09:14 » dans le dossier (heure de Zurich). */
  date: string;
  le: string;
  genre: GenreRentree;
  devise: string;
  montant: number;
  /** « +990,00 CHF », « 180,00 € » (un prélèvement refusé n'a pas de signe). */
  texte: string;
  forfait: string | null;
  /** Le montant dans la devise de lecture et le taux écrit, quand la facture est dans une autre devise ; null sans taux. */
  lecture: number | null;
  conversion: { montant: string; taux: string } | null;
};

const JOUR_COURT = new Intl.DateTimeFormat("fr-CH", { day: "2-digit", month: "short", timeZone: "Europe/Zurich" });
const PARTIES = new Intl.DateTimeFormat("fr-CH", {
  day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Europe/Zurich",
});

/** « 27.11.2026, 09:14 » à l'heure de Zurich, écrit pièce par pièce (le même texte partout). */
function leJour(quand: number): string {
  const p = Object.fromEntries(PARTIES.formatToParts(new Date(quand * 1000)).map((x) => [x.type, x.value]));
  return `${p.day}.${p.month}.${p.year}, ${p.hour}:${p.minute}`;
}

/**
 * Les rentrées depuis `depuis` (secondes), les plus récentes d'abord : chaque facture dans sa devise, son montant converti
 * dans la devise de lecture à son propre taux (tauxDeLaFacture) ; un prélèvement refusé se convertit aussi, pour le dossier,
 * mais n'entre jamais dans un total.
 */
export function rentrees(
  factures: readonly FactureAtelier[],
  depuis: number,
  lecture: Devise,
  connus: readonly Taux[],
  noms: ReadonlyMap<string, string | null>,
  forfaits: ReadonlyMap<string, string>,
): Rentree[] {
  return factures
    .filter((f) => f.quand >= depuis && f.montant > 0)
    .sort((x, y) => y.quand - x.quand || x.id.localeCompare(y.id))
    .map((f) => {
      const genre: GenreRentree = f.statut === "refusee" ? "refusee" : f.genre;
      const t = tauxDeLaFacture(f, lecture, connus);
      const lu = t === null ? null : Math.round(f.montant * t * 100) / 100;
      return {
        id: f.id,
        client: f.client,
        nom: noms.get(f.client) || f.client,
        quand: f.quand,
        date: JOUR_COURT.format(new Date(f.quand * 1000)),
        le: leJour(f.quand),
        genre,
        devise: f.devise,
        montant: f.montant,
        texte: (genre === "refusee" ? "" : "+") + montantDevise(f.montant, f.devise, 2),
        forfait: f.forfait ? (forfaits.get(f.forfait) ?? f.forfait) : null,
        lecture: lu,
        conversion: f.devise !== lecture && t !== null && lu !== null ? { montant: montantDevise(lu, lecture, 2), taux: tauxEcrit(f.devise, lecture, t) } : null,
      };
    });
}

/** Le total des rentrées reçues, dans la devise de lecture ; null si l'une manque de taux. Les refusées n'y entrent pas. */
export function totalRecu(lignes: readonly Pick<Rentree, "genre" | "lecture">[]): number | null {
  let n = 0;
  for (const l of lignes) {
    if (l.genre === "refusee") continue;
    if (l.lecture === null) return null;
    n += l.lecture;
  }
  return Math.round(n * 100) / 100;
}
