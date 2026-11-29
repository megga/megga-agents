"use client";

import { Check } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ETIQUETTE, Erreur } from "@/components/clone/carte";
import { FenetrePreuve } from "@/components/compte/preuve";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { TS } from "@/lib/admin/textes-securite";
import type { Facteurs } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";
import { BLEU } from "./gestes";

// Mes données (lot C1.4c) : télécharger tout ce que le clone garde, ou supprimer le compte. Télécharger se confirme, puis
// attend la preuve d'identité, comme toute modification du compte (lot 4 de l'audit, B4) : la clé d'accès, le code de
// l'application ou un code de secours, ou un code reçu par e-mail pour un compte sans l'une ni l'autre ; jamais le mot de
// passe, qu'un compte né de Google, Microsoft ou Apple n'a pas. Supprimer (parcours de Julien du 27.11.2026) : pourquoi (un
// choix, « Autre » en dernier, et des précisions facultatives), la confirmation, puis l'identité au plancher : la clé d'accès
// ou le code de l'application (FenetrePreuve, jamais un code de secours), ou un code reçu par e-mail pour un compte qui n'a
// ni l'une ni l'autre. Fermer la preuve ramène à la confirmation. Les fenêtres s'ouvrent depuis le menu (menu.tsx).

export type GesteDonnees = "telecharger" | "effacer";

type Raison = keyof typeof TC.raisonsDepart;
const RAISONS = Object.entries(TC.raisonsDepart) as [Raison, string][];

function Fenetre({ ouvert, fermer, titre, children }: { ouvert: boolean; fermer: () => void; titre: string; children: React.ReactNode }) {
  return (
    <Dialog open={ouvert} onOpenChange={(o) => !o && fermer()}>
      <DialogContent className="max-w-[380px] rounded-[24px]">
        <DialogTitle className="pr-6 text-[17px] font-bold">{titre}</DialogTitle>
        {children}
      </DialogContent>
    </Dialog>
  );
}

