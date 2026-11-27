"use client";

import { Check } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CHAMP, ETIQUETTE, Erreur } from "@/components/clone/carte";
import { FenetrePreuve } from "@/components/compte/preuve";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TS } from "@/lib/admin/textes-securite";
import type { Facteurs } from "@/lib/preuve";
import { TC } from "@/lib/textes-clone";

// Mes données (lot C1.4c) : télécharger tout ce que le clone garde (le mot de passe redemandé), ou supprimer le compte
// (parcours de Julien du 27.11.2026) : pourquoi (un choix, « Autre » en dernier, et des précisions facultatives), la
// confirmation, puis l'identité au plancher : la clé d'accès ou le code de l'application (FenetrePreuve, jamais un code de
// secours), ou le mot de passe pour un compte qui n'a ni l'une ni l'autre. Les fenêtres s'ouvrent depuis le menu (menu.tsx).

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
  const [motDePasse, setMotDePasse] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  // Supprimer le compte : l'étape, la raison choisie, les précisions, et la fenêtre de la preuve.
  const [etape, setEtape] = useState<"raison" | "confirmer">("raison");
  const [raison, setRaison] = useState<Raison | null>(null);
  const [precisions, setPrecisions] = useState("");
  const [preuve, setPreuve] = useState(false);
  const fort = facteurs.cle || facteurs.code;
  const fermer = () => {
    fermerMenu();
    setErreur(null);
    setMotDePasse("");
    setEtape("raison");
    setRaison(null);
    setPrecisions("");
  };

  async function telecharger(e: React.FormEvent) {
    e.preventDefault();
    setEnvoi(true);
    setErreur(null);
    const r = await fetch("/api/clone/export", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ motDePasse }) }).catch(() => null);
    setEnvoi(false);
    if (!r?.ok) return setErreur(((await r?.json().catch(() => null)) as { erreur?: string } | null)?.erreur ?? TC.erreurGenerale);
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
    const corps = { raison, precisions, ...(fort ? {} : { motDePasse }) };
    const r = await fetch("/api/clone/effacer", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corps) }).catch(() => null);
    setEnvoi(false);
    if (!r?.ok) {
      const c = ((await r?.json().catch(() => null)) as { erreur?: string; preuve?: unknown } | null) ?? {};
      // Le plancher : la clé d'accès ou le code de l'application, puis la suppression reprend d'elle-même.
      if (c.preuve === true) return setPreuve(true);
      return setErreur(c.erreur ?? TC.erreurGenerale);
    }
    router.replace("/connexion");
    router.refresh();
  }

  const champMotDePasse = (id: string) => (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id} className={ETIQUETTE}>{TC.confirmerMotDePasse}</Label>
      <Input id={id} type="password" required autoComplete="current-password" value={motDePasse} onChange={(e) => setMotDePasse(e.target.value)} className={CHAMP} />
    </div>
  );

  return (
    <>
      <Fenetre ouvert={geste === "telecharger"} fermer={fermer} titre={TC.telechargerConfirmer}>
        <form onSubmit={telecharger} className="flex flex-col gap-3">
          {champMotDePasse("telecharger-mot-de-passe")}
          <Erreur texte={erreur} />
          <div className="mt-1 flex gap-2">
            <Button type="button" variant="outline" className="h-10 flex-1 rounded-full" onClick={fermer}>{TC.annuler}</Button>
            <Button type="submit" disabled={envoi || !motDePasse} className="h-10 flex-1 rounded-full font-bold">{TC.telechargerBouton}</Button>
          </div>
        </form>
      </Fenetre>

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
                className={`flex min-h-[42px] flex-none items-center justify-between gap-3 rounded-xl px-3.5 text-left text-[14.5px] text-ink outline-none hover:bg-bg focus-visible:ring-2 focus-visible:ring-ink/20 ${raison === id ? "bg-bg font-semibold" : ""}`}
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
              className="min-h-[88px] resize-none rounded-xl bg-bg px-3.5 py-3 text-[14px] leading-[21px] text-ink outline-none placeholder:text-faint"
            />
          </div>
          <div className="mt-1 flex gap-2">
            <Button type="button" variant="outline" className="h-10 flex-1 rounded-full" onClick={fermer}>{TC.annuler}</Button>
            <Button type="submit" disabled={!raison} className="h-10 flex-1 rounded-full font-bold">{TC.continuer}</Button>
          </div>
        </form>
      </Fenetre>

      <Fenetre ouvert={geste === "effacer" && etape === "confirmer" && !preuve} fermer={fermer} titre={TC.supprimerConfirmer}>
        <form onSubmit={supprimer} className="flex flex-col gap-3">
          {!fort && champMotDePasse("supprimer-mot-de-passe")}
          <Erreur texte={erreur} />
          <div className="mt-1 flex gap-2">
            <Button type="button" variant="outline" className="h-10 flex-1 rounded-full" onClick={fermer}>{TC.annuler}</Button>
            <Button type="submit" disabled={envoi || (!fort && !motDePasse)} className="h-10 flex-1 rounded-full font-bold">{TC.supprimerBouton}</Button>
          </div>
        </form>
      </Fenetre>

      <FenetrePreuve
        facteurs={facteurs}
        ouvert={geste === "effacer" && preuve}
        fermer={() => setPreuve(false)}
        fait={() => supprimer()}
        secours={false}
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
