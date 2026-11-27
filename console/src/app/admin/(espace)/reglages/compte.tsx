"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { renderSVG } from "uqr";
import { base64, recadrer } from "@/components/admin/compte-formulaires";
import { useDemande } from "@/components/admin/demande";
import { CaseLigne, LigneBloc } from "@/components/admin/dossiers";
import { refusDe } from "@/components/admin/envoyer";
import { ErreursChamps } from "@/components/admin/erreurs";
import { Bas, CHAMP, Fenetre, MenuPlus, PETIT, useGeste } from "@/components/admin/gestes-dossier";
import { Avatar } from "@/components/console/avatar";
import type { Cle } from "@/components/compte/cles-acces";
import { FenetrePreuve } from "@/components/compte/preuve";
import { TA } from "@/lib/admin/textes";
import { TS } from "@/lib/admin/textes-securite";
import { authClient } from "@/lib/auth-client";
import { cleDe } from "@/lib/cle-totp";
import { navigateurDe } from "@/lib/navigateur";
import { type Facteurs, PREUVE_ATTENDUE } from "@/lib/preuve";

/** Un jour, à la manière suisse (27.11.2026), à Zurich. */
const JOUR = new Intl.DateTimeFormat("fr-CH", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Zurich" });

// Les gestes de Mon compte dans les Réglages (toile Console MEGGA, C-Reglages, lot D5), propres à l'admin : l'espace client et
// le clone gardent les leurs (components/admin/mon-compte.tsx, components/compte/cles-acces.tsx). Chaque ligne garde son geste
// (Changer, Ajouter, Activer) ; ce qui retire passe par le « … » de la ligne. Chaque geste se confirme ; un geste sur la double
// authentification ou une clé d'accès attend la preuve d'identité de 10 minutes (lib/auth.ts, exigerPreuve), donnée dans
// FenetrePreuve, puis repart. Après chaque geste, la page se relit (router.refresh).

/** Un refus sous la ligne de son geste. */
function Refus({ texte }: { texte: string | null }) {
  return texte ? <p role="alert" className="m-0 text-[13px] font-[500] text-rouge">{texte}</p> : null;
}

/** Le profil : la photo et le nom, chacun dans une petite fenêtre ; l'e-mail se lit seulement. */
export function Profil({ nom, image, courriel }: { nom: string; image: string | null; courriel: string }) {
  const [quoi, setQuoi] = useState<"photo" | "nom" | null>(null);
  return (
    <>
      <LigneBloc gauche={<CaseLigne nom="utilisateur" />} nom={TA.photo}>
        <button type="button" aria-label={TA.changerPhoto} onClick={() => setQuoi("photo")} className={PETIT}>{TA.changer}</button>
      </LigneBloc>
      <LigneBloc gauche={<CaseLigne nom="modifier" />} nom={TA.nom}>
        <button type="button" aria-label={TA.changerNom} onClick={() => setQuoi("nom")} className={PETIT}>{TA.changer}</button>
      </LigneBloc>
      <LigneBloc gauche={<CaseLigne nom="envoyer" />} nom={TA.courriel} sous={courriel} />
      {/* Montées à l'ouverture : chacune repart de l'état du compte, sans rien garder d'une fois d'avant. */}
      {quoi === "photo" && <FenetrePhoto ouvert fermer={() => setQuoi(null)} nom={nom} image={image} />}
      {quoi === "nom" && <FenetreNom ouvert fermer={() => setQuoi(null)} nom={nom} />}
    </>
  );
}

/** La photo : choisie, recadrée en carré au centre et réduite à 256 px dans le navigateur, puis enregistrée ; ou retirée. */
function FenetrePhoto({ ouvert, fermer, nom, image }: { ouvert: boolean; fermer: () => void; nom: string; image: string | null }) {
  const { erreur, setErreur, faire } = useGeste();
  const { avant, demander, fenetre } = useDemande();
  const choix = useRef<HTMLInputElement>(null);
  const [apercu, setApercu] = useState<{ blob: Blob; url: string } | null>(null);
  const [envoi, setEnvoi] = useState(false);

  useEffect(() => () => {
    if (apercu) URL.revokeObjectURL(apercu.url);
  }, [apercu]);

  async function choisir(fichier: File | undefined) {
    setErreur(null);
    if (!fichier) return;
    try {
      const blob = await recadrer(fichier);
      setApercu({ blob, url: URL.createObjectURL(blob) });
    } catch (e) {
      setErreur(refusDe(e).erreur);
    } finally {
      if (choix.current) choix.current.value = ""; // la même image peut se choisir de nouveau
    }
  }

  const finir = () => {
    setApercu(null);
    fermer();
  };

  async function enregistrer() {
    if (!apercu) return;
    setEnvoi(true);
    try {
      await faire("/api/admin/compte/photo", "PUT", { donnees: await base64(apercu.blob), type: apercu.blob.type }, finir);
    } catch (e) {
      setErreur(refusDe(e).erreur);
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <Fenetre ouvert={ouvert} onFermer={finir} titre={TA.photo}>
      <form onSubmit={avant(TA.confirmerPhoto, TA.enregistrerPhoto, () => void enregistrer())} className="flex flex-col gap-[22px]">
        <div className="flex items-center gap-4">
          <Avatar nom={nom} image={image} apercu={apercu?.url} taille={96} />
          {/* Dans la fenêtre : le gris de ses champs (champ-5), comme la toile. */}
          <label className={PETIT.replace("bg-champ ", "bg-champ-5 ").replace("hover:bg-champ-survol", "hover:bg-trait-plein") + " cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ink"}>
            <input ref={choix} id="compte-photo" type="file" accept="image/webp,image/jpeg,image/png,image/*" className="sr-only" onChange={(e) => choisir(e.target.files?.[0])} />
            {image || apercu ? TA.changerPhoto : TA.choisirPhoto}
          </label>
        </div>
        <ErreursChamps erreur={erreur} />
        <Bas
          onAnnuler={finir}
          bouton={TA.enregistrer}
          pret={!!apercu}
          envoi={envoi}
          gauche={image && !apercu ? (
            <button type="button" onClick={() => demander(TA.confirmerRetraitPhoto, TA.retirerPhoto, () => void faire("/api/admin/compte/photo", "DELETE", undefined, finir))} className="text-[14px] font-[500] text-rouge hover:underline">
              {TA.retirerPhoto}
            </button>
          ) : undefined}
        />
      </form>
      {fenetre}
    </Fenetre>
  );
}

/** Le nom affiché : 80 caractères au plus ; la tête du dossier, la liste des Réglages et celle de l'équipe le montrent aussitôt. */
function FenetreNom({ ouvert, fermer, nom: initial }: { ouvert: boolean; fermer: () => void; nom: string }) {
  const { erreur, faire } = useGeste();
  const { avant, fenetre } = useDemande();
  const [nom, setNom] = useState(initial);
  const [envoi, setEnvoi] = useState(false);
  async function enregistrer() {
    setEnvoi(true);
    try {
      await faire("/api/admin/compte", "PATCH", { nom }, fermer);
    } finally {
      setEnvoi(false);
    }
  }
  return (
    <Fenetre ouvert={ouvert} onFermer={fermer} titre={TA.nomAffiche}>
      <form onSubmit={avant(TA.confirmerNom, TA.enregistrer, () => void enregistrer())} className="flex flex-col gap-[22px]">
        <input aria-label={TA.nomAffiche} placeholder={TA.nomAffiche} value={nom} maxLength={80} autoComplete="name" onChange={(e) => setNom(e.target.value)} className={CHAMP} />
        <ErreursChamps erreur={erreur} />
        <Bas onAnnuler={fermer} bouton={TA.enregistrer} pret={!!nom.trim() && nom.trim() !== initial} envoi={envoi} />
      </form>
      {fenetre}
    </Fenetre>
  );
}

/** Le mot de passe : l'actuel, puis le nouveau deux fois ; les autres sessions restent ouvertes. */
export function MotDePasse({ sous }: { sous: string }) {
  const { erreur, setErreur, faire } = useGeste();
  const { avant, fenetre } = useDemande();
  const [ouvert, setOuvert] = useState(false);
  const [actuel, setActuel] = useState("");
  const [nouveau, setNouveau] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [envoi, setEnvoi] = useState(false);
  async function changer() {
    setEnvoi(true);
    try {
      await faire("/api/admin/compte/mot-de-passe", "POST", { actuel, nouveau }, () => setOuvert(false));
    } finally {
      setEnvoi(false);
    }
  }
  const ouvrir = () => {
    setActuel("");
    setNouveau("");
    setConfirmation("");
    setErreur(null);
    setOuvert(true);
  };
  const champ = (titre: string, valeur: string, changer: (v: string) => void, auto: string) => (
    <input type="password" aria-label={titre} placeholder={titre} value={valeur} autoComplete={auto} onChange={(e) => changer(e.target.value)} className={CHAMP} />
  );
  return (
    <>
      <LigneBloc gauche={<CaseLigne nom="cadenas" />} nom={TA.motDePasse} sous={sous}>
        <button type="button" aria-label={TA.changerMotDePasse} onClick={ouvrir} className={PETIT}>{TA.changer}</button>
      </LigneBloc>
      <Fenetre ouvert={ouvert} onFermer={() => setOuvert(false)} titre={TA.motDePasse}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (nouveau !== confirmation) return setErreur(TA.confirmationDifferente);
            avant(TA.confirmerChangementMotDePasse, TA.changerMotDePasse, () => void changer())(e);
          }}
          className="flex flex-col gap-3"
        >
          {champ(TA.motDePasseActuel, actuel, setActuel, "current-password")}
          {champ(TA.nouveauMotDePasse, nouveau, setNouveau, "new-password")}
          {champ(TA.confirmerMotDePasse, confirmation, setConfirmation, "new-password")}
          <ErreursChamps erreur={erreur} />
          <div className="pt-2.5">
            <Bas onAnnuler={() => setOuvert(false)} bouton={TA.enregistrer} pret={!!actuel && !!nouveau && !!confirmation} envoi={envoi} />
          </div>
        </form>
        {fenetre}
      </Fenetre>
    </>
  );
}

