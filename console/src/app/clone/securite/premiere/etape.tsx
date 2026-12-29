"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ceQuiSArrete } from "@/app/clone/(logiciel)/reglages/confidentialite";
import { useAttentePreuve } from "@/components/clone/avec-preuve";
import { retenirCompteOnglet } from "@/components/clone/compte-onglet";
import { useChemin, useRecherche } from "@/components/clone/onboarding/chemin";
import { Coquille, LienDiscret } from "@/components/clone/onboarding/coquille";
import { useSuppression } from "@/components/clone/suppression";
import { reagir } from "@/components/nilo/vivant";
import { TS } from "@/lib/admin/textes-securite";
import { authClient } from "@/lib/auth-client";
import type { Manque } from "@/lib/clone-facteur";
import { navigateurDe } from "@/lib/navigateur";
import { type Facteurs, PREUVE_ATTENDUE } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";
import { avancer, type EtatEtape, remplacer, revenir, type Vue, vueDe, vueJuste } from "./adresses";
import { Codes, CodesNotes } from "./codes";
import { Identite } from "./identite";
import { CodeQr, MotDePasseAppli } from "./mise-en-place";
import { PremiereFois } from "./premiere-fois";
import { ConfirmerSuppression, RaisonDepart } from "./suppression";

// L'étape de sécurité d'un clone, dans la coquille de l'onboarding (maquette validée par Julien le 22.12.2026). Tout est dans
// la carte, sans fenêtre ; un temps, une adresse (adresses.ts), et le bouton Précédent du navigateur revient au temps d'avant.
// Facultative après une inscription publique (« Passer »), obligatoire pour un clone ouvert depuis le compte d'une entreprise :
// - « Sécurisez votre compte » : la clé d'accès (le navigateur la demande), ou l'application ;
// - l'application : le mot de passe, le code QR et son premier code ;
// - les codes de secours, après l'application, ou après la clé quand l'étape est obligatoire ; leur bouton se
//   tient 3 secondes, et « Avez-vous noté… » ne vient que pour un clic qui ne peut pas l'être (lib/appui-long.ts) ;
// - « Confirmez votre identité » : les moyens du compte, quand cette session n'en a donné aucun ; ou la preuve qu'un geste
//   attend (plus de 10 minutes après l'inscription), qui repart ensuite de lui-même ;
// - la suppression du clone ou du compte : la raison, la confirmation, le code reçu par e-mail.
// Le code QR et les codes de secours ne vivent que dans la mémoire de cette page : rechargée, le code QR se redemande, et les
// codes de secours se revoient dans Sécurité.

const SANS_FACTEUR: Facteurs = { cle: false, code: false };
type Refus = { texte: string; champ: boolean };

/** Un refus de Better Auth : le mauvais mot de passe ou le mauvais code se disent sous leur champ, trop d'essais et une panne en clair. */
function refusDe(e: { code?: string; status?: number } | null, attendu: string, phrase: string): Refus {
  if (e?.code === attendu) return { texte: phrase, champ: true };
  if (e?.status === 401) return { texte: TC.sessionExpiree, champ: false };
  return { texte: e?.status === 429 ? TC.erreurTropDeDemandes : TC.erreurGenerale, champ: false };
}
/** Une réponse du client de Better Auth ; une coupure du réseau se dit comme une panne. */
async function demander<T>(appel: () => Promise<{ data?: T | null; error?: unknown }>) {
  const { data = null, error = null } = await appel().catch(() => ({ data: null, error: {} }));
  return { data, error: error as { code?: string; status?: number } | null };
}
/** Un temps de plus, rendu d'un coup avec ce qu'il lui faut (`poser`) : l'un sans l'autre, l'adresse serait corrigée. */
const avancerAvec = (v: Vue, poser: () => void) =>
  flushSync(() => {
    poser();
    avancer(v);
  });
const reprendreChamp = (id: string) => requestAnimationFrame(() => document.getElementById(id)?.focus());

