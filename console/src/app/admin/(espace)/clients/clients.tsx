"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Confirmation } from "@/components/admin/confirmation";
import { envoyer, refusDe } from "@/components/admin/envoyer";
import { Bandeau, ErreursChamps } from "@/components/admin/erreurs";
import { cadre, champ, etiquette, titreBloc, zoneTexte } from "@/components/admin/formulaire";
import { Pilules } from "@/components/admin/gestes-dossier";
import { Liste } from "@/components/admin/liste";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { estObjet, type ChampErreur } from "@/lib/admin/champs";
import { TA } from "@/lib/admin/textes";
import { TP } from "@/lib/admin/textes-parrainage";
import { LONGUEUR_CODE, normaliserCode, suiteParrainage } from "@/lib/parrainage";

// « Nouveau client » (la liste des clients est dans cadre.tsx) pour qui peut créer : d'après un modèle par métier, ou d'une
// configuration entière (seule offerte si les modèles ou les zones ne se lisent pas) ; derrière une confirmation (l'identifiant
// ne changera plus) ; l'atelier dit ce qui ne va pas, champ par champ.

/** Ce que le formulaire du nouveau client propose : les modèles par métier et les zones ; avertissement : ils ne se lisent pas. */
export type Creation = { gabarits: { id: string; titre: string }[]; zones: string[]; avertissement: string | null };

function Champ({ id, titre, aide, valeur, onChange }: { id: string; titre: string; aide?: string; valeur: string; onChange: (v: string) => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id} className={etiquette}>{titre}</Label>
      <Input id={id} value={valeur} autoComplete="off" onChange={(e) => onChange(e.target.value)} className={champ} />
      {aide && <span className="text-[12.5px] text-faint">{aide}</span>}
    </div>
  );
}

export function NouveauClient({ creation }: { creation: Creation }) {
  const router = useRouter();
  const modeles = creation.gabarits.length > 0 && creation.zones.length > 0;
  const [mode, setMode] = useState<"modele" | "config">(modeles ? "modele" : "config");
  const [gabarit, setGabarit] = useState(creation.gabarits[0]?.id ?? "");
  const [id, setId] = useState("");
  const [entreprise, setEntreprise] = useState("");
  const [zone, setZone] = useState(creation.zones.includes("europe") ? "europe" : (creation.zones[0] ?? ""));
  const [numero, setNumero] = useState("");
  const [prenom, setPrenom] = useState("");
  const [config, setConfig] = useState("");
  const [parrain, setParrain] = useState("");
  const [refus, setRefus] = useState<{ erreur: string; champs: ChampErreur[] } | null>(null);

  /** La configuration collée, si elle forme un objet JSON. */
  function collee(): Record<string, unknown> | null {
    try {
      const c: unknown = JSON.parse(config);
      return estObjet(c) ? c : null;
    } catch {
      return null;
    }
  }

  function corps(): Record<string, unknown> {
    const avecParrain = parrain ? { parrain } : {};
    if (mode === "modele") {
      const client = { id: id.trim(), entreprise: entreprise.trim(), zone, ...(numero.trim() ? { numero_id: numero.trim() } : {}) };
      return { gabarit, client, nom_agent: prenom.trim(), ...avecParrain };
    }
    const c = collee();
    if (!c) throw new Error(TA.configurationIllisible);
    return { config: c, ...avecParrain };
  }

  /**
   * Après confirmation : un refus s'affiche dans la confirmation (qui reste ouverte) et, champ par champ, sous le formulaire.
   * Créé, le client s'ouvre sur ses versions, qui disent ce qu'est devenu le code de parrainage (docs/parrainage.md).
   */
  async function creer() {
    setRefus(null);
    try {
      const r = await envoyer<{ client: string; parrainage?: unknown }>("/api/admin/clients", "POST", corps());
      if (r) router.push(`/admin/clients/${encodeURIComponent(r.client)}/versions${suiteParrainage(r.parrainage)}`);
      router.refresh(); // la liste (clients/layout.tsx) ne se relit pas d'elle-même : le nouveau client y entre
    } catch (e) {
      setRefus(refusDe(e));
      throw e;
    }
  }

  const idVu = mode === "modele" ? id.trim() : String(collee()?.id ?? "");
  return (
    <section className={cadre}>
      <h2 className={titreBloc}>{TA.nouveauClient}</h2>
      {creation.avertissement && <Bandeau etat="warn">{creation.avertissement}</Bandeau>}
      {modeles && (
        <Pilules nom={TA.nouveauClient} valeurs={[{ id: "modele", nom: TA.dApresModele }, { id: "config", nom: TA.configEntiere }]} valeur={mode}
          onChoix={(m) => { setMode(m); setRefus(null); }} />
      )}
      {mode === "modele" ? (
        <div className="grid gap-3.5 min-[761px]:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="nouveau-gabarit" className={etiquette}>{TA.modeleMetier}</Label>
            <Liste id="nouveau-gabarit" bouton={"trait " + champ} valeur={gabarit}
              choix={creation.gabarits.map((g) => ({ valeur: g.id, nom: g.titre }))} onChoix={setGabarit} />
          </div>
          <Champ id="nouveau-id" titre={TA.identifiant} aide={TA.identifiantAide} valeur={id} onChange={setId} />
          <Champ id="nouveau-entreprise" titre={TA.entreprise} valeur={entreprise} onChange={setEntreprise} />
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="nouveau-zone" className={etiquette}>{TA.zone}</Label>
            <Liste id="nouveau-zone" bouton={"trait " + champ} valeur={zone}
              choix={creation.zones.map((z) => ({ valeur: z, nom: TA.zones[z] ?? z }))} onChoix={setZone} />
          </div>
          <Champ id="nouveau-numero" titre={TA.numeroWhatsapp} aide={TA.numeroWhatsappAide} valeur={numero} onChange={setNumero} />
          <Champ id="nouveau-prenom" titre={TA.prenomAgent} valeur={prenom} onChange={setPrenom} />
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="nouveau-config" className={etiquette}>{TA.configurationCollee}</Label>
          <textarea id="nouveau-config" value={config} spellCheck={false} onChange={(e) => setConfig(e.target.value)} className={zoneTexte + " min-h-48"} />
          <span className="text-[12.5px] text-faint">{TA.configurationAide}</span>
        </div>
      )}
      <div className="flex max-w-[360px] flex-col gap-1.5">
        <Label htmlFor="nouveau-parrain" className={etiquette}>{TP.codeParrainage}</Label>
        <Input id="nouveau-parrain" value={parrain} maxLength={LONGUEUR_CODE} autoComplete="off" spellCheck={false}
          onChange={(e) => setParrain(normaliserCode(e.target.value))} className={champ + " tracking-[0.12em]"} />
        <span className="text-[12.5px] text-faint">{TP.codeParrainageAide}</span>
      </div>
      <ErreursChamps erreur={refus?.erreur ?? null} champs={refus?.champs} />
      <div>
        <Confirmation titre={TA.creerClientTitre(idVu)} bouton={TA.creerClient} plein onConfirmer={creer}>
          {TA.creerClient}
        </Confirmation>
      </div>
    </section>
  );
}
