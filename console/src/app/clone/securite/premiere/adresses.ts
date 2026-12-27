import { prevenir } from "@/components/clone/premiers-pas/garde";

// Une adresse par temps de l'étape de sécurité, et le temps que l'écran montre vraiment : une adresse ouverte sans ce qu'il
// lui faut (rechargée, tapée, retrouvée par Suivant) revient au bon temps. Rien d'autre que le nom du temps n'est dans
// l'adresse : ni code, ni mot de passe, ni raison.

const BASE = "/clone/securite/premiere";
export const ADRESSES = {
  depart: BASE,
  application: `${BASE}/application`,
  qr: `${BASE}/application/code`,
  codes: `${BASE}/codes`,
  notes: `${BASE}/codes/notes`,
  identite: `${BASE}/identite`,
  appli: `${BASE}/identite/application`,
  secours: `${BASE}/identite/secours`,
  raison: `${BASE}/supprimer`,
  confirmer: `${BASE}/supprimer/confirmer`,
  preuve: `${BASE}/supprimer/identite`,
} as const;
export type Vue = keyof typeof ADRESSES;

/** Le temps d'une adresse ; undefined quand elle n'est pas de l'étape. */
export const vueDe = (chemin: string | null | undefined): Vue | undefined => (Object.keys(ADRESSES) as Vue[]).find((v) => ADRESSES[v] === chemin);

export type EtatEtape = {
  /**
   * Ce que le compte attend : poser un facteur, donner le sien, ou recevoir ses codes de secours (sa clé posée, sans
   * l'application).
   */
  attend: "facteur" | "preuve" | "codes";
  motDePasse: boolean;
  /** Le code QR est en main. */
  qr: boolean;
  /** Les codes de secours sont en main, pas encore notés. */
  codes: boolean;
  /** Un geste attend la preuve d'identité. */
  geste: boolean;
  /** Le clone, ou le compte, peut se supprimer d'ici. */
  supprimable: boolean;
  raison: boolean;
  /** La suppression attend la preuve d'identité. */
  preuve: boolean;
};

/** Le temps à montrer quand l'adresse demande `v`. */
export function vueJuste(v: Vue, e: EtatEtape): Vue {
  // Les codes en main d'abord : aucun autre temps ne les cache avant qu'ils soient notés.
  if (e.codes) return v === "notes" ? "notes" : "codes";
  if (e.attend === "preuve") return v === "appli" || v === "secours" ? v : "depart";
  if (v === "identite" && e.geste) return "identite";
  if (e.attend === "codes") return "codes";
  if (v === "application" || v === "qr") return v === "qr" && e.qr ? "qr" : e.motDePasse ? "application" : "depart";
  if (e.supprimable && (v === "raison" || v === "confirmer" || v === "preuve")) return !e.raison ? "raison" : v === "preuve" && !e.preuve ? "confirmer" : v;
  return "depart";
}

// Le chemin fait dans l'étape, gardé dans l'entrée de l'historique : « Annuler » recule jusqu'au temps voulu, au lieu
// d'ajouter une entrée où Précédent ramènerait à ce qu'on vient d'annuler.
type Chemin = { sc?: string[] };
const faits = (): string[] => (window.history.state as Chemin | null)?.sc ?? [window.location.pathname];

/** Un temps de plus dans l'historique. */
export function avancer(v: Vue) {
  if (window.location.pathname === ADRESSES[v]) return;
  window.history.pushState({ sc: [...faits(), ADRESSES[v]] }, "", ADRESSES[v]);
  prevenir();
}

/** Le bon temps à la place de l'adresse en cours. */
export function remplacer(v: Vue) {
  window.history.replaceState({ sc: [...faits().slice(0, -1), ADRESSES[v]] }, "", ADRESSES[v]);
  prevenir();
}

/** Revenir à un temps déjà passé ; il prend la place de l'adresse en cours quand l'historique ne l'a pas. */
export function revenir(v: Vue): Promise<void> {
  const f = faits();
  const i = f.lastIndexOf(ADRESSES[v]);
  if (i === f.length - 1) return Promise.resolve();
  if (i < 0) {
    remplacer(v);
    return Promise.resolve();
  }
  return new Promise((fini) => {
    const arrive = () => {
      clearTimeout(garde);
      window.removeEventListener("popstate", arrive);
      fini();
    };
    const garde = setTimeout(arrive, 1000);
    window.addEventListener("popstate", arrive);
    window.history.go(i - (f.length - 1));
  });
}
