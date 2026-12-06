"use client";

import { useEffect, useState } from "react";
import { envoyer, refusDe, refusPreuve } from "@/components/admin/envoyer";
import { ERREUR_FENETRE, ErreursChamps } from "@/components/admin/erreurs";
import { CHAMP, ETIQUETTE, Fenetre, LIEN, PLEIN, RANGEE_BAS, SOUS_TITRE, useGeste } from "@/components/admin/gestes-dossier";
import { useNote } from "@/components/admin/note";
import { TA } from "@/lib/admin/textes";
import { TS } from "@/lib/admin/textes-securite";
import { masquerAdresse } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";
import { usePreuveCompte } from "@/components/admin/preuve-compte";

// Changer l'e-mail du compte (toile Console MEGGA, Reglages.dc.html, R-Email à R-Email-Prise), par api/admin/compte/courriel :
// un code part à l'adresse actuelle dès l'ouverture, puis la nouvelle adresse, son code, et « Remplacer A par B ? ». Chaque
// étape dit son refus sous son champ (code incorrect, délai passé, adresse identique ou déjà prise) ; « Renvoyer le code »
// redemande le code de l'étape. La preuve d'identité, si le serveur la demande, s'ouvre par-dessus, puis le geste repart.

type Etape = "actuelle" | "nouvelle" | "code-nouvelle" | "remplacer";

