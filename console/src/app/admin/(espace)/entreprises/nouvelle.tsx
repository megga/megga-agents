"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { envoyer, refusDe } from "@/components/admin/envoyer";
import { Bandeau, ErreursChamps } from "@/components/admin/erreurs";
import { CHAMP, ETIQUETTE, FENETRE, LIEN, PLEIN, RANGEE_BAS } from "@/components/admin/gestes-dossier";
import { Icone } from "@/components/admin/icones";
import { useNote } from "@/components/admin/note";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { estObjet, type ChampErreur } from "@/lib/admin/champs";
import { avecPays, chiffres, corpsCreation, valeursNouvelles, type CleIdentite, type ValeursIdentite } from "@/lib/admin/identite";
import { TA } from "@/lib/admin/textes";
import { TE } from "@/lib/admin/textes-entreprises";
import { normaliserCode, suiteParrainage } from "@/lib/parrainage";
import type { PaysVu } from "./choix-pays";
import { GrilleIdentite } from "./grille-identite";

// « Nouvelle entreprise » (toile, .ken-nv) pour qui peut créer : d'après un modèle par métier, ou d'une configuration entière
// (seule offerte si les modèles ou les zones ne se lisent pas). Les quatre sections de l'onglet Identité : l'entreprise, son
// responsable, sa localisation, son agent. Tout part en une fois (POST /clients) : le client, son pays, sa fiche, son parrain ;
// l'atelier vérifie la fiche et le pays avant de rien créer, et dit ce qui ne va pas, champ par champ. Créée, l'entreprise
// s'ouvre sur ses versions. Le logo se pose ensuite, dans son onglet Identité.

/** Ce que la fenêtre propose : les modèles par métier, les zones, les pays ; avertissement : modèles ou zones illisibles. */
export type Creation = { gabarits: { id: string; titre: string }[]; zones: string[]; pays: PaysVu[]; avertissement: string | null };

export function NouvelleEntreprise({ creation }: { creation: Creation }) {
  const router = useRouter();
  const dire = useNote();
  const modeles = creation.gabarits.length > 0 && creation.zones.length > 0;
  const [mode, setMode] = useState<"modele" | "config">(modeles ? "modele" : "config");
  const [gabarit, setGabarit] = useState(creation.gabarits[0]?.id ?? "");
  const [v, setV] = useState<ValeursIdentite>(() => valeursNouvelles(creation.zones));
  const [touches, setTouches] = useState<ReadonlySet<CleIdentite>>(new Set());
  const [config, setConfig] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const [refus, setRefus] = useState<{ erreur: string; champs: ChampErreur[] } | null>(null);
  const fermer = () => router.push("/admin/entreprises", { scroll: false });
  const pret = mode === "modele" ? v.id.trim() !== "" && v.entreprise.trim() !== "" : config.trim() !== "";

  const maj = (k: CleIdentite, x: string) => {
    setTouches((t) => new Set(t).add(k));
    setV((o) => ({ ...o, [k]: k === "numero" ? chiffres(x) : k === "parrain" ? normaliserCode(x) : x }));
  };

  /** La configuration collée, si elle forme un objet JSON. */
  function collee(): Record<string, unknown> | null {
    try {
      const c: unknown = JSON.parse(config);
      return estObjet(c) ? c : null;
    } catch {
      return null;
    }
  }

  /** Créée, l'entreprise s'ouvre sur ses versions, qui disent ce qu'est devenu le code de parrainage (docs/parrainage.md). */
  async function creer(e: React.FormEvent) {
    e.preventDefault();
    if (!pret || envoi) return;
    const corps = corpsCreation(v, mode, gabarit, mode === "config" ? collee() : null);
    if (!corps) {
      setRefus({ erreur: TA.configurationIllisible, champs: [] });
      return;
    }
    setRefus(null);
    setEnvoi(true);
    try {
      const r = await envoyer<{ client: string; parrainage?: unknown }>("/api/admin/clients", "POST", corps);
      if (r) {
        dire(v.entreprise.trim() ? TE.estCree(v.entreprise.trim()) : TE.entrepriseCreee);
        router.push(`/admin/entreprises/${encodeURIComponent(r.client)}/versions${suiteParrainage(r.parrainage)}`, { scroll: false });
      }
      router.refresh(); // la liste (layout.tsx) ne se relit pas d'elle-même : la nouvelle entreprise y entre
    } catch (err) {
      setRefus(refusDe(err));
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && fermer()}>
      <DialogContent
        showCloseButton={false}
        // À l'ouverture, la main va au nom de l'entreprise, jamais à la pilule choisie (qui garderait son anneau).
        initialFocus={() => document.getElementById("ke-nv-entreprise")}
        className={FENETRE + " ken-nv sm:max-w-[min(1200px,calc(100%-32px))]"}
      >
        <form onSubmit={(e) => void creer(e)} className="flex min-h-0 flex-col gap-5">
          <div className="ken-nv-haut">
            <DialogTitle className="text-[20px] leading-7 font-[600] tracking-[-0.3px]">{TE.nouvelleEntreprise}</DialogTitle>
            {modeles && (
              <div className="ko-pils ken-pils" role="radiogroup" aria-label={TE.nouvelleEntreprise}>
                {(["modele", "config"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    className="ko-pil ken-nv-pil"
                    aria-checked={mode === m}
                    onClick={() => {
                      setMode(m);
                      setRefus(null);
                    }}
                  >
                    <Icone nom={m === "modele" ? "travail" : "document"} className="size-4" />
                    {m === "modele" ? TE.unModeleParMetier : TE.uneConfigurationEntiere}
                  </button>
                ))}
              </div>
            )}
          </div>
          {creation.avertissement && <Bandeau etat="warn">{creation.avertissement}</Bandeau>}
          <div className="ken-nv-corps">
            <GrilleIdentite
              v={v}
              maj={maj}
              changerPays={(c) => setV((o) => avecPays(o, c, touches))}
              pays={creation.pays}
              zones={creation.zones}
              prefixe="ke-nv"
              fige={() => false}
              gabarit={
                mode === "modele"
                  ? { valeur: gabarit, choix: creation.gabarits.map((g) => ({ valeur: g.id, nom: g.titre })), onChoix: setGabarit }
                  : null
              }
            />
            {mode === "config" && (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="ke-nv-config" className={ETIQUETTE}>
                  {TE.laConfiguration}
                </label>
                <textarea
                  id="ke-nv-config"
                  value={config}
                  spellCheck={false}
                  onChange={(e) => setConfig(e.target.value)}
                  className={CHAMP + " h-48 flex-none resize-none py-2.5 font-mono text-[13px]"}
                />
              </div>
            )}
          </div>
          <ErreursChamps erreur={refus?.erreur ?? null} champs={refus?.champs} fenetre />
          <div className={RANGEE_BAS}>
            <button type="button" onClick={fermer} className={LIEN}>
              {TA.annuler}
            </button>
            <button type="submit" disabled={!pret || envoi} className={PLEIN}>
              {TE.creer}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
