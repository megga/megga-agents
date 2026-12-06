import type { ClientAtelier } from "./atelier";
import { filtrerClients, type Acces } from "./acces";
import { vueMonde, type PaysVue } from "./monde";
import type { Releves, Sante, VueReleves } from "./releves";

// La Vue d'ensemble en bento (modèle Dossiers, toile Console MEGGA, lot D2) : l'activité et la santé, jamais l'argent (il est
// dans Argent, page Coûts). Fonction pure, d'après le relevé chiffré déjà agrégé (agregerReleves, completer) : le périmètre
// est déjà appliqué. Le relevé compte par jour : les barres sont des jours, jamais des heures.

/** Un jour d'une série : sa date (AAAA-MM-JJ) et sa valeur. */
export type Point = { jour: string; valeur: number };

export type Bento = {
  sante: {
    /** Les clients en service sans rien à surveiller (une installation suivie à part en fait partie). */
    enForme: number;
    enService: number;
    /** Les clients à surveiller, par genre, le pire d'abord ; seulement les genres présents. */
    etats: { sante: Exclude<Sante, "ok" | "installation">; nombre: number }[];
  };
  /** Une conversation : une personne servie sur une journée (l'unité des forfaits). */
  conversations: { total: number; serie: Point[] };
  /** Les personnes de chaque jour, en moyenne sur les jours relevés, et jour par jour pour la courbe. */
  personnes: { parJour: number; serie: Point[] };
  echecs: { total: number; /** en pour cent des tours ; null sans tour */ taux: number | null; secours: number };
  /** En secondes : la moyenne pondérée par le nombre de réponses, et le cas lent du pire jour (95 % en dessous). */
  reponse: { moyenne: number | null; lente: number | null; serie: Point[] };
  vocaux: { entendus: number; dits: number; caracteres: number };
  /** clients : tous ceux de la liste du périmètre, en service ou non ; null si la liste ne se lit pas. */
  service: { enService: number; clients: number | null };
  /** Les outils les plus appelés, huit au plus. */
  outils: { nom: string; appels: number; echecs: number }[];
  /** null si la liste ne se lit pas (le pays vient de l'atelier). */
  pays: { pays: PaysVue[]; sansPays: number } | null;
};

const ORDRE_ETATS = ["panne", "silencieux", "ecart", "soucis"] as const;

export function bento(v: VueReleves, r: Releves, liste: readonly ClientAtelier[] | null, a: Acces): Bento {
  const actifs = filtrerClients(a, r.clients).filter((c) => c.actif);
  const jours = new Map<string, { personnes: number; reponses: number; somme: number }>();
  let secours = 0, entendus = 0, dits = 0, caracteres = 0, lente: number | null = null;
  for (const c of actifs) {
    secours += c.totaux.secours;
    for (const [jour, j] of Object.entries(c.jours)) {
      const t = jours.get(jour) ?? { personnes: 0, reponses: 0, somme: 0 };
      t.personnes += j.personnes;
      const d = j.delais?.reponse;
      if (d?.moyenne != null && d.nombre > 0) {
        t.reponses += d.nombre;
        t.somme += d.moyenne * d.nombre;
      }
      if (typeof d?.p95 === "number") lente = Math.max(lente ?? 0, d.p95);
      jours.set(jour, t);
      entendus += j.journal?.vocal_entendu?.nombre ?? 0;
      dits += j.journal?.voix_caracteres?.nombre ?? 0; // un par vocal dit (noyau/autour.py)
      caracteres += j.journal?.voix_caracteres?.quantite ?? 0;
    }
  }
  // Chaque jour de la période a sa barre, même sans aucun relevé ce jour-là (à zéro) : depuis le premier jour du relevé.
  if (r.depuis) {
    const debut = Date.parse(`${r.depuis}T00:00:00Z`);
    for (let i = 0; i < r.periode_jours && !Number.isNaN(debut); i++) {
      const jour = new Date(debut + i * 86_400_000).toISOString().slice(0, 10);
      if (!jours.has(jour)) jours.set(jour, { personnes: 0, reponses: 0, somme: 0 });
    }
  }
  const ordre = [...jours.entries()].sort(([x], [y]) => x.localeCompare(y));
  const serie = (f: (t: { personnes: number; reponses: number; somme: number }) => number) =>
    ordre.map(([jour, t]) => ({ jour, valeur: f(t) }));
  const conversations = ordre.reduce((n, [, t]) => n + t.personnes, 0);
  const reponses = ordre.reduce((n, [, t]) => n + t.reponses, 0);
  const somme = ordre.reduce((n, [, t]) => n + t.somme, 0);
  const tours = v.tuiles.tours;
  const echecs = v.tuiles.echecs;
  const enService = v.tuiles.enService;
  return {
    sante: {
      enForme: enService - v.tuiles.aSurveiller,
      enService,
      etats: ORDRE_ETATS.map((sante) => ({ sante, nombre: v.lignes.filter((l) => l.sante === sante).length })).filter((e) => e.nombre > 0),
    },
    conversations: { total: conversations, serie: serie((t) => t.personnes) },
    personnes: { parJour: v.tuiles.personnesParJour, serie: serie((t) => t.personnes) },
    echecs: { total: echecs, taux: tours > 0 ? Math.round((echecs / tours) * 1000) / 10 : null, secours },
    reponse: {
      moyenne: reponses ? Math.round((somme / reponses) * 10) / 10 : null,
      lente,
      serie: serie((t) => (t.reponses ? Math.round((t.somme / t.reponses) * 10) / 10 : 0)),
    },
    vocaux: { entendus, dits, caracteres },
    service: { enService, clients: liste ? filtrerClients(a, liste).length : null },
    outils: v.outils.slice(0, 8).map(({ nom, appels, echecs: e }) => ({ nom, appels, echecs: e })),
    pays: liste ? vueMonde(v.lignes, liste) : null,
  };
}

/**
 * Les personnes par jour de la période d'avant (Vue d'ensemble, la variation de la carte Personnes) : d'après un relevé de deux
 * périodes (deux fois les jours, 92 au plus), les jours avant `debut` (le premier jour de la période affichée, exclu), en
 * moyenne sur les jours relevés comme agregerReleves. null sans aucun jour relevé avant.
 */
export function personnesAvant(r: Releves, a: Acces, debut: string): number | null {
  const jours = new Map<string, number>();
  for (const c of filtrerClients(a, r.clients).filter((x) => x.actif)) {
    for (const [jour, j] of Object.entries(c.jours)) if (jour < debut) jours.set(jour, (jours.get(jour) ?? 0) + j.personnes);
  }
  return jours.size ? Math.round([...jours.values()].reduce((n, p) => n + p, 0) / jours.size) : null;
}

/** La variation en pour cent, arrondie ; null sans période d'avant ou si elle était à zéro. */
export function variation(actuel: number, avant: number | null): number | null {
  return avant ? Math.round(((actuel - avant) / avant) * 100) : null;
}