export function FenetreCourriel({ ouvert, fermer, courriel }: { ouvert: boolean; fermer: () => void; courriel: string }) {
  const { router } = useGeste();
  const { apresRefus, preuveOuverte } = usePreuveCompte();
  const dire = useNote();
  const [etape, setEtape] = useState<Etape>("actuelle");
  const [code, setCode] = useState("");
  const [nouvelle, setNouvelle] = useState("");
  // Le code parti (la ligne sous le titre), et s'il en remplace un autre.
  const [parti, setParti] = useState<{ renvoye: boolean } | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);

  /** Un geste du parcours : vrai s'il a réussi ; un refus se dit, la preuve s'ouvre si le serveur l'attend. */
  async function geste<T>(corps: Record<string, unknown>, refaire: () => unknown): Promise<{ ok: true; r: T | null } | { ok: false }> {
    setEnvoi(true);
    setErreur(null);
    try {
      return { ok: true, r: await envoyer<T>("/api/admin/compte/courriel", "POST", corps) };
    } catch (e) {
      if (refusPreuve(e)) apresRefus(refaire);
      else {
        const texte = refusDe(e).erreur;
        // Le délai passé : tout reprend au code de l'adresse actuelle (la toile, R-Email-Delai).
        if (texte === TC.adresseExpiree) {
          setEtape("actuelle");
          setParti(null);
        }
        setErreur(texte);
      }
      return { ok: false };
    } finally {
      setEnvoi(false);
    }
  }

  const demanderActuelle = async (renvoye = false): Promise<void> => {
    const r = await geste({ geste: "actuelle" }, () => demanderActuelle(renvoye));
    if (!r.ok) return;
    setEtape("actuelle");
    setCode("");
    setParti({ renvoye });
  };
  const verifierActuelle = async (): Promise<void> => {
    if (!(await geste({ geste: "verifier-actuelle", code: code.replace(/\s/g, "") }, verifierActuelle)).ok) return;
    setEtape("nouvelle");
    setCode("");
    setParti(null);
  };
  const demanderNouvelle = async (renvoye = false): Promise<void> => {
    if (!(await geste({ geste: "nouvelle", courriel: nouvelle.trim() }, () => demanderNouvelle(renvoye))).ok) return;
    setEtape("code-nouvelle");
    setCode("");
    setParti({ renvoye });
  };
  const verifierNouvelle = async (): Promise<void> => {
    const r = await geste<{ nouvelle: string }>({ geste: "verifier-nouvelle", code: code.replace(/\s/g, "") }, verifierNouvelle);
    if (!r.ok) return;
    if (r.r?.nouvelle) setNouvelle(r.r.nouvelle);
    setEtape("remplacer");
    setCode("");
  };
  const remplacer = async (): Promise<void> => {
    if (!(await geste({ geste: "confirmer" }, remplacer)).ok) return;
    fermer();
    dire(TA.courrielChange);
    router.refresh();
  };

  // À l'ouverture, une fois : le code part à l'adresse actuelle. Le départ attend la fin du tour : en mode strict (next dev),
  // le premier montage est défait aussitôt et son départ annulé, le second part ; en production, un seul montage, un seul code.
  useEffect(() => {
    const t = setTimeout(() => void demanderActuelle(), 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const adresseCode = etape === "code-nouvelle" ? nouvelle.trim().toLowerCase() : masquerAdresse(courriel);
  const titre = etape === "remplacer" ? TC.adresseConfirmer(courriel, nouvelle.trim().toLowerCase()) : TC.adresseChanger;
  const soumettre = (f: () => Promise<void>) => (e: React.FormEvent) => {
    e.preventDefault();
    if (!envoi) void f();
  };

  return (
    <Fenetre ouvert={ouvert && !preuveOuverte} onFermer={fermer} titre={titre}>
      {(etape === "actuelle" || etape === "code-nouvelle") && (
        <form onSubmit={soumettre(etape === "actuelle" ? verifierActuelle : verifierNouvelle)} className="flex flex-col gap-5">
          {/* La ligne réservée : l'adresse s'écrit quand le code est parti, sans que la fenêtre grandisse. */}
          <p role="status" className={SOUS_TITRE + " m-0 min-h-5 [overflow-wrap:anywhere]"}>
            {parti ? `${parti.renvoye ? TC.nouveauCodeEnvoyeA : TC.codeEnvoyeA} ${adresseCode}` : ""}
          </p>
          <div className="flex max-w-[220px] flex-col gap-1.5">
            <label htmlFor="courriel-code" className={ETIQUETTE}>{TS.codeRecu}</label>
            <input
              id="courriel-code"
              autoFocus
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={7}
              value={code}
              onChange={(e) => {
                setCode(e.target.value);
                setErreur(null);
              }}
              className={CHAMP + " tabular-nums"}
            />
          </div>
          <ErreursChamps erreur={erreur} fenetre />
          <div className={RANGEE_BAS}>
            <button type="button" disabled={envoi} onClick={() => void (etape === "actuelle" ? demanderActuelle(true) : demanderNouvelle(true))} className={LIEN + " mr-auto"}>
              {TC.renvoyer}
            </button>
            <button type="button" onClick={fermer} className={LIEN}>{TA.annuler}</button>
            <button type="submit" disabled={!code.trim() || envoi} className={PLEIN}>{TC.continuer}</button>
          </div>
        </form>
      )}
      {etape === "nouvelle" && (
        <form onSubmit={soumettre(() => demanderNouvelle())} className="flex flex-col gap-5">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="courriel-nouvelle" className={ETIQUETTE}>{TC.adresseNouvelle}</label>
            <input
              id="courriel-nouvelle"
              type="email"
              autoFocus
              autoComplete="email"
              value={nouvelle}
              onChange={(e) => {
                setNouvelle(e.target.value);
                setErreur(null);
              }}
              className={CHAMP}
            />
          </div>
          <ErreursChamps erreur={erreur} fenetre />
          <div className={RANGEE_BAS}>
            <button type="button" onClick={fermer} className={LIEN}>{TA.annuler}</button>
            <button type="submit" disabled={!nouvelle.trim() || envoi} className={PLEIN}>{TC.continuer}</button>
          </div>
        </form>
      )}
      {etape === "remplacer" && (
        <div className="flex flex-col gap-5">
          {erreur && <p role="alert" className={"m-0 text-center " + ERREUR_FENETRE.replace("-mt-2 ", "")}>{erreur}</p>}
          <div className={RANGEE_BAS}>
            <button type="button" onClick={fermer} className={LIEN}>{TA.annuler}</button>
            <button type="button" disabled={envoi} onClick={() => void remplacer()} className={PLEIN}>{TC.adresseRemplacer}</button>
          </div>
        </div>
      )}
    </Fenetre>
  );
}
