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
import { ecrire, lire, oublierGarde, prevenir, suivre } from "./garde";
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
  /** Le clone tel que la porte le garde, quand la construction est partie : il prime sur le navigateur (un autre appareil). */
  profil: Profil | null;
}) {
  const router = useRouter();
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
  const etape: Etape = verrou === "8" ? "8" : verrou === "7" ? (lue === "8" ? "8" : "7") : lue;
  const pret = brut !== undefined && adresse !== undefined;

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
  const enregistrer = (n: Reponses, e: Etape) => ecrire(cleReponses(utilisateur), date({ ...n, etape: e }));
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
  /** Un écran qui prend la place du précédent dans l'historique (la construction : Précédent n'y revient pas). */
  const remplacer = (n: Reponses, e: Etape) => {
    enregistrer(n, e);
    window.history.replaceState({}, "", `?etape=${e}`);
    prevenir();
  };
  /** La flèche de retour : la question d'avant, sans rien oublier de celles d'après. */
  const retour = () => {
    const e = precedente(etape);
    if (e) reculer(e);
  };

  // Le clone : celui de la porte une fois la construction partie (il prime), sinon celui des réponses.
  const duClone = construction && profil ? profil : null;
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
          choisir={(m) => garder({ ...r, clone: { mascotte: m } })}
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
          nom={nom}
          mascotte={mascotte}
          avatar={visage}
          // Les réponses partent une fois : pas si elles sont déjà parties.
          envoyer={
            construction || r.envoye
              ? null
              : async (): Promise<Envoi> => {
                  const x = await fetch("/api/clone/premiers-pas", {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ reponses: r, ...("avatar" in r.clone ? { avatar } : {}) }),
                  }).catch(() => null);
                  const corps = (await x?.json().catch(() => null)) as (EtatConstruction & { erreur?: string }) | null;
                  if (x?.status === 400) return { refus: corps?.erreur ?? TC.erreurChamps };
                  if (!x?.ok || !corps) return { panne: true };
                  remplacer({ ...r, envoye: true }, "7");
                  return { etat: corps };
                }
          }
          pret={() => remplacer({ ...r, envoye: true }, "8")}
          // Un refus du clone (une réponse qu'il ne prend pas) : retour aux questions, à la dernière.
          revenir={() => remplacer({ ...r, envoye: false }, "6")}
        />
      );
      break;
    case "8":
      ecran = (
        <Pret
          prenom={prenom}
          nom={nom}
          mascotte={mascotte}
          avatar={visage}
          // Rien d'une question passée : les outils ne sont montrés que s'ils sont partis au clone (Q10).
          outils={r.passees.includes(4) ? [] : r.outils}
          pasFini={() => remplacer(r, "7")}
          entrer={async () => {
            const x = await fetch("/api/clone/premiers-pas/terminer", { method: "POST" }).catch(() => null);
            if (!x?.ok) return TC.erreurGenerale;
            // Les réponses ont servi : rien ne reste dans le navigateur. Une vraie navigation vers le logiciel.
            oublierGarde();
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
