"use client";

import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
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
  passerRegles,
  precedente,
  question,
  type Profil,
  type Regle,
  type Reponses,
  suivante,
} from "@/lib/clone-premiers-pas";
import { TC } from "@/lib/textes-clone";
import { Cadre } from "./cadre";
import { Construire, type Envoi, type EtatConstruction } from "./construction";
import { appeler, ecrire, effacer, lire, prevenir, quitter, sortir, suivre } from "./garde";
import { Outils } from "./outils";
import { Pret } from "./pret";
import { Avatar, ChoixClone, Corvees, Ecriture, Regles, Travail } from "./questions";
import { SCENES } from "./scenes";

// Le parcours de l'onboarding (lot 6 de l'audit) : un écran par question, dans une seule page. Les réponses sont gardées dans
// le navigateur à chaque geste (une clé par compte), retrouvées en revenant en arrière ou à la connexion suivante, qui reprend à
// la dernière question ouverte (toile v270, validé par Julien) ; elles partent au clone en une fois à « Créer mon clone »
// (décision C du 30.11.2026). Chaque écran a son adresse (?etape=2) : le bouton Précédent du navigateur revient à la question
// d'avant, comme la flèche de la carte.

/** L'adresse de la page, lue comme une source extérieure : rien au rendu du serveur, la valeur du navigateur ensuite. */
const useGarde = (cle: string, utilisateur: string) => useSyncExternalStore(suivre, () => lire(cle, utilisateur), () => undefined);
const useAdresse = () => useSyncExternalStore(suivre, () => window.location.search, () => undefined);
/** Les réponses à garder, datées de leur écriture (trente jours au plus dans le navigateur). */
const date = (r: Reponses) => JSON.stringify({ ...r, le: Date.now() });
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

