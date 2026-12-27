"use client";

import { useEffect, useState } from "react";
import { useDemande } from "@/components/admin/demande";
import { CaseLigne, EtatPlein, LigneBloc } from "@/components/admin/dossiers";
import { envoyer, refusDe, refusPreuve } from "@/components/admin/envoyer";
import { ErreursChamps } from "@/components/admin/erreurs";
import { Bas, CHAMP, ETIQUETTE, Fenetre, MenuPlus, PETIT, PLEIN, useGeste } from "@/components/admin/gestes-dossier";
import { useNote } from "@/components/admin/note";
import type { Cle } from "@/components/compte/cles-acces";
import { AppuiLong } from "@/components/ui/appui-long";
import { TA } from "@/lib/admin/textes";
import { TS } from "@/lib/admin/textes-securite";
import { cleDe } from "@/lib/cle-totp";
import { PREUVE_ATTENDUE } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";
import { FenetreCourriel } from "./courriel";
import { FenetrePhoto } from "./photo";
import { usePreuveCompte } from "@/components/admin/preuve-compte";

// Le client d'authentification ne se charge qu'au premier geste qui en a besoin : rien de plus au premier affichage.
const auth = () => import("@/lib/auth-client").then((m) => m.authClient);

/** Un jour, à la manière suisse (27.11.2026), à Zurich. */
const JOUR = new Intl.DateTimeFormat("fr-CH", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Zurich" });

// Les gestes de Mon compte dans les Réglages (toile Console MEGGA, Reglages.dc.html, 06.12.2026), propres à l'admin : l'espace
// client et le clone gardent les leurs. Chaque ligne garde son geste (Changer, Ajouter, Activer, Retirer) ; les clés d'accès
// se renomment ou se suppriment dans le « … » de leur ligne, visible au survol. Un geste sur le compte demande d'abord la
// preuve d'identité de moins de 10 minutes (preuve-compte.tsx), puis ouvre sa fenêtre ; un geste qui retire, supprime ou
// déconnecte se confirme, un simple enregistrement non (Julien, 26.11.2026). Après chaque geste, un toast le dit
// (components/admin/note.tsx) et la page se relit (router.refresh).

/** Un champ de fenêtre, son nom au-dessus (.kr-champ). */
function Champ({ id, titre, children }: { id: string; titre: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className={ETIQUETTE}>{titre}</label>
      {children}
    </div>
  );
}

/** Un refus sous la ligne de son geste, dans l'habit des refus des fenêtres (sans le retrait vers le champ). */
function Refus({ texte }: { texte: string | null }) {
  return texte ? <p role="alert" className="m-0 text-[13px] leading-5 font-normal text-rouge">{texte}</p> : null;
}

/**
 * Le profil : la photo, le nom et l'e-mail, chacun avec « Changer » et sa fenêtre, après la preuve d'identité. L'e-mail d'un
 * membre qui a aussi un clone se lit sans « Changer » : il se change dans l'espace du clone (courrielModifiable à false).
 */
/**
 * Rien à l'écran : page.tsx le rend avant la garde, pour que le préchargement de la barre connaisse ce module et en fasse venir le
 * code au repos. Ni propriété ni donnée : la garde et tout ce qui est propre au membre restent dans la partie rendue à la requête.
 */
export function PrechargeCompte() {
  return null;
}

export function Profil({ nom, image, courriel, courrielModifiable = true }: { nom: string; image: string | null; courriel: string; courrielModifiable?: boolean }) {
  const { exiger } = usePreuveCompte();
  const [quoi, setQuoi] = useState<"photo" | "nom" | "courriel" | null>(null);
  const fermer = () => setQuoi(null);
  return (
    <>
      <LigneBloc gauche={<CaseLigne nom="utilisateur" />} nom={TA.photo}>
        <button type="button" aria-label={TA.changerPhoto} onClick={() => exiger(() => setQuoi("photo"))} className={PETIT}>{TA.changer}</button>
      </LigneBloc>
      <LigneBloc gauche={<CaseLigne nom="modifier" />} nom={TA.nom} sous={nom}>
        <button type="button" aria-label={TA.changerNom} onClick={() => exiger(() => setQuoi("nom"))} className={PETIT}>{TA.changer}</button>
      </LigneBloc>
      <LigneBloc gauche={<CaseLigne nom="envoyer" />} nom={TA.courriel} sous={courriel}>
        {courrielModifiable && (
          <button type="button" aria-label={TC.adresseChanger} onClick={() => exiger(() => setQuoi("courriel"))} className={PETIT}>{TA.changer}</button>
        )}
      </LigneBloc>
      {/* Montées à l'ouverture : chacune repart de l'état du compte, sans rien garder d'une fois d'avant. */}
      {quoi === "photo" && <FenetrePhoto ouvert fermer={fermer} nom={nom} image={image} />}
      {quoi === "nom" && <FenetreNom ouvert fermer={fermer} nom={nom} />}
      {quoi === "courriel" && courrielModifiable && <FenetreCourriel ouvert fermer={fermer} courriel={courriel} />}
    </>
  );
}

/** Le nom affiché : 80 caractères au plus ; la tête du dossier, la liste des Réglages et celle de l'équipe le montrent aussitôt. */
function FenetreNom({ ouvert, fermer, nom: initial }: { ouvert: boolean; fermer: () => void; nom: string }) {
  const { router } = useGeste();
  const { apresRefus, preuveOuverte } = usePreuveCompte();
  const dire = useNote();
  const [nom, setNom] = useState(initial);
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const enregistrer = async (): Promise<void> => {
    setEnvoi(true);
    setErreur(null);
    try {
      await envoyer("/api/admin/compte", "PATCH", { nom: nom.trim() });
      fermer();
      dire(TA.nomEnregistre);
      router.refresh();
    } catch (e) {
      if (refusPreuve(e)) return apresRefus(enregistrer);
      setErreur(refusDe(e).erreur);
    } finally {
      setEnvoi(false);
    }
  };
  return (
    <Fenetre ouvert={ouvert && !preuveOuverte} onFermer={fermer} titre={TA.nom}>
      <form onSubmit={(e) => (e.preventDefault(), void enregistrer())} className="flex flex-col gap-5">
        <input aria-label={TA.nom} value={nom} maxLength={80} autoComplete="name" onChange={(e) => setNom(e.target.value)} className={CHAMP} />
        <ErreursChamps erreur={erreur} fenetre />
        <Bas onAnnuler={fermer} bouton={TA.enregistrer} pret={!!nom.trim() && nom.trim() !== initial} envoi={envoi} />
      </form>
    </Fenetre>
  );
}

/** Le mot de passe : l'actuel, puis le nouveau deux fois ; les autres sessions restent ouvertes. */
export function MotDePasse({ sous }: { sous: string }) {
  const { router } = useGeste();
  const { exiger, apresRefus, preuveOuverte } = usePreuveCompte();
  const dire = useNote();
  const [ouvert, setOuvert] = useState(false);
  const [actuel, setActuel] = useState("");
  const [nouveau, setNouveau] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const changer = async (): Promise<void> => {
    setEnvoi(true);
    setErreur(null);
    try {
      await envoyer("/api/admin/compte/mot-de-passe", "POST", { actuel, nouveau });
      setOuvert(false);
      dire(TA.motDePasseChange);
      router.refresh();
    } catch (e) {
      if (refusPreuve(e)) return apresRefus(changer);
      setErreur(refusDe(e).erreur);
    } finally {
      setEnvoi(false);
    }
  };
  const ouvrir = () => {
    setActuel("");
    setNouveau("");
    setConfirmation("");
    setErreur(null);
    setOuvert(true);
  };
  /** Un champ de mot de passe : le refus d'avant s'efface dès qu'on tape. */
  const champ = (id: string, titre: string, valeur: string, poser: (v: string) => void, auto: string) => (
    <Champ id={id} titre={titre}>
      <input id={id} type="password" value={valeur} autoComplete={auto} onChange={(e) => (poser(e.target.value), setErreur(null))} className={CHAMP} />
    </Champ>
  );
  return (
    <>
      <LigneBloc gauche={<CaseLigne nom="cadenas" />} nom={TA.motDePasse} sous={sous}>
        <button type="button" aria-label={TA.changerMotDePasse} onClick={() => exiger(ouvrir)} className={PETIT}>{TA.changer}</button>
      </LigneBloc>
      <Fenetre ouvert={ouvert && !preuveOuverte} onFermer={() => setOuvert(false)} titre={TA.motDePasse}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            // Dans l'ordre de la toile : les deux nouveaux différents, trop court ; l'actuel, le serveur le vérifie.
            if (nouveau !== confirmation) return setErreur(TA.confirmationDifferente);
            if (nouveau.length < 8) return setErreur(TA.motDePasseCourt);
            void changer();
          }}
          className="flex flex-col gap-5"
        >
          {champ("mdp-actuel", TA.motDePasseActuel, actuel, setActuel, "current-password")}
          {champ("mdp-nouveau", TA.nouveauMotDePasse, nouveau, setNouveau, "new-password")}
          {champ("mdp-confirmation", TA.confirmerMotDePasse, confirmation, setConfirmation, "new-password")}
          <ErreursChamps erreur={erreur} fenetre />
          <Bas onAnnuler={() => setOuvert(false)} bouton={TA.enregistrer} pret={!!actuel && !!nouveau && !!confirmation} envoi={envoi} />
        </form>
      </Fenetre>
    </>
  );
}

