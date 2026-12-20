"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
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
import { Pret } from "./pret";
import { Avatar, ChoixClone, Regles, Travail } from "./questions";

// Le parcours de l'onboarding K après l'inscription (pré-production du 20.12.2026) : votre métier, vos outils, votre clone (et
// son avatar), ses limites, puis le portrait (la construction, puis le clone prêt). Chaque écran a son adresse
// (/clone/premiers-pas/metier…) et sa place dans l'historique : le bouton Précédent du navigateur revient à l'écran d'avant,
// avec ses réponses ; une étape faite de la liste y mène aussi. Les réponses sont gardées dans le navigateur à chaque geste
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

/** La place d'un écran dans la liste des étapes, et son dégradé (la pré-production). */
const PLACE: Record<Etape, { ici: number; panneau: Panneau }> = {
  metier: { ici: 2, panneau: "eau" },
  outils: { ici: 3, panneau: "lilas" },
  clone: { ici: 4, panneau: "lilas" },
  avatar: { ici: 4, panneau: "lilas" },
  limites: { ici: 5, panneau: "rose" },
  portrait: { ici: 6, panneau: "rose" },
  pret: { ici: 6, panneau: "rose" },
};
/** L'écran où mène une étape faite de la liste (les deux premières, l'inscription, ne mènent plus nulle part). */
const CIBLES: Partial<Record<number, Etape>> = { 2: "metier", 3: "outils", 4: "clone", 5: "limites" };

