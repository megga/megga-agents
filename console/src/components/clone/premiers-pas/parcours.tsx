"use client";

import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useSyncExternalStore } from "react";
import {
  avatarValide,
  cleAvatar,
  cleReponses,
  type Corvee,
  type Etape,
  etapeDe,
  lireReponses,
  noterPassee,
  precedente,
  question,
  type Reponses,
  suivante,
} from "@/lib/clone-premiers-pas";
import { Cadre } from "./cadre";
import { Avatar, ChoixClone, Corvees, Travail } from "./questions";
import { SCENES } from "./scenes";

// Le parcours de l'onboarding (lot 6 de l'audit) : un écran par question, dans une seule page. Les réponses sont gardées dans
// le navigateur à chaque geste (une clé par compte), retrouvées en revenant en arrière ou à la connexion suivante, qui reprend à
// la dernière question ouverte (toile v270, validé par Julien) ; elles partent au clone en une fois à « Créer mon clone »
// (décision C du 30.11.2026). Chaque écran a son adresse (?etape=2) : le bouton Précédent du navigateur revient à la question
// d'avant, comme la flèche de la carte.

/**
 * Le stockage du navigateur et l'adresse de la page, lus comme des sources extérieures (useSyncExternalStore) : rien au rendu du
 * serveur (undefined), la valeur du navigateur ensuite. Le stockage peut être refusé (navigation privée, réglages) : la réponse
 * reste alors en mémoire, pour cette page.
 */
const ABONNES = new Set<() => void>();
const MEMOIRE = new Map<string, string>();
function suivre(f: () => void) {
  ABONNES.add(f);
  window.addEventListener("popstate", f);
  return () => {
    ABONNES.delete(f);
    window.removeEventListener("popstate", f);
  };
}
const prevenir = () => ABONNES.forEach((f) => f());
function lire(cle: string): string | null {
  if (MEMOIRE.has(cle)) return MEMOIRE.get(cle) ?? null;
  try {
    return localStorage.getItem(cle);
  } catch {
    return null;
  }
}
function ecrire(cle: string, v: string) {
  MEMOIRE.set(cle, v);
  try {
    localStorage.setItem(cle, v);
  } catch {
    // plein ou refusé : gardée en mémoire seulement
  }
  prevenir();
}
const useGarde = (cle: string) => useSyncExternalStore(suivre, () => lire(cle), () => undefined);
const useAdresse = () => useSyncExternalStore(suivre, () => window.location.search, () => undefined);
/** Un nouvel écran dans l'historique du navigateur (Précédent y revient). */
function pousser(e: Etape) {
  window.history.pushState(null, "", `?etape=${e}`);
  prevenir();
}

export function PremiersPas({ prenom, utilisateur }: { prenom: string; utilisateur: string }) {
  const router = useRouter();
  const brut = useGarde(cleReponses(utilisateur));
  const image = useGarde(cleAvatar(utilisateur));
  const adresse = useAdresse();
  const stocke = useMemo(() => lireReponses(brut), [brut]);
  // L'écran : celui de l'adresse (Précédent, Suivant), sinon la dernière question ouverte, où l'on reprend.
  const etape = etapeDe(new URLSearchParams(adresse ?? "").get("etape")) ?? stocke.etape;
  const pret = brut !== undefined && adresse !== undefined;

  // L'écran de départ reçoit son adresse : Précédent y revient après les questions suivantes.
  useEffect(() => {
    if (pret && !etapeDe(new URLSearchParams(window.location.search).get("etape"))) window.history.replaceState(null, "", `?etape=${etape}`);
  }, [pret, etape]);

  // À chaque écran, le titre prend la main : un lecteur d'écran lit la nouvelle question, et la page repart du haut.
  useLayoutEffect(() => {
    if (!pret) return;
    window.scrollTo(0, 0);
    const titre = document.querySelector<HTMLElement>("main h1");
    if (titre) {
      titre.tabIndex = -1;
      titre.focus({ preventScroll: true });
    }
  }, [pret, etape]);

  // Rien n'est dessiné avant la lecture du navigateur : aucun écran qui saute.
  if (!pret) return <Cadre question={null}>{null}</Cadre>;

  const r: Reponses = { ...stocke, etape };
  const avatar = avatarValide(image) ? image : null;
  /** Garder une réponse : à chaque geste, sans changer d'écran. */
  const garder = (n: Reponses) => ecrire(cleReponses(utilisateur), JSON.stringify({ ...n, etape: stocke.etape }));
  /** Avancer : l'écran d'après devient celui où reprendre, et a sa place dans l'historique. */
  const avancer = (n: Reponses, e: Etape) => {
    ecrire(cleReponses(utilisateur), JSON.stringify({ ...n, etape: e }));
    pousser(e);
  };
  /** La question finie (répondue ou passée) : l'écran d'après, ou, après la dernière question codée, le logiciel. */
  const finir = (numero: number, passee: boolean) => {
    const apres = noterPassee(r, numero, passee);
    const e = suivante(etape);
    if (e) return avancer(apres, e);
    garder(apres);
    router.replace("/clone");
  };
  /** La flèche de retour : la question d'avant, sans rien oublier de celles d'après. */
  const retour = () => {
    const e = precedente(etape);
    if (e) pousser(e);
  };

  const mascotte = "mascotte" in r.clone ? r.clone.mascotte : null;
  const scene = mascotte ? SCENES[mascotte][question(etape)] : undefined;

  let ecran: React.ReactNode;
  switch (etape) {
    case "1":
      ecran = (
        <ChoixClone
          prenom={prenom}
          choisi={mascotte}
          choisir={(m) => garder({ ...r, clone: { mascotte: m } })}
          versAvatar={() => pousser("1b")}
          continuer={() => avancer(r, "2")}
        />
      );
      break;
    case "1b":
      ecran = (
        <Avatar
          image={avatar}
          nom={"nom" in r.clone ? r.clone.nom : ""}
          retour={retour}
          continuer={(img, nom) => {
            ecrire(cleAvatar(utilisateur), img);
            avancer({ ...r, clone: { avatar: true, nom } }, "2");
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
  }

  return (
    <Cadre question={question(etape)}>
      {/* Une clé par écran : chaque question part de son propre état (le champ, l'image, l'erreur). */}
      <div key={etape} className="contents">
        {ecran}
      </div>
    </Cadre>
  );
}
