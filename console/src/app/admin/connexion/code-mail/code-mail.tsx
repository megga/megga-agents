"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { BasEquipe, BOUTON_EQUIPE, CODE_EQUIPE, EnAttente, ErreurEquipe, LIEN_EQUIPE, TITRE_EQUIPE } from "@/components/admin/cadre-equipe";
import { Label } from "@/components/ui/label";
import { TA } from "@/lib/admin/textes";
import { TC } from "@/lib/textes-clone";

const ROUTE = "/api/equipe/code-mail";

/** Le code reçu par e-mail : envoyé dès l'ouverture, puis « Renvoyer le code » à gauche et « Vérifier » à droite (toile v249). */
export function CodeMailEquipe() {
  const [code, setCode] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [renvoye, setRenvoye] = useState(false);
  const router = useRouter();
  const parti = useRef(false);

  async function demander(geste: "envoyer" | "verifier", corps: Record<string, string> = {}): Promise<Response | null> {
    try {
      return await fetch(ROUTE, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ geste, ...corps }) });
    } catch {
      return null;
    }
  }

  /** La session ne l'attend plus, ou n'existe plus : l'entrée de l'équipe dit la suite. */
  function sortir() {
    router.replace("/admin/connexion");
    router.refresh();
  }

  async function envoyerCode(): Promise<boolean> {
    const r = await demander("envoyer");
    if (r && (r.status === 401 || r.status === 409)) {
      sortir();
      return false;
    }
    if (!r || !r.ok) {
      setErreur(r?.status === 429 ? TC.erreurTropDeDemandes : TC.erreurGenerale);
      return false;
    }
    return true;
  }

  // Le code part une fois, à l'ouverture.
  useEffect(() => {
    if (parti.current) return;
    parti.current = true;
    void envoyerCode();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- une seule fois, à l'ouverture
  }, []);

  async function renvoyer() {
    setErreur(null);
    setCode("");
    if (!(await envoyerCode())) return;
    // « Code renvoyé » le temps de le lire, puis on peut en redemander un (5 par heure au plus, côté serveur).
    setRenvoye(true);
    setTimeout(() => setRenvoye(false), 20_000);
  }

  async function valider(e: React.FormEvent) {
    e.preventDefault();
    setErreur(null);
    setEnvoi(true);
    const r = await demander("verifier", { code: code.replace(/\s/g, "") });
    if (r && (r.status === 401 || r.status === 409)) return sortir();
    if (!r || !r.ok) {
      setEnvoi(false);
      return setErreur(r?.status === 400 ? TC.erreurCode : TC.erreurGenerale);
    }
    router.replace("/admin");
    router.refresh();
  }

  return (
    <>
      <h1 className={TITRE_EQUIPE}>{TA.codeMailTitre}</h1>
      <form onSubmit={valider} className="flex flex-col gap-[18px]">
        <Label htmlFor="entree-code-mail" className="sr-only">{TA.codeMailChamp}</Label>
        <input
          id="entree-code-mail"
          required
          autoFocus
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={14}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          className={CODE_EQUIPE}
        />
        <ErreurEquipe texte={erreur} />
        <BasEquipe
          gauche={
            <button type="button" className={LIEN_EQUIPE} disabled={renvoye} onClick={() => void renvoyer()}>
              {renvoye ? TA.codeRenvoye : TA.renvoyerCode}
            </button>
          }
        >
          <button type="submit" disabled={envoi} className={BOUTON_EQUIPE}><EnAttente occupe={envoi}>{TC.verifier}</EnAttente></button>
        </BasEquipe>
      </form>
    </>
  );
}