export function PremiersPas({ prenom, utilisateur, construction, profil, repli }: {
  prenom: string;
  utilisateur: string;
  /** Où en est la construction à la porte : déjà partie (portrait), finie (pret), ou pas encore (null). Elle prime sur le navigateur. */
  construction: "portrait" | "pret" | null;
  /** Le compte inscrit par e-mail (le repli) : la liste des étapes du repli. */
  repli: boolean;
  /** Le clone tel que la porte le garde, quand la construction est partie (null si elle ne le dit pas) : il prime sur le
   * navigateur qui n'a pas envoyé lui-même (un autre appareil, des réponses effacées). */
  profil: Profil | null;
}) {
  const router = useRouter();
  // Le clone prêt venu trop tôt (la construction pas finie à la porte) : la construction reprend.
  const [revoir, setRevoir] = useState(false);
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
  // Au rendu du serveur, l'adresse seule : la coquille de l'écran qu'elle nomme, sans son contenu.
  const cheminServeur = usePathname();
  const stocke = useMemo(() => lireReponses(brut), [brut]);
  const avatar = useMemo(() => (avatarValide(image) ? image : null), [image]);
  // L'écran : celui de l'adresse (Précédent, Suivant, une étape de la liste), sinon le dernier ouvert, où l'on reprend. Le
  // portrait garde son adresse : le clone prêt s'y retrouve.
  const nommee = etapeDeLAdresse(chemin);
  const demandee: Etape = nommee === "portrait" && stocke.etape === "pret" ? "pret" : (nommee ?? stocke.etape);
  // Les réponses parties (la porte le dit, ou ce navigateur les a envoyées) : plus de retour aux questions, ni par l'adresse
  // ni par Précédent ; la construction, ou le clone prêt.
  const verrou = construction ?? (stocke.envoye ? (stocke.etape === "pret" ? "pret" : "portrait") : null);
  // La construction ne s'ouvre qu'après « Créer mon clone » : une adresse qui y mène plus tôt reste au dernier écran ouvert.
  const lue = apresEnvoi(demandee) && !apresEnvoi(stocke.etape) && !verrou ? stocke.etape : demandee;
  // Le clone prêt se vérifie lui-même à la porte (la construction finie) ; sinon il rend la main à la construction.
  const imposee: Etape = verrou === "pret" ? "pret" : verrou === "portrait" ? (lue === "pret" ? "pret" : "portrait") : lue;
  // Un avatar sans son image (le stockage plein, ou l'image perdue) avant l'envoi : son écran reprend avant les limites, le
  // prénom rempli ; il ne part jamais comme une autre mascotte.
  const sansImage = !!stocke.clone && "avatar" in stocke.clone && image !== undefined && !avatarValide(image) && !verrou;
  const etape: Etape =
    refuse && nommee === "portrait" ? "portrait" : revoir && imposee === "pret" ? "portrait" : sansImage && imposee === "limites" ? "avatar" : imposee;
  const pret = brut !== undefined && chemin !== undefined;
  // Une autre adresse (Précédent, une étape) : le refus ne se lit plus.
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

  // Des réponses gardées, effacées par un autre onglet (« Entrer », la déconnexion) : le logiciel, ou la connexion ; jamais un
  // geste de plus qui les réécrirait.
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
  // quitté, par « Continuer », la liste des étapes ou Précédent. Pas au choix de la mascotte, pour qu'une flèche dans le
  // groupe des mascottes ne perde pas l'image.
  const estMascotte = !!stocke.clone && "mascotte" in stocke.clone;
  useEffect(() => {
    if (pret && estMascotte && etape !== "clone" && etape !== "avatar" && image !== null && image !== undefined) effacer(cleAvatar(utilisateur));
  }, [pret, estMascotte, etape, image, utilisateur]);

  const liste = repli ? TC.onboarding.listeR : TC.onboarding.listeK;
  // Rien n'est dessiné avant la lecture du navigateur : la coquille de l'écran que l'adresse nomme, sans son contenu.
  if (!pret) {
    const vue = etapeDeLAdresse(cheminServeur);
    return vue ? <Coquille liste={liste} ici={PLACE[vue].ici} panneau={PLACE[vue].panneau} /> : <div className="onboarding" />;
  }

  // Un avatar sans son image n'est pas un clone : à son écran, rien n'est choisi.
  const r: Reponses = { ...stocke, etape, clone: stocke.clone && "avatar" in stocke.clone && !avatar ? null : stocke.clone };
  const enregistrer = (n: Reponses, e: Etape) => garderPour(utilisateur, n, e);
  /** Garder une réponse : à chaque geste, sans changer d'écran. */
  const garder = (n: Reponses) => enregistrer(n, stocke.etape);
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
  /** Une étape faite de la liste : son écran, avec ses réponses ; aucune une fois les réponses parties. */
  const aller = (k: number) => {
    const cible = CIBLES[k];
    return cible && !verrou ? () => pousser(cible) : null;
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

  let ecran: React.ReactNode;
  switch (etape) {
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
      ecran = !verrou && !choix ? (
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
          pret={() => {
            setRevoir(false);
            remplacer("pret");
          }}
          // Un refus du clone (une réponse qu'il ne prend pas) : retour à la question en cause.
          revenir={(e) => remplacer(e, { envoye: false })}
          ailleurs={ailleurs}
        />
      );
      break;
    case "pret":
      ecran = (
        <Pret
          utilisateur={utilisateur}
          prenom={prenom}
          nom={nom}
          mascotte={mascotte}
          avatar={visage}
          // Les outils, seulement s'ils sont partis au clone depuis ce navigateur, sans la question passée (Q10).
          outils={r.envoye && !construitAvant && !r.passees.includes(NUMEROS.outils) ? r.outils : []}
          pasFini={() => {
            setRevoir(true);
            remplacer("portrait");
          }}
          ailleurs={ailleurs}
          entrer={async () => {
            const x = await appeler(utilisateur, "/api/clone/premiers-pas/terminer", { method: "POST" });
            if (!x?.ok) return TC.erreurGenerale;
            // Les réponses ont servi : rien ne reste dans le navigateur. Une vraie navigation vers le logiciel, l'écran figé.
            quitter();
            return null;
          }}
        />
      );
      break;
  }

  const place = PLACE[etape];
  // Les écrans passés sans réponse, à leur place dans la liste (métier, outils, limites).
  const passees = [
    [2, NUMEROS.metier],
    [3, NUMEROS.outils],
    [5, NUMEROS.limites],
  ]
    .filter(([, q]) => r.passees.includes(q))
    .map(([k]) => k);
  return (
    <Coquille liste={liste} ici={place.ici} passees={passees} panneau={place.panneau} aller={aller}>
      {/* Une clé par écran : chaque écran part de son propre état (le champ, l'image, l'erreur), et entre par sa colonne. */}
      <div key={etape} className="contents">
        {ecran}
      </div>
    </Coquille>
  );
}
