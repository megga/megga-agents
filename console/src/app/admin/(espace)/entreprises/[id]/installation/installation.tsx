"use client";

import { useState } from "react";
import { useDemande } from "@/components/admin/demande";
import { envoyer, refusDe } from "@/components/admin/envoyer";
import { ErreursChamps } from "@/components/admin/erreurs";
import { Bas, CHAMP, Fenetre, MenuPlus, PETIT, PETIT_PLEIN, useGeste } from "@/components/admin/gestes-dossier";
import { TA } from "@/lib/admin/textes";

// Les gestes d'une installation hors Cloudflare (installations.gerer ; toile Console MEGGA, C-Clients, lot D5) : enregistrer la
// clé publique qu'elle a remise, la révoquer, proposer une image. Chacun se confirme ; un refus (la phrase de l'atelier) se dit
// dans sa fenêtre ou sous sa ligne, et l'onglet se relit après chaque geste.

const adresse = (id: string) => `/api/admin/clients/${encodeURIComponent(id)}/installation`;

/** Un refus sous la ligne d'un geste. */
function Refus({ texte }: { texte: string | null }) {
  return texte ? <p role="alert" className="m-0 text-[13px] font-[500] text-rouge">{texte}</p> : null;
}

/**
 * La clé de l'installation (revocable : enregistrée et pas encore révoquée) : « Révoquer » sur la ligne, et en enregistrer une
 * autre dans le « … » ; sans clé valable, « Enregistrer ».
 */
export function GesteCle({ id, revocable }: { id: string; revocable: boolean }) {
  const { erreur, setErreur, faire, router } = useGeste();
  const { avant, demander, fenetre } = useDemande();
  const [ouvert, setOuvert] = useState(false);
  const [cle, setCle] = useState("");
  const [refusFenetre, setRefusFenetre] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const ouvrir = () => {
    setCle("");
    setRefusFenetre(null);
    setErreur(null);
    setOuvert(true);
  };

  async function enregistrer() {
    setRefusFenetre(null);
    setEnvoi(true);
    try {
      await envoyer(adresse(id), "PUT", { cle_publique: cle.trim() });
      setOuvert(false);
      router.refresh();
    } catch (e) {
      setRefusFenetre(refusDe(e).erreur);
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex items-center gap-2">
        {revocable ? (
          <>
            <button type="button" onClick={() => demander(TA.revoquerCleTitre, TA.revoquerCle, () => void faire(adresse(id), "DELETE"))} className={PETIT + " text-rouge"}>
              {TA.revoquer}
            </button>
            <MenuPlus nom={TA.plusDeGestes} elements={[{ texte: TA.enregistrerCle, faire: ouvrir }]} />
          </>
        ) : (
          <button type="button" onClick={ouvrir} className={PETIT}>{TA.enregistrer}</button>
        )}
      </div>
      <Refus texte={erreur} />
      <Fenetre ouvert={ouvert} onFermer={() => setOuvert(false)} titre={TA.clePublique}>
        <form onSubmit={avant(TA.enregistrerCleTitre, TA.enregistrerCle, () => void enregistrer())} className="flex flex-col gap-[22px]">
          <textarea aria-label={TA.clePublique} value={cle} spellCheck={false} onChange={(e) => setCle(e.target.value)} className="min-h-28 w-full rounded-2xl bg-champ-5 px-[18px] py-3 font-mono text-[13px] text-ink outline-none" />
          <ErreursChamps erreur={refusFenetre} />
          <Bas onAnnuler={() => setOuvert(false)} bouton={TA.enregistrer} pret={!!cle.trim()} envoi={envoi} />
        </form>
      </Fenetre>
      {fenetre}
    </div>
  );
}

/** Proposer une image à l'installation : sa version et sa référence signée par MEGGA ; l'ordre part à son prochain relevé. */
export function ProposerImage({ id }: { id: string }) {
  const { router } = useGeste();
  const { avant, fenetre } = useDemande();
  const [ouvert, setOuvert] = useState(false);
  const [version, setVersion] = useState("");
  const [image, setImage] = useState("");
  const [refus, setRefus] = useState<string | null>(null);
  const [fait, setFait] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);

  async function proposer() {
    setRefus(null);
    setEnvoi(true);
    try {
      const r = await envoyer<{ ordre?: number }>(`${adresse(id)}/image`, "POST", { version: version.trim(), image: image.trim() });
      setOuvert(false);
      setFait(typeof r?.ordre === "number" ? TA.ordreParti(r.ordre) : TA.ordrePartiSansNumero);
      router.refresh();
    } catch (e) {
      setRefus(refusDe(e).erreur);
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={() => {
          setVersion("");
          setImage("");
          setRefus(null);
          setFait(null);
          setOuvert(true);
        }}
        className={PETIT_PLEIN}
      >
        {TA.proposerImage}
      </button>
      {fait && <p role="status" className="m-0 max-w-[320px] text-right text-[13px] font-[500] text-ok">{fait}</p>}
      <Fenetre ouvert={ouvert} onFermer={() => setOuvert(false)} titre={TA.proposerImage}>
        <form onSubmit={avant(TA.proposerImageTitre(version.trim()), TA.proposerImage, () => void proposer())} className="flex flex-col gap-[22px]">
          <label className="flex flex-col gap-1.5">
            <span className="text-[13px] font-[500] text-muted-ink">{TA.versionImage}</span>
            <input value={version} autoComplete="off" onChange={(e) => setVersion(e.target.value)} className={CHAMP} />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-[13px] font-[500] text-muted-ink">{TA.imageSignee}</span>
            <input value={image} autoComplete="off" spellCheck={false} onChange={(e) => setImage(e.target.value)} className={CHAMP} />
          </label>
          <ErreursChamps erreur={refus} />
          <Bas onAnnuler={() => setOuvert(false)} bouton={TA.proposerImage} pret={!!version.trim() && !!image.trim()} envoi={envoi} />
        </form>
        {fenetre}
      </Fenetre>
    </div>
  );
}