export function FenetresDonnees({ geste, fermer: fermerMenu, facteurs }: { geste: GesteDonnees | null; fermer: () => void; facteurs: Facteurs }) {
  const router = useRouter();
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  // Supprimer le compte : l'étape, la raison choisie, les précisions.
  const [etape, setEtape] = useState<"raison" | "confirmer">("raison");
  const [raison, setRaison] = useState<Raison | null>(null);
  const [precisions, setPrecisions] = useState("");
  // La fenêtre de la preuve, et le geste qui l'attend.
  const [preuve, setPreuve] = useState<GesteDonnees | null>(null);
  const fort = facteurs.cle || facteurs.code;
  const fermer = () => {
    fermerMenu();
    setErreur(null);
    setEtape("raison");
    setRaison(null);
    setPrecisions("");
    setPreuve(null);
  };

  /** Le refus d'une route : la fenêtre de la preuve quand elle la demande, sinon la phrase dite. */
  async function refuse(r: Response | null, g: GesteDonnees) {
    const c = ((await r?.json().catch(() => null)) as { erreur?: string; preuve?: unknown } | null) ?? {};
    if (r?.status === 403 && c.preuve === true) return setPreuve(g);
    setErreur(c.erreur ?? TC.erreurGenerale);
  }

  async function telecharger(e?: React.FormEvent) {
    e?.preventDefault();
    setEnvoi(true);
    setErreur(null);
    const r = await fetch("/api/clone/export", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).catch(() => null);
    setEnvoi(false);
    // Sans preuve récente : « Confirmez votre identité », puis le téléchargement repart de lui-même.
    if (!r?.ok) return refuse(r, "telecharger");
    const url = URL.createObjectURL(await r.blob());
    const lien = Object.assign(document.createElement("a"), { href: url, download: "mon-clone.json" });
    document.body.append(lien);
    lien.click();
    lien.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    fermer();
  }

  async function supprimer(e?: React.FormEvent) {
    e?.preventDefault();
    if (!raison) return;
    setEnvoi(true);
    setErreur(null);
    const corps = { raison, precisions };
    const r = await fetch("/api/clone/effacer", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corps) }).catch(() => null);
    setEnvoi(false);
    // Le plancher : la clé d'accès ou le code de l'application, puis la suppression reprend d'elle-même.
    if (!r?.ok) return refuse(r, "effacer");
    router.replace("/connexion");
    router.refresh();
  }

  return (
    <>
      <Fenetre ouvert={geste === "telecharger" && preuve === null} fermer={fermer} titre={TC.telechargerConfirmer}>
        <form onSubmit={telecharger} className="flex flex-col gap-3">
          <Erreur texte={erreur} />
          <div className="mt-1 flex gap-2">
            <Button type="button" variant="outline" className="h-10 flex-1 rounded-full" onClick={fermer}>{TC.annuler}</Button>
            <Button type="submit" disabled={envoi} className={`h-10 flex-1 rounded-full font-bold ${BLEU}`}>{TC.telechargerBouton}</Button>
          </div>
        </form>
      </Fenetre>

      <FenetrePreuve facteurs={facteurs} ouvert={geste === "telecharger" && preuve === "telecharger"} fermer={() => setPreuve(null)} fait={() => telecharger()} parCourriel />

      <Fenetre ouvert={geste === "effacer" && etape === "raison"} fermer={fermer} titre={TC.pourquoiPartir}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (raison) setEtape("confirmer");
          }}
          className="flex flex-col gap-3"
        >
          <div role="radiogroup" aria-label={TC.pourquoiPartir} className="-mx-1.5 flex max-h-[320px] flex-col gap-0.5 overflow-y-auto px-1.5">
            {RAISONS.map(([id, texte]) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={raison === id}
                onClick={() => setRaison(id)}
                className={`flex min-h-[42px] flex-none items-center justify-between gap-3 rounded-xl px-3.5 text-left text-[14.5px] text-ink outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-ink/20 ${raison === id ? "bg-hover font-semibold" : ""}`}
              >
                {texte}
                <Check className={`size-[18px] flex-none ${raison === id ? "opacity-100" : "opacity-0"}`} strokeWidth={2.2} aria-hidden />
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="supprimer-precisions" className={ETIQUETTE}>{TC.precisions}</Label>
            <textarea
              id="supprimer-precisions"
              value={precisions}
              maxLength={2000}
              onChange={(e) => setPrecisions(e.target.value)}
              className="trait min-h-[88px] resize-none rounded-xl bg-transparent px-3.5 py-3 text-[14px] leading-[21px] text-ink outline-none placeholder:text-faint focus-visible:border-trait-fort"
            />
          </div>
          <div className="mt-1 flex gap-2">
            <Button type="button" variant="outline" className="h-10 flex-1 rounded-full" onClick={fermer}>{TC.annuler}</Button>
            <Button type="submit" disabled={!raison} className={`h-10 flex-1 rounded-full font-bold ${BLEU}`}>{TC.continuer}</Button>
          </div>
        </form>
      </Fenetre>

      <Fenetre ouvert={geste === "effacer" && etape === "confirmer" && preuve === null} fermer={fermer} titre={TC.supprimerConfirmer}>
        <form onSubmit={supprimer} className="flex flex-col gap-3">
          <Erreur texte={erreur} />
          <div className="mt-1 flex gap-2">
            <Button type="button" variant="outline" className="h-10 flex-1 rounded-full" onClick={fermer}>{TC.annuler}</Button>
            <Button type="submit" disabled={envoi} className={`h-10 flex-1 rounded-full font-bold ${BLEU}`}>{TC.supprimerBouton}</Button>
          </div>
        </form>
      </Fenetre>

      <FenetrePreuve
        facteurs={facteurs}
        ouvert={geste === "effacer" && preuve === "effacer"}
        fermer={() => setPreuve(null)}
        fait={() => supprimer()}
        secours={false}
        parCourriel={!fort}
        sansFacteur={
          <>
            {TS.sansFacteur}{" "}
            <Link href="/clone/securite" className="font-bold text-ink hover:underline">
              {TC.securite}
            </Link>
          </>
        }
      />
    </>
  );
}