export function EtapeSecurite({ utilisateur, obligatoire, manque, facteurs, motDePasse, espace, supprimer, adresse = null }: {
  /** Le compte que l'écran montre. */
  utilisateur: string;
  obligatoire: boolean;
  manque: Manque;
  facteurs: Facteurs;
  motDePasse: boolean;
  /** L'espace de l'entreprise, qui reste ouvert. */
  espace: string | null;
  /** Ce qui s'arrête avec le clone, et s'il part seul ; null : la suppression n'est pas proposée ici. */
  supprimer: { abonnement: Parameters<typeof ceQuiSArrete>[0]; cloneSeul: boolean } | null;
  /** L'adresse demandée au serveur, sa recherche comprise, pour le premier rendu. */
  adresse?: string | null;
}) {
  // Hors du logiciel, l'écran dit lui-même le compte de l'onglet : la clé, l'application, les codes, la preuve et la
  // suppression n'agissent que sur lui (components/clone/compte-onglet.ts).
  useLayoutEffect(() => retenirCompteOnglet(utilisateur), [utilisateur]);
  // L'adresse perd sa requête au temps suivant : lue une fois.
  const requete = useRecherche(adresse);
  const [ignore] = useState(() => requete.get("parrainage") === "ignore");
  // La clé posée ici : le compte attend ses codes, sans relire la page.
  const [attend, setAttend] = useState<EtatEtape["attend"]>(manque);
  const [mdp, setMdp] = useState("");
  const [appli, setAppli] = useState<{ uri: string; codes: string[] } | null>(null);
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [codesEnRoute, setCodesEnRoute] = useState(true);
  const [refus, setRefus] = useState<Refus | null>(null);
  const [envoi, setEnvoi] = useState<"cle" | "autre" | null>(null);
  const [preuve, setPreuve] = useState(false);
  // La page s'en va : son dernier écran reste, pris, et les secrets sont déjà oubliés.
  const [partie, setPartie] = useState<Vue | null>(null);
  const occupe = envoi !== null || partie !== null;
  const { apres, setApres, poster, demanderPreuve } = useAttentePreuve();
  // « Annuler » pendant la vérification de l'identité : ce qu'elle devait permettre ne part plus.
  const annule = useRef(false);
  const suppression = useSuppression({
    cloneSeul: supprimer?.cloneSeul ?? false,
    demanderPreuve: () => {
      annule.current = false;
      avancerAvec("preuve", () => setPreuve(true));
    },
    partir: () => setPartie(vue),
  });

  const chemin = useChemin(adresse);
  const demandee = vueDe(chemin);
  const vue: Vue =
    partie ??
    vueJuste(demandee ?? "depart", {
      attend,
      motDePasse,
      qr: appli !== null,
      codes: codes !== null,
      geste: apres !== null,
      supprimable: supprimer !== null,
      raison: suppression.raison !== null,
      preuve,
    });
  // Un rendu en retard sur l'adresse (Précédent avant l'hydratation) ne la corrige pas : le suivant la lit.
  useEffect(() => {
    if (!partie && demandee && demandee !== vue && chemin === window.location.pathname) remplacer(vue);
  }, [partie, demandee, vue, chemin]);
  // Une erreur ne vaut que pour son temps.
  const [vu, setVu] = useState(vue);
  if (vue !== vu) {
    setVu(vue);
    setRefus(null);
  }

  // Un geste attend la preuve : son temps s'ouvre, et le geste repart de l'écran qui l'a demandé.
  const origine = useRef<Vue>("depart");
  useEffect(() => {
    if (!apres) return;
    annule.current = false;
    origine.current = vueDe(window.location.pathname) ?? "depart";
    avancer("identite");
  }, [apres]);

  // La page rendue par le cache du navigateur (Précédent, après l'avoir quittée) se relit : rien n'y est plus vrai.
  useEffect(() => {
    const relire = (e: PageTransitionEvent) => e.persisted && window.location.reload();
    window.addEventListener("pageshow", relire);
    return () => window.removeEventListener("pageshow", relire);
  }, []);

  /** Une vraie navigation : Next garderait sinon l'étape cachée, avec ses codes. */
  function partir(vers: string) {
    setPartie(vue);
    setCodes(null);
    setAppli(null);
    setMdp("");
    window.location.replace(vers);
  }
  // L'onboarding d'abord (lot 6) : il mène lui-même au logiciel quand il est déjà fini.
  const allerAuClone = () => partir("/clone/premiers-pas");
  /** L'écran reste pris tant que la page s'en va. */
  const jamais = () => new Promise<void>(() => {});

  async function creerCodes(): Promise<void> {
    setRefus(null);
    setCodesEnRoute(true);
    try {
      const r = await poster("/api/clone/codes-secours", { geste: "creer" }, creerCodes);
      if (r) setCodes(((await r.json()) as { codes: string[] }).codes);
    } catch (e) {
      // Une coupure du réseau (TypeError) porte la phrase du navigateur, dans sa langue.
      setRefus({ texte: e instanceof Error && !(e instanceof TypeError) ? e.message : TC.erreurGenerale, champ: false });
    } finally {
      setCodesEnRoute(false);
    }
  }
  // Le compte a sa clé, pas encore ses codes : créés à l'ouverture, une seule fois.
  const lance = useRef(false);
  useEffect(() => {
    if (manque !== "codes" || lance.current) return;
    lance.current = true;
    void creerCodes();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- une seule fois, à l'ouverture
  }, []);

  async function ajouterCle(): Promise<void> {
    setRefus(null);
    setEnvoi("cle");
    const { error } = await demander(async () => authClient.passkey.addPasskey({ name: navigateurDe(navigator.userAgent) }));
    setEnvoi(null);
    if (error?.code === PREUVE_ATTENDUE) return demanderPreuve(ajouterCle);
    if (error) return setRefus({ texte: error.status === 401 ? TC.sessionExpiree : TS.erreurCle, champ: false });
    if (!obligatoire) {
      reagir("oui");
      return allerAuClone();
    }
    avancerAvec("codes", () => setAttend("codes"));
    // Après l'écran, dont l'arrivée le couperait.
    reagir("oui");
    await creerCodes();
  }

  async function commencerAppli(): Promise<void> {
    const ici = window.location.pathname;
    setRefus(null);
    setEnvoi("autre");
    const { data, error } = await demander(() => authClient.twoFactor.enable(motDePasse ? { password: mdp } : {}));
    setEnvoi(null);
    // Plus de 10 minutes après l'inscription : la preuve d'identité d'abord.
    if (error?.code === PREUVE_ATTENDUE) return demanderPreuve(commencerAppli);
    if (!data || !("totpURI" in data)) {
      setRefus(refusDe(error, "INVALID_PASSWORD", TC.erreurMotDePasse));
      return void reprendreChamp("mot-de-passe");
    }
    // Précédent entre-temps : la personne a quitté ce temps, il ne revient pas de lui-même.
    if (window.location.pathname !== ici) return;
    avancerAvec("qr", () => {
      setAppli({ uri: data.totpURI, codes: data.backupCodes });
      setCode("");
      setMdp("");
    });
  }

  async function verifierAppli(): Promise<void> {
    if (!appli) return;
    setRefus(null);
    setEnvoi("autre");
    const { error } = await demander(() => authClient.twoFactor.verifyTotp({ code: code.replace(/\s/g, "") }));
    setEnvoi(null);
    if (error) {
      const r = refusDe(error, "INVALID_CODE", TC.erreurCode);
      // Un mauvais code seulement : ni une panne, ni une session finie.
      if (r.champ) reagir("desole");
      setRefus(r);
      return void reprendreChamp("code");
    }
    // L'écran des codes d'abord : son arrivée couperait le oui.
    flushSync(() => {
      setCodes(appli.codes);
      setAppli(null);
    });
    reagir("oui");
  }

  /** « Annuler » : l'étape, sans rien garder de la suppression commencée. */
  async function annulerSuppression() {
    annule.current = true;
    await revenir("depart");
    suppression.oublier();
    setPreuve(false);
  }

  const entreprise = espace && <LienDiscret href={espace}>{TC.votreEntreprise}</LienDiscret>;
  const annuler = (faire: () => void, pris = false) => <LienDiscret disabled={pris} onClick={faire}>{TC.annuler}</LienDiscret>;
  const passer = obligatoire ? undefined : allerAuClone;
  const cloneSeul = supprimer?.cloneSeul ?? false;
  const nomSuppression = cloneSeul ? TC.supprimerLeClone : TC.supprimerLeCompte;

  let ecran: React.ReactNode;
  let eau = false;
  let onglet: string | undefined;
  if (attend === "preuve") {
    // Le compte a son facteur, que cette session n'a pas donné : lui, ou un code de secours, puis le clone.
    const temps = vue === "appli" || vue === "secours" ? vue : "choix";
    eau = temps !== "choix";
    onglet = TS.preuveTitre;
    ecran = (
      <Identite
        key={temps}
        temps={temps}
        facteurs={facteurs}
        gauche={eau ? <LienDiscret onClick={() => void revenir("depart")}>{TS.autreMethode}</LienDiscret> : entreprise}
        vers={avancer}
        reussie={() => {
          partir("/clone");
          return jamais();
        }}
      />
    );
  } else if (vue === "identite") {
    const cle = attend === "codes";
    eau = !cle;
    ecran = (
      <Identite
        key="geste"
        temps={cle ? "choix" : "mail"}
        facteurs={cle ? { cle: true, code: false } : SANS_FACTEUR}
        gauche={annuler(() => {
          annule.current = true;
          void revenir(origine.current).then(() => setApres(null));
        })}
        reussie={async (encoreLa) => {
          if (annule.current || !encoreLa()) return;
          await revenir(origine.current);
          setApres(null);
          // « Annuler » pendant ce retour l'arrête aussi.
          if (!annule.current) await apres?.();
        }}
      />
    );
  } else if (vue === "codes")
    ecran = <Codes key="codes" codes={codes} enRoute={codesEnRoute} erreur={refus?.texte ?? null} gauche={entreprise} occupe={partie !== null} redemander={() => void creerCodes()} noter={allerAuClone} demander={() => avancer("notes")} />;
  else if (vue === "notes") ecran = <CodesNotes key="notes" occupe={partie !== null} annuler={() => void revenir("codes")} partir={allerAuClone} />;
  else if (vue === "application")
    ecran = <MotDePasseAppli key="application" valeur={mdp} saisir={setMdp} refus={refus} occupe={occupe} envoyer={() => void commencerAppli()} passer={passer} />;
  else if (vue === "qr" && appli) {
    eau = true;
    ecran = <CodeQr key="qr" uri={appli.uri} valeur={code} saisir={setCode} refus={refus} occupe={occupe} envoyer={() => void verifierAppli()} passer={passer} />;
  } else if (vue === "raison" || vue === "confirmer" || vue === "preuve") {
    onglet = nomSuppression;
    eau = vue === "preuve";
    ecran =
      vue === "raison" ? (
        <RaisonDepart key="raison" suppression={suppression} cloneSeul={cloneSeul} annuler={() => void annulerSuppression()} continuer={() => avancer("confirmer")} />
      ) : vue === "confirmer" ? (
        <ConfirmerSuppression
          key="confirmer"
          suppression={suppression}
          cloneSeul={cloneSeul}
          arrete={ceQuiSArrete(supprimer?.abonnement ?? null)}
          occupe={suppression.envoi || partie !== null}
          annuler={() => void annulerSuppression()}
        />
      ) : (
        <Identite
          key="preuve"
          temps="mail"
          facteurs={SANS_FACTEUR}
          secours={false}
          // La suppression partie, il n'y a plus rien à annuler.
          gauche={annuler(() => void annulerSuppression(), suppression.envoi || partie !== null)}
          reussie={async (encoreLa) => {
            if (annule.current || !encoreLa()) return;
            if (await suppression.supprimer()) return jamais();
            // Refusée : la confirmation le dit.
            await revenir("confirmer");
          }}
        />
      );
  } else
    ecran = (
      <PremiereFois
        key="depart"
        attente={envoi === "cle"}
        occupe={occupe}
        erreur={refus?.texte ?? null}
        note={ignore}
        gauche={
          supprimer && (
            <>
              {entreprise}
              <LienDiscret onClick={() => !occupe && avancer("raison")}>{nomSuppression}</LienDiscret>
            </>
          )
        }
        passer={passer}
        cle={() => void ajouterCle()}
        // Sans mot de passe, ce temps n'existe pas : le code QR se demande d'ici.
        application={() => (motDePasse ? avancer("application") : void commencerAppli())}
      />
    );

  // Devant les codes de secours, Nilo se détourne ; sans la liste des étapes, il n'est pas là.
  const scene = onglet ? undefined : vue === "codes" ? "secret" : "securite";
  return (
    <Coquille liste={onglet ? undefined : TC.onboarding.listeK} ici={1} onglet={onglet} scene={scene} panneau={eau ? "eau" : "rose"}>
      {ecran}
    </Coquille>
  );
}