type EtapeDouble = "mdp" | "qr" | "secours" | "retirer" | null;

/**
 * La double authentification (proposée, jamais imposée) : Activer ouvre la fenêtre (le mot de passe, le code QR et le premier
 * code, puis les codes de secours, et les autres appareils déconnectés) ; une fois active, « Active » et « Retirer » sur la
 * ligne (le mot de passe, la question). Comme les autres lignes, la preuve d'identité d'abord (exiger), puis la fenêtre ; si le
 * serveur la demande encore en chemin, elle s'ouvre par-dessus et le geste repart.
 */
export function DoubleAuthentificationLigne({ active }: { active: boolean }) {
  const { router } = useGeste();
  const { demander, fenetre } = useDemande();
  const { exiger, apresRefus, preuveOuverte } = usePreuveCompte();
  const dire = useNote();
  const [etape, setEtape] = useState<EtapeDouble>(null);
  const [motDePasse, setMotDePasse] = useState("");
  const [uri, setUri] = useState<string | null>(null);
  const [secours, setSecours] = useState<string[]>([]);
  const [code, setCode] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  // Le code QR ne se dessine qu'à l'activation : uqr n'est chargé qu'à ce moment.
  const [qr, setQr] = useState("");
  useEffect(() => {
    let vu = true;
    if (uri) void import("uqr").then((m) => vu && setQr(m.renderSVG(uri, { border: 1 })));
    return () => {
      vu = false;
    };
  }, [uri]);

  const ouvrir = (e: EtapeDouble) => {
    setMotDePasse("");
    setCode("");
    setErreur(null);
    setEtape(e);
  };
  const fermer = () => {
    setEtape(null);
    setUri(null);
    setMotDePasse("");
  };

  const geste = async (f: () => Promise<string | null>) => {
    setEnvoi(true);
    setErreur(null);
    setErreur(await f());
    setEnvoi(false);
  };

  const commencer = (): Promise<void> =>
    geste(async () => {
      const { data, error } = await (await auth()).twoFactor.enable({ password: motDePasse });
      if (error?.code === PREUVE_ATTENDUE) return (apresRefus(commencer), null);
      if (error || !data || !("totpURI" in data)) return TS.erreurMotDePasse;
      setMotDePasse("");
      setUri(data.totpURI);
      setSecours(data.backupCodes);
      setEtape("qr");
      return null;
    });

  const verifier = () =>
    geste(async () => {
      const { error } = await (await auth()).twoFactor.verifyTotp({ code: code.replace(/\s/g, "") });
      if (error) return TS.erreurCode;
      await (await auth()).revokeOtherSessions();
      setUri(null);
      setCode("");
      setEtape("secours");
      return null;
    });

  const retirer = (): Promise<void> =>
    geste(async () => {
      const { error } = await (await auth()).twoFactor.disable({ password: motDePasse });
      if (error?.code === PREUVE_ATTENDUE) return (apresRefus(retirer), null);
      if (error) return TS.erreurMotDePasse;
      fermer();
      dire(TS.retiree);
      router.refresh();
      return null;
    });

  /** Les codes de secours sont notés. */
  const finir = () => {
    fermer();
    setSecours([]);
    dire(TS.activee);
    router.refresh();
  };

  const champMotDePasse = (
    <Champ id="double-mdp" titre={TS.motDePasse}>
      <input id="double-mdp" type="password" required autoComplete="current-password" value={motDePasse} onChange={(e) => setMotDePasse(e.target.value)} className={CHAMP} />
    </Champ>
  );

  let corps: React.ReactNode = null;
  if (etape === "mdp" || etape === "retirer") {
    const retrait = etape === "retirer";
    corps = (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          // Retirer se confirme ; activer, non (un simple choix, la toile).
          if (retrait) demander(TS.retirerConfirmer, TS.retirer, () => void retirer());
          else void commencer();
        }}
        className="flex flex-col gap-5"
      >
        {champMotDePasse}
        <ErreursChamps erreur={erreur} fenetre />
        <Bas onAnnuler={fermer} bouton={retrait ? TS.retirer : TS.activer} pret={!!motDePasse} envoi={envoi} />
      </form>
    );
  } else if (etape === "qr") {
    corps = (
      <form onSubmit={(e) => (e.preventDefault(), void verifier())} className="flex flex-col gap-5">
        <div className="flex items-center gap-5 max-[420px]:flex-col max-[420px]:items-start">
          <div className="w-[152px] flex-none rounded-xl bg-white p-2" dangerouslySetInnerHTML={{ __html: qr }} />
          <div className="flex min-w-0 flex-col gap-1">
            <span className={ETIQUETTE}>{TS.cle}</span>
            <code className="font-mono text-[13px] leading-5 font-[500] break-all text-ink select-all">{uri ? cleDe(uri) : ""}</code>
          </div>
        </div>
        <div className="max-w-[220px]">
          <Champ id="double-code" titre={TS.code}>
            <input id="double-code" required inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} onChange={(e) => (setCode(e.target.value), setErreur(null))} className={CHAMP + " tabular-nums"} />
          </Champ>
        </div>
        <ErreursChamps erreur={erreur} fenetre />
        <Bas onAnnuler={fermer} bouton={TS.verifier} pret={!!code} envoi={envoi} />
      </form>
    );
  } else if (etape === "secours") {
    corps = (
      <div className="flex flex-col gap-5">
        <ul className="m-0 grid list-none grid-cols-2 gap-x-4 gap-y-1.5 rounded-[14px] bg-champ-5 px-4 py-3.5 font-mono text-[14px] leading-[22px] font-[500] text-ink select-all">
          {secours.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
        <div className="flex justify-end">
          <AppuiLong className={PLEIN} faire={finir} demander={() => demander(TS.codesNotesConfirmer, TS.codesNotes, finir)}>
            {TS.codesNotes}
          </AppuiLong>
        </div>
      </div>
    );
  }

  return (
    <>
      <LigneBloc
        gauche={<CaseLigne nom="bouclier" />}
        nom={TS.titre}
        sous={active ? TA.parApplication : TA.inactive}
      >
        {active && <EtatPlein ton="bon">{TA.active}</EtatPlein>}
        <button type="button" onClick={() => exiger(() => ouvrir(active ? "retirer" : "mdp"))} className={PETIT}>{active ? TS.retirer : TS.activer}</button>
      </LigneBloc>
      {/* Les codes de secours ne se perdent pas d'un clic au-dehors : la fenêtre se ferme par « J'ai noté mes codes ». */}
      <Fenetre ouvert={etape !== null && !preuveOuverte} onFermer={fermer} titre={etape === "secours" ? TS.codesSecours : TS.titre} fige={etape === "secours"}>
        {corps}
        {fenetre}
      </Fenetre>
    </>
  );
}

