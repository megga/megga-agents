"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { envoyer, refusDe } from "@/components/admin/envoyer";
import { ErreursChamps } from "@/components/admin/erreurs";
import { LIEN, PLEIN } from "@/components/admin/gestes-dossier";
import { useNote } from "@/components/admin/note";
import type { ChampErreur } from "@/lib/admin/champs";
import {
  avecPays,
  changementsAgent,
  chiffres,
  corpsFiche,
  estValide,
  modifies,
  type CleIdentite,
  type ValeursIdentite,
} from "@/lib/admin/identite";
import { TA } from "@/lib/admin/textes";
import { TE } from "@/lib/admin/textes-entreprises";
import { normaliserCode } from "@/lib/parrainage";
import type { PaysVu } from "../../choix-pays";
import { PanneauLogo } from "./logo";
import { GrilleIdentite } from "../../grille-identite";

const CHAMPS_AGENT: readonly CleIdentite[] = ["entreprise", "prenom", "zone", "langue", "fuseau", "numero"];

/**
 * Ce que Nouvelle entreprise a demandé, modifiable (toile, .kid-form). Rien ne part avant « Enregistrer », dans la barre qui
 * monte dès qu'un champ change : la fiche (PATCH), le pays (PUT), le parrain (PUT), puis, si un champ de l'agent a changé, une
 * nouvelle version d'après la dernière (POST, à mettre en service dans Versions). Le premier refus arrête la suite et se dit.
 */
export function FormulaireIdentite({ id, valeurs, deviseReglee, logo, base, pays, zones, droits }: {
  id: string;
  valeurs: ValeursIdentite;
  /** La fiche a sa devise ; sinon elle la reçoit au premier enregistrement. */
  deviseReglee: boolean;
  logo: { version: string } | null;
  base: number | null;
  pays: readonly PaysVu[];
  zones: readonly string[];
  droits: { fiche: boolean; agent: boolean; parrain: boolean; devise: boolean };
}) {
  const router = useRouter();
  const dire = useNote();
  const [v, setV] = useState(valeurs);
  const [v0, setV0] = useState(valeurs);
  const [touches, setTouches] = useState<ReadonlySet<CleIdentite>>(new Set());
  const [envoi, setEnvoi] = useState(false);
  const [refus, setRefus] = useState<{ erreur: string; champs: ChampErreur[] } | null>(null);
  // Les valeurs relues après un enregistrement deviennent la référence (les props changent avec router.refresh).
  const [recues, setRecues] = useState(valeurs);
  if (recues !== valeurs) {
    setRecues(valeurs);
    setV0(valeurs);
    setV(valeurs);
    setTouches(new Set());
  }

  const fige = (k: CleIdentite) =>
    k === "id" || (CHAMPS_AGENT.includes(k) ? !droits.agent : k === "parrain" ? !droits.parrain : k === "devise" ? !(droits.fiche && droits.devise) : !droits.fiche);
  const maj = (k: CleIdentite, x: string) => {
    if (fige(k)) return;
    setTouches((t) => new Set(t).add(k));
    setV((o) => ({ ...o, [k]: k === "numero" ? chiffres(x) : k === "parrain" ? normaliserCode(x) : x }));
  };
  const changes = modifies(v, v0);
  const pret = changes.length > 0 && estValide(v) && !envoi;
  const cle = encodeURIComponent(id);

  async function enregistrer() {
    if (!pret) return;
    setEnvoi(true);
    setRefus(null);
    try {
      const fiche = corpsFiche(v, v0, deviseReglee || !droits.fiche);
      if (fiche) await envoyer(`/api/admin/clients/${cle}/fiche`, "PATCH", fiche);
      if (v.pays !== v0.pays) await envoyer(`/api/admin/clients/${cle}/pays`, "PUT", { pays: v.pays || null });
      if (v.parrain.trim() && v.parrain !== v0.parrain) await envoyer(`/api/admin/clients/${cle}/parrain`, "PUT", { code: v.parrain.trim() });
      const agent = changementsAgent(v, v0);
      if (agent) await envoyer(`/api/admin/clients/${cle}/versions`, "POST", { ...(base != null ? { base } : {}), changements: agent });
      dire(TE.enregistre);
      setV0({ ...v, parrain: "" });
      setV((o) => ({ ...o, parrain: "" }));
      router.refresh();
    } catch (e) {
      setRefus(refusDe(e));
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <div className="ken-gr kid">
      <PanneauLogo id={id} logo={logo} peut={droits.fiche} />
      <div className="ken-panneau ken-large kid-form">
        <GrilleIdentite
          v={v}
          maj={maj}
          changerPays={(c) => {
            if (fige("pays")) return;
            // La devise d'une entreprise qui existe ne suit jamais le pays (identite.ts, avecPays).
            setV((o) => avecPays(o, c, touches, false));
          }}
          pays={pays}
          zones={zones}
          prefixe="kid"
          fige={fige}
        />
      </div>
      {changes.length > 0 && (
        <div className="kid-barre">
          <div className="kid-fin">
            {refus && (
              <div className="kid-refus">
                <ErreursChamps erreur={refus.erreur} champs={refus.champs} />
              </div>
            )}
            <button
              type="button"
              className={LIEN}
              onClick={() => {
                setV(v0);
                setTouches(new Set());
                setRefus(null);
              }}
            >
              {TA.annuler}
            </button>
            <button type="button" className={PLEIN} disabled={!pret} onClick={() => void enregistrer()}>
              {TE.enregistrer}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
