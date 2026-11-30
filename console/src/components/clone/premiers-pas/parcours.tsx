"use client";

import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useSyncExternalStore } from "react";
import {
  avatarValide,
  cleAvatar,
  cleReponses,
  type Corvee,
  MASCOTTE_DEFAUT,
  type Etape,
  etapeDe,
  lireReponses,
  noterPassee,
  oublierPremiersPas,
  perimees,
  passerRegles,
  precedente,
  question,
  type Regle,
  type Reponses,
  suivante,
} from "@/lib/clone-premiers-pas";
import { TC } from "@/lib/textes-clone";
import { Cadre } from "./cadre";
import { Construire, type EtatConstruction } from "./construction";
import { Outils } from "./outils";
import { Pret } from "./pret";
import { Avatar, ChoixClone, Corvees, Ecriture, Regles, Travail } from "./questions";
import { SCENES } from "./scenes";

// Le parcours de l'onboarding (lot 6 de l'audit) : un écran par question, dans une seule page. Les réponses sont gardées dans
// le navigateur à chaque geste (une clé par compte), retrouvées en revenant en arrière ou à la connexion suivante, qui reprend à
// la dernière question ouverte (toile v270, validé par Julien) ; elles partent au clone en une fois à « Créer mon clone »
// (décision C du 30.11.2026). Chaque écran a son adresse (?etape=2) : le bouton Précédent du navigateur revient à la question
// d'avant, comme la flèche de la carte.

/**
 * Le stockage du navigateur et l'adresse de la page, lus comme des sources extérieures (useSyncExternalStore) : rien au rendu du
 * serveur (undefined), la valeur du navigateur ensuite. Chaque onglet garde sa copie (lue une fois, tenue à chaque écriture) ;
 * un autre onglet qui écrit la fait relire (l'événement storage). Le stockage refusé (navigation privée, réglages) : la copie
 * de l'onglet tient lieu de tout, pour cette page.
 */
const ABONNES = new Set<() => void>();
const COPIE = new Map<string, string | null>();
function suivre(f: () => void) {
  const autreOnglet = (e: StorageEvent) => {
    if (e.key === null) COPIE.clear();
    else COPIE.delete(e.key);
    f();
  };
  ABONNES.add(f);
  window.addEventListener("popstate", f);
  window.addEventListener("storage", autreOnglet);
  return () => {
    ABONNES.delete(f);
    window.removeEventListener("popstate", f);
    window.removeEventListener("storage", autreOnglet);
  };
}
const prevenir = () => ABONNES.forEach((f) => f());
function lire(cle: string): string | null {
  if (!COPIE.has(cle)) {
    let v: string | null = null;
    try {
      v = localStorage.getItem(cle);
    } catch {
      // refusé : rien de gardé
    }
    COPIE.set(cle, v);
  }
  return COPIE.get(cle) ?? null;
}
function ecrire(cle: string, v: string) {
  COPIE.set(cle, v);
  try {
    localStorage.setItem(cle, v);
  } catch {
    // plein ou refusé : gardée dans la copie de l'onglet seulement
  }
  prevenir();
}
const useGarde = (cle: string) => useSyncExternalStore(suivre, () => lire(cle), () => undefined);
const useAdresse = () => useSyncExternalStore(suivre, () => window.location.search, () => undefined);
type Historique = { premiersPas?: { avant?: Etape } };
/** Un nouvel écran dans l'historique du navigateur, qui sait d'où il vient (la flèche de la carte y revient par Précédent). */
function pousser(e: Etape, avant: Etape) {
  window.history.pushState({ premiersPas: { avant } } satisfies Historique, "", `?etape=${e}`);
  prevenir();
}
/** L'écran d'avant : l'entrée précédente de l'historique quand c'est lui, sinon il prend la place de l'écran en cours. */
function reculer(e: Etape) {
  if ((window.history.state as Historique | null)?.premiersPas?.avant === e) return window.history.back();
  window.history.replaceState({}, "", `?etape=${e}`);
  prevenir();
}

