"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Confirmation } from "@/components/admin/confirmation";
import { envoyer } from "@/components/admin/envoyer";
import { Fait } from "@/components/admin/erreurs";
import { cadre, champ, etiquette, titreBloc } from "@/components/admin/formulaire";
import { Pastille } from "@/components/admin/pastille";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TP } from "@/lib/admin/textes-parrainage";

// Les gestes de MEGGA sur le parrainage (docs/parrainage.md), chacun derrière une confirmation qui dit son effet ; la page
// se relit ensuite. Les entreprises passent par /api/admin/clients/{id}/parrainage, les clones par /api/admin/clones/parrainage.

export type Produit = "atelier" | "clone";

/** Refuser un parrainage encore inscrit : personne ne sera crédité. */
export function RefuserParrainage({ produit, filleul }: { produit: Produit; filleul: string }) {
  const router = useRouter();
  return (
    <Confirmation
      titre={TP.refuserTitre}
      effet={TP.refuserEffet}
      bouton={TP.refuser}
      onConfirmer={async () => {
        if (produit === "atelier") await envoyer(`/api/admin/clients/${encodeURIComponent(filleul)}/parrainage/refuser`, "POST", {});
        else await envoyer("/api/admin/clones/parrainage/refuser", "POST", { filleul });
        router.refresh();
      }}
    >
      {TP.refuser}
    </Confirmation>
  );
}

const suspendreOuRetablir = (produit: Produit, qui: string, suspendu: boolean) =>
  produit === "atelier"
    ? envoyer(`/api/admin/clients/${encodeURIComponent(qui)}/parrainage/code`, "PUT", { suspendu })
    : envoyer("/api/admin/clones/parrainage/code", "POST", { titulaire: qui, suspendu });

/**
 * Le code d'un parrain : un client choisi dans la liste (atelier), ou l'identifiant d'un titulaire (clones, la colonne
 * Parrain de la liste). suspendus : les codes suspendus quand la vue les donne (atelier) ; alors seul le geste utile se
 * propose, avec l'état ; sans eux (clones), suspendre et rétablir se proposent tous deux.
 */
export function CodeParrain({ produit, clients, suspendus }: { produit: Produit; clients?: { id: string; nom: string }[]; suspendus: string[] | null }) {
  const router = useRouter();
  const [qui, setQui] = useState("");
  const [fait, setFait] = useState<string | null>(null);
  const choisi = qui.trim();
  const etat = suspendus && choisi ? suspendus.includes(choisi) : null;
  const geste = (suspendu: boolean) => async () => {
    setFait(null);
    await suspendreOuRetablir(produit, choisi, suspendu);
    setFait(suspendu ? TP.codeSuspenduFait : TP.codeRetabliFait);
    router.refresh();
  };
  return (
    <section className={cadre}>
      <h2 className={titreBloc}>{TP.codeDe}</h2>
      <div className="flex max-w-[420px] flex-col gap-1.5">
        {clients ? (
          <>
            <Label htmlFor="parrainage-qui" className={etiquette}>{TP.client}</Label>
            <select id="parrainage-qui" value={qui} onChange={(e) => { setQui(e.target.value); setFait(null); }} className={"trait " + champ}>
              <option value="" disabled>{TP.choisirClient}</option>
              {clients.map((c) => <option key={c.id} value={c.id}>{c.nom}</option>)}
            </select>
          </>
        ) : (
          <>
            <Label htmlFor="parrainage-qui" className={etiquette}>{TP.identifiantTitulaire}</Label>
            <Input id="parrainage-qui" value={qui} autoComplete="off" spellCheck={false} onChange={(e) => { setQui(e.target.value); setFait(null); }} className={champ} />
          </>
        )}
      </div>
      {etat !== null && <span><Pastille etat={etat ? "accent" : "ok"} texte={etat ? TP.codeSuspendu : TP.codeActif} /></span>}
      <div className="flex flex-wrap gap-2">
        {etat !== true && (
          <Confirmation titre={TP.suspendreTitre} effet={TP.suspendreEffet} bouton={TP.suspendre} desactive={!choisi} onConfirmer={geste(true)}>
            {TP.suspendre}
          </Confirmation>
        )}
        {etat !== false && (
          <Confirmation titre={TP.retablirTitre} effet={TP.retablirEffet} bouton={TP.retablir} desactive={!choisi} onConfirmer={geste(false)}>
            {TP.retablir}
          </Confirmation>
        )}
      </div>
      <Fait texte={fait} />
    </section>
  );
}

