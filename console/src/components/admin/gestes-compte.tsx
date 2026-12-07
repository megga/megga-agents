"use client";

import { useState } from "react";
import { useDemande } from "@/components/admin/demande";
import { envoyer, refusDe } from "@/components/admin/envoyer";
import { ErreursChamps } from "@/components/admin/erreurs";
import { Bas, CHAMP, Fenetre, MenuPlus, useGeste, type ElementMenu } from "@/components/admin/gestes-dossier";
import { TA } from "@/lib/admin/textes";
import { TS } from "@/lib/admin/textes-securite";

// Les gestes sur un compte, dans le « … » de la ligne ou de la tête qui le montre (lot D5, l'écran Comptes fondu) : déconnecter
// partout, retirer sa double authentification, suspendre (avec son motif, que la route exige et que le journal garde) ou
// réactiver. Seulement ceux que le membre a la main de faire (peutSuspendre, peutRetirerDoubleAuthentification), calculés côté
// serveur. Chacun se confirme ; un refus ou un avertissement rendu par la route se dit dessous.

export type GestesSurCompte = { id: string; nom: string; suspendu: boolean; sessions: number; deuxFacteurs: boolean; main: boolean };

const compte = (id: string) => `/api/admin/comptes/${encodeURIComponent(id)}`;

/** apres : les gestes de l'écran qui montre le compte (Retirer de l'équipe), au bout du même « … », sous un trait. */
export function MenuCompte({ c, apres = [] }: { c: GestesSurCompte; apres?: ElementMenu[] }) {
  const { router } = useGeste();
  const { demander, fenetre } = useDemande();
  const [message, setMessage] = useState<{ texte: string; classe: string } | null>(null);
  const [suspendre, setSuspendre] = useState(false);
  const [motif, setMotif] = useState("");
  const [envoi, setEnvoi] = useState(false);

  /** Le geste, puis la page relue, réussi ou non. */
  async function agir(url: string, methode: "POST" | "DELETE", corps?: unknown): Promise<boolean> {
    setMessage(null);
    try {
      const r = await envoyer<{ avertissement?: unknown }>(url, methode, corps);
      if (typeof r?.avertissement === "string") setMessage({ texte: r.avertissement, classe: "text-warn" });
      return true;
    } catch (e) {
      setMessage({ texte: refusDe(e).erreur, classe: "text-rouge" });
      return false;
    } finally {
      router.refresh();
    }
  }

  const elements: ElementMenu[] = [];
  if (c.main && c.sessions > 0) elements.push({ texte: TA.deconnecterPartout, faire: () => demander(TA.deconnecterTitre(c.nom), TA.deconnecterPartout, () => void agir(`${compte(c.id)}/sessions`, "DELETE")) });
  if (c.deuxFacteurs) elements.push({ texte: TS.retirerDoubleAuthentification, faire: () => demander(TS.retirerPour(c.nom), TS.retirer, () => void agir(`${compte(c.id)}/double-authentification`, "DELETE")) });
  if (c.main && c.suspendu) elements.push({ texte: TA.reactiver, separe: elements.length > 0, faire: () => demander(TA.reactiverTitre(c.nom), TA.reactiver, () => void agir(`${compte(c.id)}/suspension`, "DELETE")) });
  if (c.main && !c.suspendu) elements.push({ texte: TA.suspendre, rouge: true, separe: elements.length > 0, faire: () => (setMotif(""), setMessage(null), setSuspendre(true)) });
  apres.forEach((e, i) => elements.push({ ...e, separe: e.separe || (i === 0 && elements.length > 0) }));

  async function confirmerSuspension(e: React.FormEvent) {
    e.preventDefault();
    if (!motif.trim()) return;
    setEnvoi(true);
    if (await agir(`${compte(c.id)}/suspension`, "POST", { motif: motif.trim() })) setSuspendre(false);
    setEnvoi(false);
  }
  /** La fenêtre du motif refermée sans suspendre : son refus part avec elle. */
  const fermer = () => {
    setSuspendre(false);
    setMessage(null);
  };

  if (!elements.length) return null;
  return (
    <div className="flex flex-col items-end gap-1">
      <MenuPlus nom={TA.gestesPour(c.nom)} elements={elements} />
      {/* Un refus de la suspension se dit dans sa fenêtre, restée ouverte ; les autres gestes, sous le « … ». */}
      {message && !suspendre && <p role={message.classe === "text-rouge" ? "alert" : "status"} className={"m-0 max-w-[320px] text-right text-[13px] font-[500] " + message.classe}>{message.texte}</p>}
      <Fenetre ouvert={suspendre} onFermer={fermer} titre={TA.suspendreTitre(c.nom)}>
        <form onSubmit={confirmerSuspension} className="flex flex-col gap-[22px]">
          <input aria-label={TA.motif} placeholder={TA.motif} value={motif} maxLength={200} autoComplete="off" onChange={(e) => setMotif(e.target.value)} className={CHAMP} />
          <ErreursChamps erreur={message?.classe === "text-rouge" ? message.texte : null} />
          <Bas onAnnuler={fermer} bouton={TA.suspendre} pret={!!motif.trim()} envoi={envoi} />
        </form>
      </Fenetre>
      {fenetre}
    </div>
  );
}
