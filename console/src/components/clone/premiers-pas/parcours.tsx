"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import type { NomScene } from "@/components/nilo/scenes";
import {
  aGarder,
  adresseDe,
  apresEnvoi,
  avatarValide,
  cleAvatar,
  outilsEnvoyes,
  cleReponses,
  type Etape,
  etapeDe,
  etapeDeLAdresse,
  basculerOutil,
  type ChoixPortrait,
  clonePret,
  entreesPortrait,
  portraitVide,
  lireReponses,
  nomDuClone,
  noterPassee,
  NUMEROS,
  passerRegles,
  type Profil,
  type Regle,
  reglesProposees,
  type Reponses,
  suivante,
  VERSION,
} from "@/lib/clone-premiers-pas";
import { TC } from "@/lib/textes-clone";
import { Coquille, type Panneau } from "../onboarding/coquille";
import { Construire, type Envoi, type EtatConstruction } from "./construction";
import { appeler, ecrire, effacer, lire, prevenir, quitter, sortir, suivre } from "./garde";
import { Outils } from "./outils";
import { Portrait } from "./portrait";
import { Presentation } from "./presentation";
import { Avatar, ChoixClone, Regles, Travail } from "./questions";

// Le parcours de l'onboarding K après l'inscription (pré-production du 20.12.2026) : la présentation du clone, votre métier, vos outils, votre clone (et
// son avatar), ses limites, puis le portrait et la construction ; finie, l'onboarding se termine et mène à « Votre essai » ou
// au logiciel (lot O6). Chaque écran a son adresse (/clone/premiers-pas/metier…) et sa place dans l'historique : le bouton
// Précédent du navigateur revient à l'écran d'avant, avec ses réponses. Elles sont gardées dans le navigateur à chaque geste
// (une clé par compte, version 3) ; /clone/premiers-pas seule reprend là où l'on s'était arrêté. Elles partent au clone en une
// fois, à l'arrivée au portrait (décision C du 30.11.2026), dans la forme K du contrat O3.

/** Les réponses gardées, lues comme une source extérieure : rien au rendu du serveur, la valeur du navigateur ensuite. */
const useGarde = (cle: string, utilisateur: string) => useSyncExternalStore(suivre, () => lire(cle, utilisateur), () => undefined);
const useChemin = () => useSyncExternalStore(suivre, () => window.location.pathname, () => undefined);
/** Un nouvel écran dans l'historique du navigateur. */
function pousser(e: Etape) {
  window.history.pushState({}, "", adresseDe(e));
  prevenir();
}

/** Les réponses gardées pour ce compte, l'écran où reprendre, à l'heure du geste. */
function garderPour(utilisateur: string, n: Reponses, e: Etape) {
  ecrire(cleReponses(utilisateur), aGarder({ ...n, etape: e }, Date.now()));
}

/** La place d'un écran dans la liste des étapes, et son dégradé (la pré-production) ; la liste est celle de K, même pour un
 * compte du repli par e-mail. */
const PLACE: Record<Exclude<Etape, "presentation">, { ici: number; panneau: Panneau }> = {
  metier: { ici: 2, panneau: "eau" },
  outils: { ici: 3, panneau: "lilas" },
  clone: { ici: 4, panneau: "lilas" },
  avatar: { ici: 4, panneau: "lilas" },
  limites: { ici: 5, panneau: "rose" },
  portrait: { ici: 6, panneau: "rose" },
};
/** La scène de Nilo porte le nom de l'écran ; le portrait en a deux, ses choix puis la construction. */
const sceneDe = (e: Etape, enConstruction: boolean): NomScene => (e === "portrait" && enConstruction ? "construction" : e);
/** Ce que la coquille dit d'un écran : sa place dans la liste des étapes ; la présentation n'y est pas, son onglet a son nom. */
const placeDe = (e: Etape) =>
  e === "presentation" ? ({ onglet: TC.premiersPas.presentation.onglet, panneau: "lilas" } as const) : { liste: TC.onboarding.listeK, ...PLACE[e] };

