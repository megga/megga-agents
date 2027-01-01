"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { enteteCompte } from "@/components/clone/compte-onglet";
import { Erreur } from "@/components/clone/erreur";
import { useAllerDansReglages } from "@/components/clone/reglages";
import { BOUTON, CHAMP, ETIQUETTE } from "@/components/clone/styles";
import { FenetrePreuve } from "@/components/compte/preuve";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Facteurs } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";

// Changer de courriel (docs/clone-agent/24), une étape à la fois : un code à l'adresse actuelle, la nouvelle adresse, son code,
// la confirmation. La route (api/clone/adresse) garde où en est la personne ; un compte qui a une clé d'accès ou l'application
// donne sa preuve d'identité quand elle la demande (FenetrePreuve), puis le geste repart. Un délai passé ramène au début.

type Etape = "debut" | "code-actuelle" | "nouvelle" | "code-nouvelle" | "confirmer" | "fait";

/** Renoncer : un lien discret, à gauche du geste (règle de Julien du 27.11.2026). */
const ANNULER = "mr-auto text-[14px] font-medium text-c-texte-2 hover:text-c-texte";

/** La rangée des actions : le lien discret à gauche, le geste à droite. */
function Actions({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-wrap-reverse items-center justify-end gap-2.5">{children}</div>;
}

export function ChangerAdresse({ actuelle, facteurs }: { actuelle: string; facteurs: Facteurs }) {
  const router = useRouter();
  const aller = useAllerDansReglages();
  const [etape, setEtape] = useState<Etape>("debut");
  const [code, setCode] = useState("");
  const [nouvelle, setNouvelle] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  // Le geste à refaire après la preuve d'identité.
  const [apresPreuve, setApresPreuve] = useState<(() => Promise<void>) | null>(null);

  /** Un geste à la route ; la réponse, ou null après un refus déjà dit à l'écran. */
  async function geste(corps: Record<string, unknown>, refaire: () => Promise<void>): Promise<Response | null> {
    setEnvoi(true);
    setErreur(null);
    try {
      const r = await fetch("/api/clone/adresse", { method: "POST", headers: { "content-type": "application/json", ...enteteCompte() }, body: JSON.stringify(corps) });
      if (r.ok) return r;
      const c = (await r.json().catch(() => ({}))) as { erreur?: string; preuve?: boolean };
      if (r.status === 403 && c.preuve) {
        setApresPreuve(() => refaire);
        return null;
      }
      if (c.erreur === TC.adresseExpiree) {
        setEtape("debut");
        setCode("");
      }
      setErreur(c.erreur ?? TC.erreurGenerale);
      return null;
    } catch {
      setErreur(TC.erreurGenerale);
      return null;
    } finally {
      setEnvoi(false);
    }
  }

  const commencer = async (): Promise<void> => {
    if (await geste({ geste: "actuelle" }, commencer)) {
      setCode("");
      setEtape("code-actuelle");
    }
  };
  const verifierActuelle = async (): Promise<void> => {
    if (await geste({ geste: "verifier-actuelle", code }, verifierActuelle)) {
      setCode("");
      setEtape("nouvelle");
    }
  };
  const envoyerNouvelle = async (): Promise<void> => {
    if (await geste({ geste: "nouvelle", courriel: nouvelle }, envoyerNouvelle)) {
      setCode("");
      setEtape("code-nouvelle");
    }
  };
  const verifierNouvelle = async (): Promise<void> => {
    const r = await geste({ geste: "verifier-nouvelle", code }, verifierNouvelle);
    if (!r) return;
    const c = (await r.json()) as { nouvelle: string };
    setNouvelle(c.nouvelle);
    setEtape("confirmer");
  };
  const confirmer = async (): Promise<void> => {
    if (await geste({ geste: "confirmer" }, confirmer)) {
      setEtape("fait");
      router.refresh();
    }
  };

  const soumettre = (f: () => Promise<void>) => (e: React.FormEvent) => {
    e.preventDefault();
    void f();
  };

  const champCode = (id: string, etiquette: string) => (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id} className={ETIQUETTE}>{etiquette}</Label>
      <Input id={id} required autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={14} value={code} onChange={(e) => setCode(e.target.value)} className={CHAMP} />
    </div>
  );
  const renvoyer = (f: () => Promise<void>) => (
    <button type="button" disabled={envoi} className="mr-auto text-[14px] font-medium text-c-texte-2 hover:text-c-texte" onClick={() => void f()}>
      {TC.renvoyer}
    </button>
  );

  return (
    <>
      {etape === "debut" && (
        <div className="flex flex-col gap-3.5">
          <p className="m-0 text-[15px] text-c-texte-2">{TC.adresseDebut(actuelle)}</p>
          <Erreur texte={erreur} />
          <Actions>
            <button type="button" disabled={envoi} className={ANNULER} onClick={() => aller("/clone/reglages/compte")}>
              {TC.annuler}
            </button>
            <button type="button" disabled={envoi} className={BOUTON} onClick={() => void commencer()}>
              {TC.adresseRecevoir}
            </button>
          </Actions>
        </div>
      )}
      {etape === "code-actuelle" && (
        <form onSubmit={soumettre(verifierActuelle)} className="flex flex-col gap-3.5">
          {champCode("code-actuelle", TC.adresseCodeRecu(actuelle))}
          <Erreur texte={erreur} />
          <Actions>
            {renvoyer(commencer)}
            <button type="submit" disabled={envoi} className={BOUTON}>{TC.continuer}</button>
          </Actions>
        </form>
      )}
      {etape === "nouvelle" && (
        <form onSubmit={soumettre(envoyerNouvelle)} className="flex flex-col gap-3.5">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="nouvelle" className={ETIQUETTE}>{TC.adresseNouvelle}</Label>
            <Input id="nouvelle" type="email" required autoFocus autoComplete="email" value={nouvelle} onChange={(e) => setNouvelle(e.target.value)} className={CHAMP} />
          </div>
          <Erreur texte={erreur} />
          <Actions>
            <button type="submit" disabled={envoi} className={BOUTON}>{TC.continuer}</button>
          </Actions>
        </form>
      )}
      {etape === "code-nouvelle" && (
        <form onSubmit={soumettre(verifierNouvelle)} className="flex flex-col gap-3.5">
          {champCode("code-nouvelle", TC.adresseCodeRecu(nouvelle.trim().toLowerCase()))}
          <Erreur texte={erreur} />
          <Actions>
            {renvoyer(envoyerNouvelle)}
            <button type="submit" disabled={envoi} className={BOUTON}>{TC.continuer}</button>
          </Actions>
        </form>
      )}
      {etape === "confirmer" && (
        <div className="flex flex-col gap-3.5">
          <p className="m-0 text-[15px] font-medium text-c-texte">{TC.adresseConfirmer(actuelle, nouvelle)}</p>
          <Erreur texte={erreur} />
          <Actions>
            <button type="button" disabled={envoi} className={ANNULER} onClick={() => aller("/clone/reglages/compte")}>
              {TC.annuler}
            </button>
            <button type="button" disabled={envoi} className={BOUTON} onClick={() => void confirmer()}>
              {TC.adresseRemplacer}
            </button>
          </Actions>
        </div>
      )}
      {etape === "fait" && (
        <div className="flex flex-col gap-3.5">
          <p role="status" className="m-0 text-[15px] font-medium text-c-texte">{TC.adresseChangee}</p>
        </div>
      )}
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