/** Les 10 minutes qui suivent la connexion passées, sans facteur fort à redonner : se reconnecter, puis refaire le geste. */
function Reconnecter() {
  return (
    <p role="status" className="m-0 flex flex-wrap items-center gap-2 text-[13px] text-muted-ink">
      {TS.reconnecter}
      <button
        type="button"
        className="font-[500] text-ink hover:underline"
        onClick={async () => {
          await (await auth()).signOut();
          // eslint-disable-next-line @next/next/no-location-assign-relative-destination
          window.location.assign("/admin/connexion");
        }}
      >
        {TS.seReconnecter}
      </button>
    </p>
  );
}

/**
 * Les clés d'accès : leurs noms sur la ligne, « Ajouter » (leur nom, puis le navigateur demande la clé), et dans le « … » de
 * la ligne, au survol, chaque clé à renommer ou à supprimer. Chaque geste attend la preuve d'identité.
 */
export function ClesLigne({ cles }: { cles: Cle[] }) {
  const { router } = useGeste();
  const { demander, fenetre } = useDemande();
  const { exiger, apresRefus, preuveOuverte } = usePreuveCompte();
  const dire = useNote();
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [reconnecter, setReconnecter] = useState(false);
  // La fenêtre ouverte : l'ajout d'une clé (son nom), ou le renommage d'une clé (id).
  const [fen, setFen] = useState<{ id: string | null; avant: string; nom: string } | null>(null);
  // Deux clés au même nom (le même navigateur) se distinguent par le jour de leur ajout : on supprime la bonne.
  const brut = (c: Cle) => c.nom || TS.cleSansNom;
  const nomDe = (c: Cle) => (cles.filter((x) => brut(x) === brut(c)).length > 1 ? TA.cleDu(brut(c), JOUR.format(new Date(c.creeLe))) : brut(c));
  const fermer = () => {
    setFen(null);
    setErreur(null);
    setReconnecter(false);
  };

  /** Un refus de Better Auth : la preuve à donner, la reconnexion, ou une phrase. */
  const refus = (e: object, refaire: () => Promise<void>) => {
    const code = "code" in e ? e.code : undefined;
    if (code === PREUVE_ATTENDUE) return apresRefus(refaire);
    if (code === "SESSION_NOT_FRESH") return setReconnecter(true);
    if (code === "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED") return setErreur(TS.cleDejaPosee);
    setErreur(TS.erreurCle);
  };

  const geste = async (f: () => Promise<void>) => {
    setEnvoi(true);
    setErreur(null);
    try {
      await f();
    } finally {
      setEnvoi(false);
    }
  };

  const ajouter = (nom: string): Promise<void> =>
    geste(async () => {
      const { error } = await (await auth()).passkey.addPasskey({ name: nom });
      if (error) return refus(error, () => ajouter(nom));
      fermer();
      dire(TS.cleAjoutee);
      router.refresh();
    });

  const renommer = (id: string, nom: string): Promise<void> =>
    geste(async () => {
      const { error } = await (await auth()).passkey.updatePasskey({ id, name: nom });
      if (error) return refus(error, () => renommer(id, nom));
      fermer();
      dire(TS.cleRenommee);
      router.refresh();
    });

  const supprimer = (id: string): Promise<void> =>
    geste(async () => {
      const { error } = await (await auth()).passkey.deletePasskey({ id });
      if (error) return refus(error, () => supprimer(id));
      dire(TA.cleSupprimee);
      router.refresh();
    });

  const nomFen = fen?.nom.trim() ?? "";
  const pret = !!nomFen && (fen?.id === null || nomFen !== fen?.avant);

  return (
    <>
      <LigneBloc gauche={<CaseLigne nom="cle" />} nom={TS.cles} sous={cles.length ? cles.map(nomDe).join(", ") : TA.aucuneCle}>
        <button type="button" disabled={envoi} onClick={() => exiger(() => setFen({ id: null, avant: "", nom: "" }))} className={PETIT}>{TA.ajouter}</button>
        <MenuPlus
          nom={TA.plusDeGestes}
          survol
          elements={[
            ...cles.map((c) => ({ texte: TA.renommerCleNommee(nomDe(c)), icone: "modifier" as const, faire: () => exiger(() => setFen({ id: c.id, avant: c.nom ?? "", nom: c.nom ?? "" })) })),
            ...cles.map((c, i) => ({
              texte: TA.supprimerCleNommee(nomDe(c)),
              icone: "corbeille" as const,
              rouge: true,
              separe: i === 0,
              faire: () => exiger(() => demander(TA.supprimerCleQuestion(nomDe(c)), TA.supprimer, () => void supprimer(c.id))),
            })),
          ]}
        />
      </LigneBloc>
      {/* Hors d'une fenêtre (une suppression), le refus se dit sous la ligne. */}
      {fen === null && <Refus texte={erreur} />}
      {fen === null && reconnecter && <Reconnecter />}
      <Fenetre
        ouvert={fen !== null && !preuveOuverte}
        onFermer={fermer}
        titre={fen?.id ? TA.renommerCleNommee(fen.avant || TS.cleSansNom) : TS.ajouterCle}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!fen || !pret || envoi) return;
            void (fen.id ? renommer(fen.id, nomFen) : ajouter(nomFen));
          }}
          className="flex flex-col gap-5"
        >
          <Champ id="cle-nom" titre={TS.cleNom}>
            <input
              id="cle-nom"
              autoComplete="off"
              maxLength={fen?.id ? 60 : 40}
              value={fen?.nom ?? ""}
              onChange={(e) => fen && setFen({ ...fen, nom: e.target.value })}
              className={CHAMP}
            />
          </Champ>
          <ErreursChamps erreur={erreur} fenetre />
          {reconnecter && <Reconnecter />}
          <Bas onAnnuler={fermer} bouton={fen?.id ? TS.renommerCle : TA.ajouter} pret={pret} envoi={envoi} />
        </form>
      </Fenetre>
      {fenetre}
    </>
  );
}

/** Déconnecter les autres appareils : la question, puis toutes les sessions se ferment, sauf celle-ci. */
export function AutresAppareils() {
  const { router } = useGeste();
  const { demander, fenetre } = useDemande();
  const { apresRefus } = usePreuveCompte();
  const dire = useNote();
  const [erreur, setErreur] = useState<string | null>(null);
  const deconnecter = async (): Promise<void> => {
    setErreur(null);
    try {
      await envoyer("/api/admin/compte/sessions", "DELETE");
      dire(TA.autresDeconnectes);
      router.refresh();
    } catch (e) {
      if (refusPreuve(e)) return apresRefus(deconnecter);
      setErreur(refusDe(e).erreur);
    }
  };
  return (
    <>
      <button type="button" onClick={() => demander(TA.deconnecterAutresTitre, TC.deconnecter, () => void deconnecter())} className={PETIT}>
        {TA.deconnecterAutres}
      </button>
      <Refus texte={erreur} />
      {fenetre}
    </>
  );
}