export function PremiersPas({ prenom, utilisateur, construction, profil }: {
  prenom: string;
  utilisateur: string;
  /** Où en est la construction à la porte : déjà partie (7), finie (8), ou pas encore (null). Elle prime sur le navigateur. */
  construction: "7" | "8" | null;
  /** Le clone tel que la porte le garde, quand la construction est partie (null si elle ne le dit pas) : il prime sur le
   * navigateur qui n'a pas envoyé lui-même (un autre appareil, des réponses effacées). */
  profil: Profil | null;
}) {
  const router = useRouter();
  // L'écran 8 venu trop tôt (la construction pas finie à la porte) : l'écran 7 reprend, même si la page disait 8.
  const [revoir, setRevoir] = useState(false);
  // La porte avait déjà une construction quand ce navigateur a envoyé (un autre appareil, ou un envoi d'avant dont la
  // réponse s'est perdue) : le verrou reste, mais le clone montré est celui de la porte, et pas les outils de ce navigateur.
  const [construitAvant, setConstruitAvant] = useState(false);
  const brut = useGarde(cleReponses(utilisateur), utilisateur);
  const image = useGarde(cleAvatar(utilisateur), utilisateur);
  const adresse = useAdresse();
  const stocke = useMemo(() => lireReponses(brut), [brut]);
  const avatar = useMemo(() => (avatarValide(image) ? image : null), [image]);
  // L'écran : celui de l'adresse (Précédent, Suivant), sinon la dernière question ouverte, où l'on reprend.
  const apres = (e: Etape) => e === "7" || e === "8";
  const demandee = etapeDe(new URLSearchParams(adresse ?? "").get("etape")) ?? stocke.etape;
  // Les réponses parties (la porte le dit, ou ce navigateur les a envoyées) : plus de retour aux questions, ni par l'adresse
  // ni par Précédent ; l'écran de la construction, ou celui du clone prêt.
  const verrou = construction ?? (stocke.envoye ? (stocke.etape === "8" ? "8" : "7") : null);
  // La construction ne s'ouvre qu'après « Créer mon clone » : une adresse qui y mène plus tôt reste à la dernière question.
  const lue = apres(demandee) && !apres(stocke.etape) && !verrou ? stocke.etape : demandee;
  // L'écran 8 se vérifie lui-même à la porte (la construction finie) ; sinon il rend la main à l'écran 7.
  const imposee: Etape = verrou === "8" ? "8" : verrou === "7" ? (lue === "8" ? "8" : "7") : lue;
  // Un avatar sans son image (le stockage plein, ou l'image perdue) avant l'envoi : son écran reprend, le prénom rempli ; il
  // ne part jamais comme une autre mascotte.
  const sansImage = "avatar" in stocke.clone && image !== undefined && !avatarValide(image) && !verrou;
  const etape: Etape = revoir && imposee === "8" ? "7" : sansImage && imposee !== "1" ? "1b" : imposee;
  const pret = brut !== undefined && adresse !== undefined;

  // L'adresse suit l'écran montré (l'écran de départ, ou celui que la construction impose) : Précédent y revient ensuite.
  useEffect(() => {
    if (pret && etapeDe(new URLSearchParams(window.location.search).get("etape")) !== etape) window.history.replaceState({}, "", `?etape=${etape}`);
  }, [pret, etape]);

  // Des réponses gardées, effacées par un autre onglet (« Entrer », la déconnexion) : le logiciel, ou la connexion ; jamais un
  // geste de plus qui les réécrirait.
  const gardees = useRef(false);
  useEffect(() => {
    if (!pret) return;
    if (brut !== null) gardees.current = true;
    else if (gardees.current) sortir("/clone");
  }, [pret, brut]);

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

  // Un avatar sans son image n'est pas un clone : à l'écran 1, la mascotte par défaut s'y montre cochée (les autres écrans
  // ramènent à l'écran 1 bis, plus haut).
  const r: Reponses = { ...stocke, etape, clone: "avatar" in stocke.clone && !avatar ? { mascotte: MASCOTTE_DEFAUT } : stocke.clone };
  const enregistrer = (n: Reponses, e: Etape) => ecrire(cleReponses(utilisateur), date({ ...n, etape: e }));
  /** Garder une réponse : à chaque geste, sans changer d'écran. */
  const garder = (n: Reponses) => enregistrer(n, stocke.etape);
  /** Avancer : l'écran d'après devient celui où reprendre, et a sa place dans l'historique. */
  const avancer = (n: Reponses, e: Etape) => {
    enregistrer(n, e);
    pousser(e, etape);
  };
  /** La question finie (répondue ou passée) : l'écran d'après (après la sixième, la construction). */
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
    window.history.replaceState({}, "", `?etape=${e}`);
    prevenir();
  };
  /** La flèche de retour : la question d'avant, sans rien oublier de celles d'après. */
  const retour = () => {
    const e = precedente(etape);
    if (e) reculer(e);
  };

  // Le clone : celui de la porte une fois la construction partie, pour un navigateur qui ne l'a pas envoyé lui-même ; sinon
  // celui des réponses (ce que ce navigateur a envoyé). La porte qui ne le dit pas : un clone sans nom ni visage, jamais un
  // autre que le sien.
  const deLaPorte = !!construction && (!r.envoye || construitAvant);
  const duClone = deLaPorte ? (profil ?? { nom: "", mascotte: null, avatar: false }) : null;
  /** L'onboarding fini ailleurs : rien ne reste dans le navigateur, le logiciel (une vraie navigation, l'écran figé). */
  const ailleurs = quitter;
  const mascotte = duClone ? duClone.mascotte : "mascotte" in r.clone ? r.clone.mascotte : null;
  const numero = question(etape);
  const scene = mascotte && numero ? SCENES[mascotte][numero] : undefined;
  const nom = duClone ? duClone.nom : "mascotte" in r.clone ? r.clone.mascotte : r.clone.nom;
  const visage = duClone ? (duClone.avatar ? "/api/clone/avatar" : null) : "avatar" in r.clone ? avatar : null;

  let ecran: React.ReactNode;
  switch (etape) {
    case "1":
      ecran = (
        <ChoixClone
          prenom={prenom}
          choisi={mascotte}
          choisir={(m) => {
            // Une mascotte prend la place de l'avatar : son image ne reste pas dans le navigateur.
            if (image !== null && image !== undefined) effacer(cleAvatar(utilisateur));
            garder({ ...r, clone: { mascotte: m } });
          }}
          versAvatar={() => avancer(r, "1b")}
          continuer={() => avancer(r, "2")}
        />
      );
      break;
    case "1b":
      ecran = (
        <Avatar
          // La toile ne remontre l'image que si le clone est encore l'avatar ; le prénom, lui, revient toujours.
          image={"avatar" in r.clone ? avatar : null}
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
          utilisateur={utilisateur}
          nom={nom}
          mascotte={mascotte}
          avatar={visage}
          // Les réponses partent une fois : pas si elles sont déjà parties (la console ne renvoie rien non plus).
          dejaParties={!!construction || r.envoye}
          envoyer={async (): Promise<Envoi> => {
            // Le verrou avant l'envoi : Précédent ne rouvre plus les questions, un autre onglet n'envoie pas en même temps.
            remplacer("7", { envoye: true });
            const x = await appeler(utilisateur, "/api/clone/premiers-pas", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ reponses: r, ...("avatar" in r.clone ? { avatar } : {}) }),
            });
            // Plus de session, ou celle d'un autre compte : rien n'est parti, le verrou se lève (s'il reste des réponses à
            // garder) ; l'onglet part vers le logiciel, ou la connexion.
            if (x?.status === 401) {
              if (lire(cleReponses(utilisateur), utilisateur) !== null) remplacer("6", { envoye: false });
              return { ailleurs: true };
            }
            const corps = (await x?.json().catch(() => null)) as (EtatConstruction & { erreur?: string; etape?: string; pris?: boolean }) | null;
            // Refusées : le verrou se lève, l'écran dit pourquoi et ramène à la question en cause.
            if (x?.status === 400) {
              remplacer("7", { envoye: false });
              const e = etapeDe(corps?.etape);
              return { refus: corps?.erreur ?? TC.erreurChamps, etape: e && question(e) !== null ? e : "6" };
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
            remplacer("8");
          }}
          // Un refus du clone (une réponse qu'il ne prend pas) : retour à la question en cause.
          revenir={(e) => remplacer(e, { envoye: false })}
          ailleurs={ailleurs}
        />
      );
      break;
    case "8":
      ecran = (
        <Pret
          utilisateur={utilisateur}
          prenom={prenom}
          nom={nom}
          mascotte={mascotte}
          avatar={visage}
          // Les outils, seulement s'ils sont partis au clone depuis ce navigateur, sans la question passée (Q10).
          outils={r.envoye && !construitAvant && !r.passees.includes(4) ? r.outils : []}
          pasFini={() => {
            setRevoir(true);
            remplacer("7");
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

  return (
    <Cadre question={numero}>
      {/* Une clé par écran : chaque question part de son propre état (le champ, l'image, l'erreur). */}
      <div key={etape} className="contents">
        {ecran}
      </div>
    </Cadre>
  );
}
