"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useDemande } from "@/components/admin/demande";
import { EtatPlein } from "@/components/admin/dossiers";
import { envoyer, refusDe } from "@/components/admin/envoyer";
import { ErreursChamps } from "@/components/admin/erreurs";
import { Liste } from "@/components/admin/liste";
import { useNote } from "@/components/admin/note";
import type { ChampErreur } from "@/lib/admin/champs";
import { TA } from "@/lib/admin/textes";
import { TAG } from "@/lib/admin/textes-argent";
import { TP } from "@/lib/admin/textes-parrainage";
import { reglageDe, type ReglageParrainage } from "@/lib/parrainage";

// Les gestes du parrainage dans Argent (toile Console MEGGA, Argent.dc.html, états Parrainage et Parrainage, refuser) :
// refuser un parrainage encore inscrit, le réglage des entreprises (Parrainage ouvert, les conversations du parrain et du
// filleul, le maximum par an), suspendre ou rétablir le code d'un client ou d'un titulaire. Chacun par sa route d'avant,
// derrière une question (titre et bouton de la toile), puis le toast ; la page se relit ensuite.

export type Produit = "atelier" | "clone";

/** Refuser un parrainage encore inscrit : personne ne sera crédité. */
export function Refuser({ produit, filleul }: { produit: Produit; filleul: string }) {
  const router = useRouter();
  const dire = useNote();
  const { demander, fenetre } = useDemande();
  const refuser = async () => {
    try {
      if (produit === "atelier") await envoyer(`/api/admin/clients/${encodeURIComponent(filleul)}/parrainage/refuser`, "POST", {});
      else await envoyer("/api/admin/clones/parrainage/refuser", "POST", { filleul });
      dire(TAG.parrainageRefuse);
      router.refresh();
    } catch (e) {
      dire(refusDe(e).erreur);
    }
  };
  return (
    <>
      <button type="button" className="ko-btn2" onClick={() => demander(TP.refuserTitre, TP.refuser, () => void refuser())}>{TP.refuser}</button>
      {fenetre}
    </>
  );
}

type Nombres = Exclude<keyof ReglageParrainage, "actif">;
const CHAMPS: { cle: Nombres; titre: string }[] = [
  { cle: "conversations_parrain", titre: TAG.pourLeParrain },
  { cle: "conversations_filleul", titre: TAG.pourLeFilleul },
  { cle: "plafond_annuel", titre: TAG.maximumParAn },
];
const nombresDe = (r: ReglageParrainage): Record<Nombres, string> => ({
  conversations_parrain: String(r.conversations_parrain), conversations_filleul: String(r.conversations_filleul), plafond_annuel: String(r.plafond_annuel),
});

/** Le réglage des entreprises (carte du panneau) ; regler : tarifs.regler sur un périmètre complet, sinon il se lit. */
export function Reglage({ reglage, regler }: { reglage: ReglageParrainage; regler: boolean }) {
  const router = useRouter();
  const dire = useNote();
  const { demander, fenetre } = useDemande();
  const [garde, setGarde] = useState(reglage);
  const [actif, setActif] = useState(reglage.actif);
  const [nombres, setNombres] = useState(() => nombresDe(reglage));
  const [refus, setRefus] = useState<{ erreur: string; champs: ChampErreur[] } | null>(null);
  const change = actif !== garde.actif || CHAMPS.some((c) => nombres[c.cle].trim() !== String(garde[c.cle]));

  async function enregistrer() {
    setRefus(null);
    try {
      const r = reglageDe(await envoyer("/api/admin/parrainage", "PUT", { actif, ...Object.fromEntries(CHAMPS.map((c) => [c.cle, Number(nombres[c.cle])])) }));
      setGarde(r);
      setActif(r.actif);
      setNombres(nombresDe(r));
      dire(TP.reglageEnregistre);
      router.refresh();
    } catch (e) {
      setRefus(refusDe(e));
    }
  }

  return (
    <section className="ag-carte" aria-label={TAG.conversationsOffertes}>
      <span className="ko-et">{TAG.conversationsOffertes}</span>
      <button type="button" className="ag-coche" role="checkbox" aria-checked={actif} disabled={!regler} onClick={() => setActif((x) => !x)}>
        <span className="ag-case" data-on={actif ? "" : undefined}>
          <svg viewBox="0 0 24 24" aria-hidden><path d="M6 12.5l4 4 8-9" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </span>
        {TP.actif}
      </button>
      <div className="ag-champs">
        {CHAMPS.map((c) => (
          <div key={c.cle} className="ag-champ">
            <label htmlFor={`ag-${c.cle}`}>{c.titre}</label>
            <input id={`ag-${c.cle}`} className="ag-saisie" type="text" inputMode="numeric" autoComplete="off" readOnly={!regler} value={nombres[c.cle]}
              onChange={(e) => setNombres({ ...nombres, [c.cle]: e.target.value })} />
          </div>
        ))}
      </div>
      <ErreursChamps erreur={refus?.erreur ?? null} champs={refus?.champs} />
      {regler && (
        <div className="ag-fin">
          <button type="button" className="ko-btn" disabled={!change} onClick={() => demander(TP.reglageQuestion, TA.enregistrer, () => void enregistrer())}>
            {TA.enregistrer}
          </button>
        </div>
      )}
      {fenetre}
    </section>
  );
}