type EtapeDouble = "mdp" | "qr" | "secours" | "retirer" | null;

/**
 * La double authentification (proposée, jamais imposée) : Activer ouvre la fenêtre (le mot de passe, le code QR et le premier
 * code, puis les codes de secours, et les autres appareils déconnectés) ; une fois active, « Active » et, dans le « … », la
 * retirer (le mot de passe). Un compte qui a déjà un facteur fort donne d'abord sa preuve.
 */
export function DoubleAuthentificationLigne({ active, facteurs }: { active: boolean; facteurs: Facteurs }) {
  const { router } = useGeste();
  const { avant, demander, fenetre } = useDemande();
  const [etape, setEtape] = useState<EtapeDouble>(null);
  const [motDePasse, setMotDePasse] = useState("");
  const [uri, setUri] = useState<string | null>(null);
  const [secours, setSecours] = useState<string[]>([]);
  const [code, setCode] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [apresPreuve, setApresPreuve] = useState<(() => Promise<void>) | null>(null);
  const qr = useMemo(() => (uri ? renderSVG(uri, { border: 1 }) : ""), [uri]);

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
      const { data, error } = await authClient.twoFactor.enable({ password: motDePasse });
      if (error?.code === PREUVE_ATTENDUE) return (setApresPreuve(() => commencer), null);
      if (error || !data || !("totpURI" in data)) return TS.erreurMotDePasse;
      setMotDePasse("");
      setUri(data.totpURI);
      setSecours(data.backupCodes);
      setEtape("qr");
      return null;
    });

  const verifier = () =>
    geste(async () => {
      const { error } = await authClient.twoFactor.verifyTotp({ code: code.replace(/\s/g, "") });
      if (error) return TS.erreurCode;
      await authClient.revokeOtherSessions();
      setUri(null);
      setCode("");
      setEtape("secours");
      return null;
    });

  const retirer = (): Promise<void> =>
    geste(async () => {
      const { error } = await authClient.twoFactor.disable({ password: motDePasse });
      if (error?.code === PREUVE_ATTENDUE) return (setApresPreuve(() => retirer), null);
      if (error) return TS.erreurMotDePasse;
      fermer();
      router.refresh();
      return null;
    });

  const champMotDePasse = (
    <input type="password" aria-label={TS.motDePasse} placeholder={TS.motDePasse} required autoComplete="current-password" value={motDePasse} onChange={(e) => setMotDePasse(e.target.value)} className={CHAMP} />
  );

  let corps: React.ReactNode = null;
  if (etape === "mdp" || etape === "retirer") {
    const retrait = etape === "retirer";
    corps = (
      <form onSubmit={retrait ? avant(TS.retirerConfirmer, TS.retirer, retirer) : avant(TS.activerConfirmer, TS.activer, commencer)} className="flex flex-col gap-[22px]">
        {champMotDePasse}
        <ErreursChamps erreur={erreur} />
        <Bas onAnnuler={fermer} bouton={retrait ? TS.retirer : TS.activer} pret={!!motDePasse} envoi={envoi} />
      </form>
    );
  } else if (etape === "qr") {
    corps = (
      <form onSubmit={(e) => (e.preventDefault(), verifier())} className="flex flex-col gap-4">
        <div className="w-[168px] self-center rounded-2xl bg-white p-2" dangerouslySetInnerHTML={{ __html: qr }} />
        <p className="m-0 text-center text-[12.5px] text-muted-ink">
          {TS.cle}
          <br />
          <code className="text-[13px] font-[600] tracking-wide text-ink select-all">{uri ? cleDe(uri) : ""}</code>
        </p>
        <input aria-label={TS.code} placeholder={TS.code} required inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} onChange={(e) => setCode(e.target.value)} className={CHAMP} />
        <ErreursChamps erreur={erreur} />
        <Bas onAnnuler={fermer} bouton={TS.verifier} pret={!!code} envoi={envoi} />
      </form>
    );
  } else if (etape === "secours") {
    corps = (
      <div className="flex flex-col gap-[22px]">
        <div className="flex flex-col gap-2">
          <span className="text-[13px] font-[500] text-muted-ink">{TS.codesSecours}</span>
          <ul className="m-0 grid list-none grid-cols-2 gap-x-4 gap-y-1.5 rounded-2xl bg-champ-5 p-4 font-mono text-[14px] text-ink select-all">
            {secours.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </div>
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => demander(TS.codesNotesConfirmer, TS.codesNotes, () => {
              fermer();
              setSecours([]);
              router.refresh();
            })}
            className="flex h-11 flex-none items-center justify-center rounded-full bg-marque px-5 text-[14px] font-[500] text-on-marque"
          >
            {TS.codesNotes}
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      <LigneBloc
        gauche={<CaseLigne nom="bouclier" />}
        nom={TS.titre}
        sous={active ? TA.parApplication : undefined}
        droite={active ? <span className="font-[500] text-ok">{TA.active}</span> : undefined}
      >
        {active ? (
          <MenuPlus nom={TA.plusDeGestes} elements={[{ texte: TS.retirerDoubleAuthentification, rouge: true, faire: () => ouvrir("retirer") }]} />
        ) : (
          <button type="button" onClick={() => ouvrir("mdp")} className={PETIT}>{TS.activer}</button>
        )}
      </LigneBloc>
      {/* Les codes de secours ne se perdent pas d'un clic au-dehors : la fenêtre se ferme par « J'ai noté mes codes ». */}
      <Fenetre ouvert={etape !== null} onFermer={fermer} titre={TS.titre} fige={etape === "secours"}>
        {corps}
        {fenetre}
        {/* La preuve d'identité, par-dessus la fenêtre dont le geste l'a demandée : le geste repart ensuite. */}
        <FenetrePreuve
          facteurs={facteurs}
          ouvert={apresPreuve !== null}
          fermer={() => setApresPreuve(null)}
          fait={async () => {
            const f = apresPreuve;
            setApresPreuve(null);
            await f?.();
          }}
        />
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
          await authClient.signOut();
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
 * Les clés d'accès : leurs noms sur la ligne, « Ajouter » (le navigateur demande la clé), et dans le « … » chaque clé à renommer
 * ou à supprimer. Un compte qui a déjà une clé ou un code les redonne d'abord ; un compte sans facteur fort ajoute sa première
 * clé dans les 10 minutes qui suivent sa connexion, sinon il se reconnecte.
 */
export function ClesLigne({ cles, facteurs }: { cles: Cle[]; facteurs: Facteurs }) {
  const { router } = useGeste();
  const { demander, avant, fenetre } = useDemande();
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [reconnecter, setReconnecter] = useState(false);
  const [renommee, setRenommee] = useState<{ id: string; nom: string } | null>(null);
  const [apresPreuve, setApresPreuve] = useState<(() => Promise<void>) | null>(null);
  // Deux clés au même nom (le même navigateur) se distinguent par le jour de leur ajout : on supprime la bonne.
  const brut = (c: Cle) => c.nom || TS.cleSansNom;
  const nomDe = (c: Cle) => (cles.filter((x) => brut(x) === brut(c)).length > 1 ? TA.cleDu(brut(c), JOUR.format(new Date(c.creeLe))) : brut(c));
  /** La fenêtre du renommage refermée : son refus part avec elle. */
  const fermerRenommage = () => {
    setRenommee(null);
    setErreur(null);
  };

  /** Un refus de Better Auth : la preuve à donner, la reconnexion, ou une phrase. */
  const refus = (e: object, refaire: () => Promise<void>) => {
    const code = "code" in e ? e.code : undefined;
    if (code === PREUVE_ATTENDUE && (facteurs.cle || facteurs.code)) return setApresPreuve(() => refaire);
    if (code === PREUVE_ATTENDUE || code === "SESSION_NOT_FRESH") return setReconnecter(true);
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

  const ajouter = (): Promise<void> =>
    geste(async () => {
      const { error } = await authClient.passkey.addPasskey({ name: navigateurDe(navigator.userAgent) });
      if (error) return refus(error, ajouter);
      router.refresh();
    });

  const supprimer = (id: string): Promise<void> =>
    geste(async () => {
      const { error } = await authClient.passkey.deletePasskey({ id });
      if (error) return refus(error, () => supprimer(id));
      router.refresh();
    });

  const renommer = (id: string, nom: string): Promise<void> =>
    geste(async () => {
      const { error } = await authClient.passkey.updatePasskey({ id, name: nom });
      if (error) return refus(error, () => renommer(id, nom));
      setRenommee(null);
      router.refresh();
    });

  return (
    <>
      <LigneBloc gauche={<CaseLigne nom="utilisateur" />} nom={TS.cles} sous={cles.length ? cles.map(nomDe).join(", ") : TA.aucuneCle}>
        <button type="button" disabled={envoi} onClick={() => void ajouter()} className={PETIT}>{TA.ajouter}</button>
        <MenuPlus
          nom={TA.plusDeGestes}
          elements={[
            ...cles.map((c) => ({ texte: TA.renommerCleNommee(nomDe(c)), faire: () => (setErreur(null), setRenommee({ id: c.id, nom: c.nom ?? "" })) })),
            ...cles.map((c, i) => ({
              texte: TA.supprimerCleNommee(nomDe(c)),
              rouge: true,
              separe: i === 0,
              faire: () => demander(TA.supprimerCleQuestion(nomDe(c)), TA.supprimer, () => void supprimer(c.id)),
            })),
          ]}
        />
      </LigneBloc>
      {/* Pendant un renommage, son refus (ou la reconnexion demandée) se dit dans sa fenêtre, restée ouverte. */}
      {renommee === null && <Refus texte={erreur} />}
      {renommee === null && reconnecter && <Reconnecter />}
      <Fenetre ouvert={renommee !== null} onFermer={fermerRenommage} titre={TS.cleNom}>
        <form
          onSubmit={avant(TS.renommerCleConfirmer(renommee?.nom.trim() ?? ""), TS.renommerCle, () => {
            const r = renommee;
            if (r && r.nom.trim()) void renommer(r.id, r.nom.trim());
          })}
          className="flex flex-col gap-[22px]"
        >
          <input aria-label={TS.cleNom} placeholder={TS.cleNom} required maxLength={60} value={renommee?.nom ?? ""} onChange={(e) => renommee && setRenommee({ id: renommee.id, nom: e.target.value })} className={CHAMP} />
          <ErreursChamps erreur={erreur} />
          {reconnecter && <Reconnecter />}
          <Bas onAnnuler={fermerRenommage} bouton={TS.renommerCle} pret={!!renommee?.nom.trim()} envoi={envoi} />
        </form>
      </Fenetre>
      {fenetre}
      <FenetrePreuve
        facteurs={facteurs}
        ouvert={apresPreuve !== null}
        fermer={() => setApresPreuve(null)}
        fait={async () => {
          const f = apresPreuve;
          setApresPreuve(null);
          await f?.();
        }}
      />
    </>
  );
}

/** Déconnecter les autres appareils : toutes les sessions se ferment, sauf celle-ci. */
export function AutresAppareils() {
  const { erreur, faire } = useGeste();
  const { demander, fenetre } = useDemande();
  return (
    <>
      <button type="button" onClick={() => demander(TA.deconnecterAutresTitre, TA.deconnecterAutres, () => void faire("/api/admin/compte/sessions", "DELETE"))} className={PETIT + " text-rouge"}>
        {TA.deconnecterAutres}
      </button>
      <Refus texte={erreur} />
      {fenetre}
    </>
  );
}
