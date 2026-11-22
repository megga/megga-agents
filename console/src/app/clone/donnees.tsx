"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { CHAMP, ETIQUETTE, Erreur } from "@/components/clone/carte";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TC } from "@/lib/textes-clone";

// Mes données (lot C1.4c) : télécharger tout ce que le clone garde, ou l'effacer avec le compte. Chaque geste se confirme et
// redemande le mot de passe.

const DISCRET = "h-10 rounded-full px-5";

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

export function MesDonnees() {
  const router = useRouter();
  const [geste, setGeste] = useState<"telecharger" | "effacer" | null>(null);
  const [motDePasse, setMotDePasse] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const fermer = () => {
    setGeste(null);
    setErreur(null);
    setMotDePasse("");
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

  async function effacer(e: React.FormEvent) {
    e.preventDefault();
    setEnvoi(true);
    setErreur(null);
    const r = await fetch("/api/clone/effacer", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ motDePasse }) }).catch(() => null);
    setEnvoi(false);
    if (!r?.ok) return setErreur(((await r?.json().catch(() => null)) as { erreur?: string } | null)?.erreur ?? TC.erreurGenerale);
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
    <section aria-labelledby="mes-donnees" className="flex flex-col items-center gap-2.5">
      <h2 id="mes-donnees" className="m-0 text-[13px] font-semibold text-muted-ink">{TC.mesDonnees}</h2>
      <div className="flex flex-wrap justify-center gap-2">
        <Button type="button" variant="outline" className={DISCRET} onClick={() => setGeste("telecharger")}>{TC.telecharger}</Button>
        <Button type="button" variant="outline" className={DISCRET} onClick={() => setGeste("effacer")}>{TC.effacer}</Button>
      </div>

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

      <Fenetre ouvert={geste === "effacer"} fermer={fermer} titre={TC.effacerConfirmer}>
        <form onSubmit={effacer} className="flex flex-col gap-3">
          {champMotDePasse("effacer-mot-de-passe")}
          <Erreur texte={erreur} />
          <div className="mt-1 flex gap-2">
            <Button type="button" variant="outline" className="h-10 flex-1 rounded-full" onClick={fermer}>{TC.annuler}</Button>
            <Button type="submit" disabled={envoi || !motDePasse} className="h-10 flex-1 rounded-full font-bold">{TC.effacerBouton}</Button>
          </div>
        </form>
      </Fenetre>
    </section>
  );
}