export function PremiersPas({ utilisateur, construction, profil, adresse }: {
  utilisateur: string;
  /** La construction déjà partie à la porte (portrait), finie ou non, ou pas encore (null). Elle prime sur le navigateur. */
  construction: "portrait" | null;
  /** Le clone tel que la porte le garde, quand la construction est partie (null si elle ne le dit pas) : il prime sur le
   * navigateur qui n'a pas envoyé lui-même (un autre appareil, des réponses effacées). */
  profil: Profil | null;
  /** L'écran que l'adresse demandée au serveur nomme (null : l'adresse seule), pour la coquille d'avant la lecture du navigateur. */
  adresse: Etape | null;
}) {
  const router = useRouter();
  // La porte avait déjà une construction quand ce navigateur a envoyé (un autre appareil, ou un envoi d'avant dont la
  // réponse s'est perdue) : le verrou reste, mais le clone montré est celui de la porte, et pas les outils de ce navigateur.
  const [construitAvant, setConstruitAvant] = useState(false);
  // Un refus du clone se lit au portrait, à cette entrée de l'historique seulement : l'écran gardé est déjà la question en
  // cause, et Précédent puis Suivant y mènent sans renvoyer les mêmes réponses.
  const [refuse, setRefuse] = useState(false);
  // « Continuer » au Portrait (écran 7, lot O5b) : ses choix (null : rien à envoyer) ; la construction vient ensuite.
  const [choix, setChoix] = useState<{ c: ChoixPortrait | null } | null>(null);
  const brut = useGarde(cleReponses(utilisateur), utilisateur);
  const image = useGarde(cleAvatar(utilisateur), utilisateur);
  const chemin = useChemin();
  const stocke = useMemo(() => lireReponses(brut), [brut]);
  const avatar = useMemo(() => (avatarValide(image) ? image : null), [image]);
  // L'écran : celui de l'adresse (Précédent, Suivant), sinon le dernier ouvert, où l'on reprend.
  const nommee = etapeDeLAdresse(chemin);
  const demandee: Etape = nommee ?? stocke.etape;
  // Les réponses parties (la porte le dit, ou ce navigateur les a envoyées) : plus de retour aux questions, ni par l'adresse
  // ni par Précédent ; la construction.
  const verrou = construction ?? (stocke.envoye ? "portrait" : null);
  // La construction ne s'ouvre qu'après « Créer mon clone » : une adresse qui y mène plus tôt reste au dernier écran ouvert.
  const lue = apresEnvoi(demandee) && !apresEnvoi(stocke.etape) && !verrou ? stocke.etape : demandee;
  const imposee: Etape = verrou ?? lue;
  // Un avatar sans son image (le stockage plein, ou l'image perdue) avant l'envoi : son écran reprend avant les limites, le
  // prénom rempli ; il ne part jamais comme une autre mascotte.
  const sansImage = !!stocke.clone && "avatar" in stocke.clone && image !== undefined && !avatarValide(image) && !verrou;
  const etape: Etape = refuse && nommee === "portrait" ? "portrait" : sansImage && imposee === "limites" ? "avatar" : imposee;
  const pret = brut !== undefined && chemin !== undefined;
  // Une autre adresse (Précédent) : le refus ne se lit plus.
  const [cheminVu, setCheminVu] = useState(chemin);
  if (chemin !== cheminVu) {
    setCheminVu(chemin);
    setRefuse(false);
    setChoix(null);
  }

  // L'adresse suit l'écran montré (l'écran de départ, ou celui que la construction impose) : Précédent y revient ensuite.
  useEffect(() => {
    if (pret && window.location.pathname !== adresseDe(etape)) window.history.replaceState({}, "", adresseDe(etape));
  }, [pret, etape]);

  // Des réponses gardées, effacées par un autre onglet (la fin de l'onboarding, la déconnexion) : le logiciel, ou la connexion ;
  // jamais un geste de plus qui les réécrirait.
  const gardees = useRef(false);
  useEffect(() => {
    if (!pret) return;
    if (brut !== null) gardees.current = true;
    else if (gardees.current) sortir("/clone");
  }, [pret, brut]);

  // À chaque écran, la page repart du haut ; le titre prend la main (la coquille, Ecran).
  useEffect(() => {
    if (pret) window.scrollTo(0, 0);
  }, [pret, etape]);

  // Une mascotte prend la place de l'avatar : l'image importée ne reste pas dans le navigateur une fois l'écran du clone
  // quitté, par « Continuer » ou Précédent. Pas au choix de la mascotte, pour qu'une flèche dans le groupe des mascottes ne
  // perde pas l'image.
  const estMascotte = !!stocke.clone && "mascotte" in stocke.clone;
  useEffect(() => {
    if (pret && estMascotte && etape !== "clone" && etape !== "avatar" && image !== null && image !== undefined) effacer(cleAvatar(utilisateur));
  }, [pret, estMascotte, etape, image, utilisateur]);

  // Rien n'est dessiné avant la lecture du navigateur : la coquille de l'écran que l'adresse nomme, sans son contenu. Sur un
  // téléphone, le dégradé de la présentation dépend de la hauteur de sa carte : elle tient déjà sa place, sans se montrer.
  if (!pret) {
    return adresse ? (
      <Coquille {...placeDe(adresse)} scene={sceneDe(adresse, !!construction)}>
        {adresse === "presentation" && (
          <div className="invisible contents">
            <Presentation bulle={false} />
          </div>
        )}
      </Coquille>
    ) : (
      <div className="onboarding" />
    );
  }

  // Un avatar sans son image n'est pas un clone : à son écran, rien n'est choisi.
  const r: Reponses = { ...stocke, etape, clone: stocke.clone && "avatar" in stocke.clone && !avatar ? null : stocke.clone };
  const enregistrer = (n: Reponses, e: Etape) => garderPour(utilisateur, n, e);
  /** Garder une réponse : à chaque geste, sans changer d'écran. Une question ouverte par son adresse, sans la présentation :
   * c'est elle qu'on reprend. */
  const garder = (n: Reponses) => enregistrer(n, stocke.etape === "presentation" ? etape : stocke.etape);
  /** Avancer : l'écran d'après devient celui où reprendre, et a sa place dans l'historique. */
  const avancer = (n: Reponses, e: Etape) => {
    enregistrer(n, e);
    pousser(e);
  };
  /** La question finie (répondue ou passée) : l'écran d'après (après les limites, la construction). */
  const finir = (numero: number, passee: boolean, n: Reponses = r) => {
    const e = suivante(etape);
    if (e) avancer(noterPassee(n, numero, passee), e);
  };
  /**
   * Un écran qui prend la place du précédent dans l'historique (la construction : Précédent n'y revient pas). Appelé après une
   * attente (l'envoi, la construction relue), il part des réponses gardées à cet instant, jamais de celles d'un rendu passé.
   */
  const remplacer = (e: Etape, x: Partial<Reponses> = {}) => {
    enregistrer({ ...lireReponses(lire(cleReponses(utilisateur), utilisateur)), ...x }, e);
    window.history.replaceState({}, "", adresseDe(e));
    prevenir();
  };

  // Le clone : celui de la porte une fois la construction partie, pour un navigateur qui ne l'a pas envoyé lui-même ; sinon
  // celui des réponses (ce que ce navigateur a envoyé). La porte qui ne le dit pas : un clone sans nom ni visage, jamais un
  // autre que le sien.
  const deLaPorte = !!construction && (!r.envoye || construitAvant);
  const duClone = deLaPorte ? (profil ?? { nom: "", mascotte: null, avatar: false }) : null;
  /** L'onboarding fini ailleurs : rien ne reste dans le navigateur, le logiciel (une vraie navigation, l'écran figé). */
  const ailleurs = quitter;
  const mascotte = duClone ? duClone.mascotte : r.clone && "mascotte" in r.clone ? r.clone.mascotte : null;
  const nom = duClone ? duClone.nom : nomDuClone(r);
  const visage = duClone ? (duClone.avatar ? "/api/clone/avatar" : null) : r.clone && "avatar" in r.clone ? avatar : null;

  // Le portrait, ses choix faits ou ses réponses parties : la construction.
  const enConstruction = !!(verrou || choix);
  let ecran: React.ReactNode;
  switch (etape) {
    case "presentation":
      ecran = <Presentation bulle={!mascotte} commencer={() => avancer(r, "metier")} />;
      break;
    case "metier":
      ecran = (
        <Travail
          utilisateur={utilisateur}
          texte={r.travail}
          ecrire={(travail) => garder({ ...r, travail })}
          passer={() => finir(NUMEROS.metier, true)}
          continuer={(travail) => travail.trim() && finir(NUMEROS.metier, false, { ...r, travail })}
        />
      );
      break;
    case "outils":
      ecran = (
        <Outils
          choisis={r.outils}
          // Les limites suivent les outils : une règle qu'aucun outil coché ne rend plus possible sort des réponses.
          basculer={(o) => garder(basculerOutil(r, o))}
          passer={() => finir(NUMEROS.outils, true)}
          continuer={() => finir(NUMEROS.outils, !r.outils.length)}
        />
      );
      break;
    case "clone":
      ecran = (
        <ChoixClone
          choisi={r.clone && "mascotte" in r.clone ? r.clone.mascotte : null}
          avatar={!!r.clone && "avatar" in r.clone}
          nom={r.nom}
          ecrireNom={(nom) => garder({ ...r, nom })}
          choisir={(m) => garder({ ...r, clone: { mascotte: m } })}
          versAvatar={() => avancer(r, "avatar")}
          continuer={() => {
            if (!clonePret(r)) return;
            avancer(r, "limites");
          }}
        />
      );
      break;
    case "avatar":
      ecran = (
        <Avatar
          // La toile ne remontre l'image que si le clone est encore l'avatar ; le prénom, lui, revient toujours.
          image={r.clone && "avatar" in r.clone ? avatar : null}
          nom={r.nom}
          ecrireNom={(nom) => garder({ ...r, nom })}
          continuer={(img) => {
            ecrire(cleAvatar(utilisateur), img);
            avancer({ ...r, clone: { avatar: true } }, "limites");
          }}
        />
      );
      break;
    case "limites": {
      const basculer = (x: Regle) => garder({ ...r, regles: r.regles.includes(x) ? r.regles.filter((y) => y !== x) : [...r.regles, x] });
      ecran = (
        <Regles
          proposees={reglesProposees(outilsEnvoyes(r))}
          choisies={r.regles}
          basculer={basculer}
          autre={r.regleAutre}
          ecrireAutre={(regleAutre) => garder({ ...r, regleAutre })}
          // « Passer » garde les trois protections (envoyer, payer, supprimer attendent votre accord), sans fenêtre.
          passer={() => finir(NUMEROS.limites, true, passerRegles(r))}
          continuer={() => finir(NUMEROS.limites, false)}
        />
      );
      break;
    }
    case "portrait":
      ecran = !enConstruction ? (
        <Portrait utilisateur={utilisateur} {...entreesPortrait(r)} vide={portraitVide(r)} corrigerTravail={() => pousser("metier")} continuer={(c) => setChoix({ c })} />
      ) : (
        <Construire
          utilisateur={utilisateur}
          nom={nom}
          mascotte={mascotte}
          avatar={visage}
          // Les réponses partent une fois : pas si elles sont déjà parties (la console ne renvoie rien non plus).
          dejaParties={!!construction || r.envoye}
          envoyer={async (): Promise<Envoi> => {
            // Le verrou avant l'envoi : Précédent ne rouvre plus les questions, un autre onglet n'envoie pas en même temps.
            remplacer("portrait", { envoye: true });
            const x = await appeler(utilisateur, "/api/clone/premiers-pas", {
              method: "POST",
              headers: { "content-type": "application/json" },
              // Les réponses telles que le navigateur les garde (leur version : la route les relit comme lui).
              body: JSON.stringify({ reponses: { ...r, version: VERSION }, ...(r.clone && "avatar" in r.clone ? { avatar } : {}), ...(choix?.c ? { portrait: choix.c } : {}) }),
            });
            // Plus de session, ou celle d'un autre compte : rien n'est parti, le verrou se lève (s'il reste des réponses à
            // garder) ; l'onglet part vers le logiciel, ou la connexion.
            if (x?.status === 401) {
              if (lire(cleReponses(utilisateur), utilisateur) !== null) remplacer("limites", { envoye: false });
              return { ailleurs: true };
            }
            const corps = (await x?.json().catch(() => null)) as (EtatConstruction & { erreur?: string; etape?: string; pris?: boolean; code?: string }) | null;
            // Le Portrait n'est plus celui de la porte : rien n'est parti, le Portrait revient et relance son calcul.
            if (x?.status === 409 && corps?.code === "portrait_perime") {
              remplacer("portrait", { envoye: false });
              setChoix(null);
              return { ailleurs: true };
            }
            // Refusées : le verrou se lève, l'écran dit pourquoi et ramène à la question en cause.
            if (x?.status === 400) {
              const e = etapeDe(corps?.etape);
              const enCause = e && !apresEnvoi(e) ? e : "limites";
              // L'écran gardé est la question en cause (jamais la construction) ; le portrait reste montré pour dire le refus.
              flushSync(() => setRefuse(true));
              enregistrer({ ...lireReponses(lire(cleReponses(utilisateur), utilisateur)), envoye: false }, enCause);
              return { refus: corps?.erreur ?? TC.erreurChamps, etape: enCause };
            }
            if (!x?.ok || !corps) return { panne: true };
            // Construit avant (ailleurs, ou un envoi d'avant) : le verrou reste ; la page relit le clone de la porte.
            if (corps.pris === false) {
              setConstruitAvant(true);
              router.refresh();
            }
            return { etat: corps };
          }}
          // La construction finie : l'onboarding se termine ; les réponses ont servi, rien ne reste dans le navigateur. Une
          // vraie navigation vers /clone, qui mène à « Votre essai » ou au logiciel, l'écran figé.
          terminer={async () => {
            const x = await appeler(utilisateur, "/api/clone/premiers-pas/terminer", { method: "POST" });
            if (!x?.ok) return false;
            quitter();
            return true;
          }}
          // Un refus du clone (une réponse qu'il ne prend pas) : retour à la question en cause.
          revenir={(e) => remplacer(e, { envoye: false })}
          ailleurs={ailleurs}
        />
      );
      break;
  }

  // Les écrans passés sans réponse, à leur place dans la liste (métier, outils, limites).
  const passees = [
    [2, NUMEROS.metier],
    [3, NUMEROS.outils],
    [5, NUMEROS.limites],
  ]
    .filter(([, q]) => r.passees.includes(q))
    .map(([k]) => k);
  return (
    <Coquille {...placeDe(etape)} passees={passees} scene={sceneDe(etape, enConstruction)} mascotte={mascotte}>
      {/* Une clé par écran : chaque écran part de son propre état (le champ, l'image, l'erreur), et entre par sa colonne. */}
      <div key={etape} className="contents">
        {ecran}
      </div>
    </Coquille>
  );
}