export function PremiersPas({ prenom, utilisateur, construction }: {
  prenom: string;
  utilisateur: string;
  /** Où en est la construction à la porte : déjà partie (7), finie (8), ou pas encore (null). Elle prime sur le navigateur. */
  construction: "7" | "8" | null;
}) {
  const router = useRouter();
  const brut = useGarde(cleReponses(utilisateur));
  const image = useGarde(cleAvatar(utilisateur));
  const adresse = useAdresse();
  const stocke = useMemo(() => lireReponses(brut), [brut]);
  const avatar = useMemo(() => (avatarValide(image) ? image : null), [image]);
  // L'écran : celui de l'adresse (Précédent, Suivant), sinon la dernière question ouverte, où l'on reprend.
  const apres = (e: Etape) => e === "7" || e === "8";
  const demandee = etapeDe(new URLSearchParams(adresse ?? "").get("etape")) ?? stocke.etape;
  // La construction ne s'ouvre qu'après « Créer mon clone » : une adresse qui y mène plus tôt reste à la dernière question.
  const lue = apres(demandee) && !apres(stocke.etape) && !construction ? stocke.etape : demandee;
  // Une construction déjà partie (un autre appareil, un rechargement) : plus de questions, l'écran de la construction.
  const etape: Etape = construction === "8" ? "8" : construction === "7" && !apres(lue) ? "7" : lue;
  const pret = brut !== undefined && adresse !== undefined;

  // À l'ouverture : rien d'un autre compte ne reste dans ce navigateur, ni des réponses de plus de trente jours.
  useEffect(() => {
    try {
      oublierPremiersPas(localStorage, utilisateur);
      if (perimees(localStorage.getItem(cleReponses(utilisateur)), Date.now())) {
        localStorage.removeItem(cleReponses(utilisateur));
        localStorage.removeItem(cleAvatar(utilisateur));
        COPIE.clear();
        prevenir();
      }
    } catch {
      // le stockage refusé : rien n'y est gardé
    }
  }, [utilisateur]);

  // L'écran de départ reçoit son adresse : Précédent y revient après les questions suivantes.
  useEffect(() => {
    if (pret && !etapeDe(new URLSearchParams(window.location.search).get("etape"))) window.history.replaceState({}, "", `?etape=${etape}`);
  }, [pret, etape]);

  // À chaque écran, le titre de la carte prend la main : un lecteur d'écran lit la nouvelle question ; la page repart du haut.
  useLayoutEffect(() => {
    if (!pret) return;
    window.scrollTo(0, 0);
    const titre = document.querySelector<HTMLElement>("[data-premiers-pas] h1");
    if (titre) {
      titre.tabIndex = -1;
      titre.focus({ preventScroll: true });
    }
  }, [pret, etape]);

  // Rien n'est dessiné avant la lecture du navigateur : aucun écran qui saute.
  if (!pret) return <Cadre question={null}>{null}</Cadre>;

  // Un avatar sans son image (le stockage plein, ou effacé) n'est pas un clone : la mascotte par défaut reprend sa place.
  const r: Reponses = { ...stocke, etape, clone: "avatar" in stocke.clone && !avatar ? { mascotte: MASCOTTE_DEFAUT } : stocke.clone };
  const enregistrer = (n: Reponses, e: Etape) => ecrire(cleReponses(utilisateur), JSON.stringify({ ...n, etape: e, le: Date.now() }));
  /** Garder une réponse : à chaque geste, sans changer d'écran. */
  const garder = (n: Reponses) => enregistrer(n, stocke.etape);
  /** Avancer : l'écran d'après devient celui où reprendre, et a sa place dans l'historique. */
  const avancer = (n: Reponses, e: Etape) => {
    enregistrer(n, e);
    pousser(e, etape);
  };
  /** La question finie (répondue ou passée) : l'écran d'après, ou, après la dernière question codée, le logiciel. */
  const finir = (numero: number, passee: boolean, n: Reponses = r) => {
    const apres = noterPassee(n, numero, passee);
    const e = suivante(etape);
    if (e) return avancer(apres, e);
    garder(apres);
    router.replace("/clone");
  };
  /** La flèche de retour : la question d'avant, sans rien oublier de celles d'après. */
  const retour = () => {
    const e = precedente(etape);
    if (e) reculer(e);
  };

  const mascotte = "mascotte" in r.clone ? r.clone.mascotte : null;
  const numero = question(etape);
  const scene = mascotte && numero ? SCENES[mascotte][numero] : undefined;
  const nom = "mascotte" in r.clone ? r.clone.mascotte : r.clone.nom;

  let ecran: React.ReactNode;
  switch (etape) {
    case "1":
      ecran = (
        <ChoixClone
          prenom={prenom}
          choisi={mascotte}
          choisir={(m) => garder({ ...r, clone: { mascotte: m } })}
          versAvatar={() => avancer(r, "1b")}
          continuer={() => avancer(r, "2")}
        />
      );
      break;
    case "1b":
      ecran = (
        <Avatar
          image={avatar}
          nom={r.nomAvatar}
          retour={retour}
          continuer={(img, nom) => {
            ecrire(cleAvatar(utilisateur), img);
            avancer({ ...r, clone: { avatar: true, nom }, nomAvatar: nom }, "2");
          }}
        />
      );
      break;
    case "2":
      ecran = (
        <Travail
          scene={scene}
          texte={r.travail}
          ecrire={(travail) => garder({ ...r, travail })}
          retour={retour}
          passer={() => finir(2, true)}
          continuer={() => finir(2, !r.travail.trim())}
        />
      );
      break;
    case "3": {
      const basculer = (c: Corvee) => garder({ ...r, corvees: r.corvees.includes(c) ? r.corvees.filter((x) => x !== c) : [...r.corvees, c] });
      ecran = (
        <Corvees
          scene={scene}
          choisies={r.corvees}
          basculer={basculer}
          autre={r.corveeAutre}
          ecrireAutre={(corveeAutre) => garder({ ...r, corveeAutre })}
          retour={retour}
          passer={() => finir(3, true)}
          continuer={() => finir(3, !r.corvees.length && !r.corveeAutre.trim())}
        />
      );
      break;
    }
    case "4":
      ecran = (
        <Outils
          scene={scene}
          choisis={r.outils}
          basculer={(o) => garder({ ...r, outils: r.outils.includes(o) ? r.outils.filter((x) => x !== o) : [...r.outils, o] })}
          corvees={r.corvees}
          retour={retour}
          passer={() => finir(4, true)}
          continuer={() => finir(4, !r.outils.length)}
        />
      );
      break;
    case "5":
      ecran = (
        <Ecriture
          scene={scene}
          longueur={r.longueur}
          adresse={r.adresse}
          exemple={r.exemple}
          changer={(c) => garder({ ...r, ...c })}
          retour={retour}
          passer={() => finir(5, true)}
          continuer={() => finir(5, false)}
        />
      );
      break;
    case "6": {
      const basculer = (x: Regle) => garder({ ...r, regles: r.regles.includes(x) ? r.regles.filter((y) => y !== x) : [...r.regles, x] });
      ecran = (
        <Regles
          scene={scene}
          choisies={r.regles}
          basculer={basculer}
          autre={r.regleAutre}
          ecrireAutre={(regleAutre) => garder({ ...r, regleAutre })}
          retour={retour}
          // « Passer » garde les limites sûres (envoyer, payer, supprimer attendent votre accord), sans fenêtre (toile v270).
          passer={() => finir(6, true, passerRegles(r))}
          creer={() => finir(6, false)}
        />
      );
      break;
    }
    case "7":
      ecran = (
        <Construire
          nom={nom}
          mascotte={mascotte}
          avatar={"avatar" in r.clone ? avatar : null}
          // Les réponses partent une fois : pas si la porte a déjà sa construction.
          envoyer={
            construction
              ? null
              : async () => {
                  const x = await fetch("/api/clone/premiers-pas", {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ reponses: r, ...("avatar" in r.clone ? { avatar } : {}) }),
                  }).catch(() => null);
                  return x?.ok ? ((await x.json().catch(() => null)) as EtatConstruction | null) : null;
                }
          }
          pret={() => avancer(r, "8")}
        />
      );
      break;
    case "8":
      ecran = (
        <Pret
          prenom={prenom}
          nom={nom}
          mascotte={mascotte}
          avatar={"avatar" in r.clone ? avatar : null}
          outils={r.outils}
          entrer={async () => {
            const x = await fetch("/api/clone/premiers-pas/terminer", { method: "POST" }).catch(() => null);
            if (!x?.ok) return TC.erreurGenerale;
            // Les réponses ont servi : rien ne reste dans le navigateur. Une vraie navigation vers le logiciel.
            try {
              oublierPremiersPas(localStorage);
            } catch {
              // le stockage refusé : rien n'y était gardé
            }
            window.location.replace("/clone");
            return null;
          }}
        />
      );
      break;  }

  return (
    <Cadre question={numero}>
      {/* Une clé par écran : chaque question part de son propre état (le champ, l'image, l'erreur). */}
      <div key={etape} className="contents">
        {ecran}
      </div>
    </Cadre>
  );
}