const suspendreOuRetablir = (produit: Produit, qui: string, suspendu: boolean) =>
  produit === "atelier"
    ? envoyer(`/api/admin/clients/${encodeURIComponent(qui)}/parrainage/code`, "PUT", { suspendu })
    : envoyer("/api/admin/clones/parrainage/code", "POST", { titulaire: qui, suspendu });

/**
 * Le code d'un parrain (carte du panneau) : un client choisi dans notre liste dessinée (entreprises), ou l'identifiant d'un
 * titulaire (clones, celui de la colonne Parrainé par). suspendus : les codes suspendus quand la vue les donne (entreprises) ;
 * alors l'état se lit et seul le geste utile se propose ; sans eux (clones), Suspendre et Rétablir se proposent tous deux.
 */
export function CodeDUnClient({ produit, clients, suspendus }: { produit: Produit; clients?: { id: string; nom: string }[]; suspendus: string[] | null }) {
  const router = useRouter();
  const dire = useNote();
  const { demander, fenetre } = useDemande();
  const [qui, setQui] = useState<string | null>(null);
  const choisi = (qui ?? "").trim();
  const etat = suspendus && choisi ? suspendus.includes(choisi) : null;
  const faire = async (suspendu: boolean) => {
    try {
      await suspendreOuRetablir(produit, choisi, suspendu);
      dire(suspendu ? TP.codeSuspenduFait : TP.codeRetabliFait);
      router.refresh();
    } catch (e) {
      dire(refusDe(e).erreur);
    }
  };
  const geste = (suspendu: boolean) => () =>
    demander(suspendu ? TP.suspendreTitre : TP.retablirTitre, suspendu ? TP.suspendre : TP.retablir, () => void faire(suspendu));
  return (
    <section className="ag-carte" aria-label={TAG.codeDUnClient}>
      <span className="ko-et">{TAG.codeDUnClient}</span>
      {clients ? (
        <Liste<string | null> nom={TP.client} choix={clients.map((c) => ({ valeur: c.id, nom: c.nom }))} valeur={qui} onChoix={setQui}
          placeholder={TP.choisirClient} bouton="ag-choix" />
      ) : (
        <input className="ag-saisie ko-mono" type="text" autoComplete="off" spellCheck={false} aria-label={TP.identifiantTitulaire}
          placeholder={TAG.identifiantDuTitulaire} value={qui ?? ""} onChange={(e) => setQui(e.target.value)} />
      )}
      <div className="ag-fin">
        {etat !== null && <span className="ag-etat"><EtatPlein ton={etat ? "panne" : "bon"}>{etat ? TP.codeSuspendu : TP.codeActif}</EtatPlein></span>}
        {etat !== true && <button type="button" className="ko-btn2" disabled={!choisi} onClick={geste(true)}>{TAG.suspendre}</button>}
        {etat !== false && <button type="button" className="ko-btn2" disabled={!choisi} onClick={geste(false)}>{TAG.retablir}</button>}
      </div>
      {fenetre}
    </section>
  );
}
