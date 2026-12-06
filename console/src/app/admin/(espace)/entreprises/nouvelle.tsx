"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { envoyer, refusDe } from "@/components/admin/envoyer";
import { Bandeau, ErreursChamps } from "@/components/admin/erreurs";
import { CHAMP, ETIQUETTE, Fenetre, LIEN, PLEIN, RANGEE_BAS } from "@/components/admin/gestes-dossier";
import { Liste } from "@/components/admin/liste";
import { estObjet, type ChampErreur } from "@/lib/admin/champs";
import { TA } from "@/lib/admin/textes";
import { TE } from "@/lib/admin/textes-entreprises";
import { TP } from "@/lib/admin/textes-parrainage";
import { LONGUEUR_CODE, normaliserCode, suiteParrainage } from "@/lib/parrainage";

// « Nouvelle entreprise » (toile, .ken-nv) pour qui peut créer : d'après un modèle par métier, ou d'une configuration entière
// (seule offerte si les modèles ou les zones ne se lisent pas). Les champs sont ceux que l'atelier sait recevoir
// (POST /clients) ; les coordonnées légales et le responsable de la toile n'ont pas encore de place côté atelier. L'atelier dit
// ce qui ne va pas, champ par champ ; créée, l'entreprise s'ouvre sur ses versions.

/** Ce que la fenêtre propose : les modèles par métier et les zones ; avertissement : ils ne se lisent pas. */
export type Creation = { gabarits: { id: string; titre: string }[]; zones: string[]; avertissement: string | null };

function Champ({ id, titre, valeur, onChange, num = false, max }: { id: string; titre: string; valeur: string; onChange: (v: string) => void; num?: boolean; max?: number }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className={ETIQUETTE}>{titre}</label>
      <input id={id} value={valeur} maxLength={max} autoComplete="off" spellCheck={false} onChange={(e) => onChange(e.target.value)} className={CHAMP + (num ? " tabular-nums" : "")} />
    </div>
  );
}

export function NouvelleEntreprise({ creation }: { creation: Creation }) {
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
  const [envoi, setEnvoi] = useState(false);
  const [refus, setRefus] = useState<{ erreur: string; champs: ChampErreur[] } | null>(null);
  const fermer = () => router.push("/admin/entreprises", { scroll: false });

  /** La configuration collée, si elle forme un objet JSON. */
  function collee(): Record<string, unknown> | null {
    try {
      const c: unknown = JSON.parse(config);
      return estObjet(c) ? c : null;
    } catch {
      return null;
    }
  }

  function corps(): Record<string, unknown> | null {
    const avecParrain = parrain ? { parrain } : {};
    if (mode === "modele") {
      const client = { id: id.trim(), entreprise: entreprise.trim(), zone, ...(numero.trim() ? { numero_id: numero.trim() } : {}) };
      return { gabarit, client, nom_agent: prenom.trim(), ...avecParrain };
    }
    const c = collee();
    return c ? { config: c, ...avecParrain } : null;
  }

  /** Créée, l'entreprise s'ouvre sur ses versions, qui disent ce qu'est devenu le code de parrainage (docs/parrainage.md). */
  async function creer(e: React.FormEvent) {
    e.preventDefault();
    const c = corps();
    if (!c) {
      setRefus({ erreur: TA.configurationIllisible, champs: [] });
      return;
    }
    setRefus(null);
    setEnvoi(true);
    try {
      const r = await envoyer<{ client: string; parrainage?: unknown }>("/api/admin/clients", "POST", c);
      if (r) router.push(`/admin/entreprises/${encodeURIComponent(r.client)}/versions${suiteParrainage(r.parrainage)}`, { scroll: false });
      router.refresh(); // la liste (layout.tsx) ne se relit pas d'elle-même : la nouvelle entreprise y entre
    } catch (err) {
      setRefus(refusDe(err));
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <Fenetre ouvert onFermer={fermer} titre={TE.nouvelleEntreprise} large>
      <form onSubmit={(e) => void creer(e)} className="flex flex-col gap-5">
        {creation.avertissement && <Bandeau etat="warn">{creation.avertissement}</Bandeau>}
        {modeles && (
          <div className="ko-pils ken-pils justify-center" role="radiogroup" aria-label={TE.nouvelleEntreprise}>
            {(["modele", "config"] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                className="ko-pil"
                aria-checked={mode === m}
                onClick={() => {
                  setMode(m);
                  setRefus(null);
                }}
              >
                {m === "modele" ? TA.dApresModele : TA.configEntiere}
              </button>
            ))}
          </div>
        )}
        {mode === "modele" ? (
          <div className="grid gap-3.5 min-[561px]:grid-cols-2">
            <Champ id="nv-entreprise" titre={TA.entreprise} valeur={entreprise} onChange={setEntreprise} />
            <Champ id="nv-id" titre={TA.identifiant} valeur={id} onChange={setId} num />
            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor="nv-gabarit" className={ETIQUETTE}>{TA.modeleMetier}</label>
              <Liste id="nv-gabarit" valeur={gabarit} choix={creation.gabarits.map((g) => ({ valeur: g.id, nom: g.titre }))} onChoix={setGabarit} />
            </div>
            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor="nv-zone" className={ETIQUETTE}>{TA.zone}</label>
              <Liste id="nv-zone" valeur={zone} choix={creation.zones.map((z) => ({ valeur: z, nom: TA.zones[z] ?? z }))} onChoix={setZone} />
            </div>
            <Champ id="nv-prenom" titre={TA.prenomAgent} valeur={prenom} onChange={setPrenom} />
            <Champ id="nv-numero" titre={TA.numeroWhatsapp} valeur={numero} onChange={setNumero} num />
            <Champ id="nv-parrain" titre={TP.codeParrainage} valeur={parrain} max={LONGUEUR_CODE} onChange={(v) => setParrain(normaliserCode(v))} num />
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="nv-config" className={ETIQUETTE}>{TA.configurationCollee}</label>
              <textarea id="nv-config" value={config} spellCheck={false} onChange={(e) => setConfig(e.target.value)} className={CHAMP + " h-48 resize-none py-2.5 font-mono text-[13px]"} />
            </div>
            <Champ id="nv-parrain" titre={TP.codeParrainage} valeur={parrain} max={LONGUEUR_CODE} onChange={(v) => setParrain(normaliserCode(v))} num />
          </>
        )}
        <ErreursChamps erreur={refus?.erreur ?? null} champs={refus?.champs} fenetre />
        <div className={RANGEE_BAS}>
          <button type="button" onClick={fermer} className={LIEN}>{TA.annuler}</button>
          <button type="submit" disabled={envoi} className={PLEIN}>{TA.creer}</button>
        </div>
      </form>
    </Fenetre>
  );
}
