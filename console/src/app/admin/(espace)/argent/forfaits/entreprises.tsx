"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useDemande } from "@/components/admin/demande";
import { envoyer, refusDe } from "@/components/admin/envoyer";
import { ErreursChamps } from "@/components/admin/erreurs";
import { useNote } from "@/components/admin/note";
import { DEVISES, ecrire, prixDe, type Devise } from "@/lib/admin/argent-devises";
import type { CatalogueForfaits, Forfait, PrixDevises } from "@/lib/admin/atelier";
import type { ChampErreur } from "@/lib/admin/champs";
import { TA } from "@/lib/admin/textes";
import { TAG } from "@/lib/admin/textes-argent";

// Les forfaits des entreprises (toile Console MEGGA, Argent.dc.html, état Forfaits) : la carte de tête (« Multiple visé ×5,
// remise à l'année 15 % », la recharge et quand elle est proposée) et le tableau des forfaits. « Ajouter un forfait »
// (tarifs.regler sur un périmètre complet) passe le tableau en modification, comme Tarifs : chaque forfait se change, un
// forfait vide s'ajoute, Annuler à gauche, Enregistrer à droite, derrière une confirmation (PUT /api/admin/forfaits, qui
// remplace le catalogue entier ; l'atelier le valide champ par champ et refuse de retirer un forfait pris).
//
// Plusieurs devises (toile, « Forfaits, prix par devise », 07.12.2026) : chaque forfait et sa recharge ont un prix saisi
// pour chaque devise (CHF, EUR, USD), jamais converti ; une devise laissée vide n'a pas de prix. Le champ « Devise » du
// catalogue n'est plus montré : un catalogue d'avant garde la sienne, son seul prix y reste jusqu'à ce que d'autres soient saisis.

type Ligne = {
  id: string; nom: string; conversations: string; remise_annuelle: string; recharge_conversations: string;
  prix: Record<Devise, string>; recharge: Record<Devise, string>;
  /** Montré dans l'espace des entreprises ; décoché par défaut. */
  propose: boolean;
};
type Cle = "id" | "nom" | "conversations" | "remise_annuelle" | "recharge_conversations" | `prix_${Devise}` | `recharge_${Devise}`;

const texte = (n: number | null | undefined) => (n == null ? "" : String(n));
const nombre = (s: string) => (s.trim() === "" ? undefined : Number(s));
const parDevise = (f: (d: Devise) => string) => Object.fromEntries(DEVISES.map((d) => [d, f(d)])) as Record<Devise, string>;
const VIDE: Ligne = { id: "", nom: "", conversations: "", remise_annuelle: "", recharge_conversations: "", prix: parDevise(() => ""), recharge: parDevise(() => ""), propose: false };

const lire = (l: Ligne, c: Cle): string => {
  if (c.startsWith("prix_")) return l.prix[c.slice(5) as Devise];
  if (c.startsWith("recharge_") && c !== "recharge_conversations") return l.recharge[c.slice(9) as Devise];
  return l[c as "id"];
};
const poser = (l: Ligne, c: Cle, v: string): Ligne => {
  if (c.startsWith("prix_")) return { ...l, prix: { ...l.prix, [c.slice(5)]: v } };
  if (c.startsWith("recharge_") && c !== "recharge_conversations") return { ...l, recharge: { ...l.recharge, [c.slice(9)]: v } };
  return { ...l, [c]: v };
};

const ligneDe = (f: Forfait, devise: string, propose: boolean): Ligne => {
  const prix = prixDe(f, f.prix_mensuel, devise);
  const recharge = prixDe(f.recharge, f.recharge?.prix, devise);
  return {
    id: f.id, nom: f.nom, conversations: texte(f.conversations), remise_annuelle: texte(f.remise_annuelle),
    recharge_conversations: texte(f.recharge?.conversations), prix: parDevise((d) => texte(prix[d])), recharge: parDevise((d) => texte(recharge[d])), propose,
  };
};

const COLONNES: { cle: Cle; titre: string; nombre: boolean }[] = [
  { cle: "id", titre: TA.identifiant, nombre: false },
  { cle: "nom", titre: TA.nomForfait, nombre: false },
  ...DEVISES.map((d) => ({ cle: `prix_${d}` as Cle, titre: TAG.parMois(d), nombre: true })),
  { cle: "conversations", titre: TA.conversations, nombre: true },
  { cle: "remise_annuelle", titre: TA.remiseAnnuelle, nombre: true },
  { cle: "recharge_conversations", titre: TA.rechargeConversations, nombre: true },
  ...DEVISES.map((d) => ({ cle: `recharge_${d}` as Cle, titre: TAG.rechargeEn(d), nombre: true })),
];

/** Les prix saisis : une devise vide n'en a pas. */
const prixSaisis = (p: Record<Devise, string>): PrixDevises =>
  Object.fromEntries(DEVISES.flatMap((d) => (p[d].trim() === "" ? [] : [[d, Number(p[d])]])));

export type ResumeForfaits = {
  /** « Multiple visé ×5, remise à l'année 15 % », ou le multiple seul si les remises diffèrent. */
  lib: string;
  /** La recharge commune à tous les forfaits, son prix écrit dans chaque devise, et quand elle est proposée ; null si elle diffère ou manque. */
  recharge: { conversations: string; prix: Partial<Record<Devise, string>>; sous: string } | null;
};

export function ForfaitsEntreprises({ catalogue, abonnes, resume, regler }: {
  catalogue: CatalogueForfaits;
  /** Les abonnés de chaque forfait (hors partis), au périmètre du membre. */
  abonnes: Record<string, number>;
  resume: ResumeForfaits;
  /** tarifs.regler sur un périmètre complet. */
  regler: boolean;
}) {
  const router = useRouter();
  const dire = useNote();
  const { demander, fenetre } = useDemande();
  const [edition, setEdition] = useState(false);
  const [multiplicateur, setMultiplicateur] = useState(texte(catalogue.multiplicateur));
  const [retour, setRetour] = useState(catalogue.retour_paiement ?? "");
  const [lignes, setLignes] = useState<Ligne[]>([]);
  const [refus, setRefus] = useState<{ erreur: string; champs: ChampErreur[] } | null>(null);
  const [envoi, setEnvoi] = useState(false);

  const ouvrir = () => {
    setMultiplicateur(texte(catalogue.multiplicateur));
    setRetour(catalogue.retour_paiement ?? "");
    setLignes([...catalogue.forfaits.map((f) => ligneDe(f, catalogue.devise, !!catalogue.proposes?.includes(f.id))), { ...VIDE }]);
    setRefus(null);
    setEdition(true);
  };
  const changer = (i: number, cle: Cle, v: string) => setLignes((l) => l.map((x, j) => (j === i ? poser(x, cle, v) : x)));

  async function enregistrer() {
    setEnvoi(true);
    setRefus(null);
    // Une ligne laissée vide (le forfait ajouté sans rien) ne part pas.
    const pleines = lignes.filter((l) => COLONNES.some((c) => lire(l, c.cle).trim() !== ""));
    // L'ancien prix suit celui de la devise du catalogue (les lecteurs d'avant) : l'atelier l'y reporte aussi.
    const ancien = (p: PrixDevises) => p[catalogue.devise as Devise] ?? 0;
    try {
      await envoyer<CatalogueForfaits>("/api/admin/forfaits", "PUT", {
        devise: catalogue.devise,
        multiplicateur: nombre(multiplicateur),
        // Un atelier d'avant refuserait ce champ.
        ...(catalogue.proposes ? { proposes: pleines.filter((l) => l.propose).map((l) => l.id.trim()) } : {}),
        ...(retour.trim() ? { retour_paiement: retour.trim() } : {}),
        forfaits: pleines.map((l) => {
          const prix = prixSaisis(l.prix);
          const recharge = prixSaisis(l.recharge);
          return {
            id: l.id.trim(), nom: l.nom.trim(), prix_mensuel: ancien(prix), prix_devises: prix, conversations: nombre(l.conversations),
            remise_annuelle: nombre(l.remise_annuelle) ?? 0,
            recharge: l.recharge_conversations.trim() || Object.keys(recharge).length
              ? { conversations: nombre(l.recharge_conversations), prix: ancien(recharge), prix_devises: recharge } : null,
          };
        }),
      });
      setEdition(false);
      dire(TA.forfaitsEnregistres);
      router.refresh();
    } catch (e) {
      setRefus(refusDe(e));
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <>
      <section className="ag-hero" aria-label={TA.forfaits}>
        <div className="ag-ht">
          <h2>{TA.forfaits}</h2>
          {regler && (edition ? (
            <div className="ag-act">
              <button type="button" className="ko-lien" onClick={() => setEdition(false)}>{TA.annuler}</button>
              <button type="button" className="ko-btn" disabled={envoi} onClick={() => demander(TA.forfaitsQuestion, TA.enregistrer, () => void enregistrer())}>
                {TA.enregistrer}
              </button>
            </div>
          ) : (
            <button type="button" className="ko-btn" onClick={ouvrir}>{TA.ajouterForfait}</button>
          ))}
        </div>
        {edition ? (
          <div className="ag-kp">
            <label className="ag-k"><span className="lib">{TA.multiplicateur}</span>
              <input className="ag-saisie-note" inputMode="decimal" value={multiplicateur} onChange={(e) => setMultiplicateur(e.target.value)} />
            </label>
            <label className="ag-k"><span className="lib">{TA.retourPaiement}</span>
              <input className="ag-saisie-note" type="url" inputMode="url" placeholder="https://megga.ai" value={retour} onChange={(e) => setRetour(e.target.value)} />
            </label>
          </div>
        ) : (
          <>
            <span className="ag-lib">{resume.lib}</span>
            {resume.recharge && (
              <div className="ag-kp ag-kp5">
                <div className="ag-k"><span className="lib">{TAG.rechargeEnConversations}</span><b>{resume.recharge.conversations}</b></div>
                {DEVISES.map((d) => (
                  <div key={d} className="ag-k"><span className="lib">{d}</span><b>{resume.recharge!.prix[d] ?? TA.inconnu}</b></div>
                ))}
                <div className="ag-k"><span className="lib">{TAG.proposee}</span><b>{resume.recharge.sous}</b></div>
              </div>
            )}
          </>
        )}
      </section>
      <section className="ag-carte ag-remplit" style={edition ? { minHeight: 340 } : undefined} aria-label={TA.forfaits}>
        {edition ? (
          <>
            <div className="ag-defile">
              <div className="ag-tab2 ag-fe">
                {COLONNES.map((c) => <span key={c.cle} className={"t" + (c.nombre ? " d" : "")}>{c.titre}</span>)}
                <span className="t" />
                {lignes.map((l, i) => (
                  <div key={i} className="contents">
                    {COLONNES.map((c) => (
                      <span key={c.cle} className={c.nombre ? "d" : c.cle === "nom" && catalogue.proposes ? "ag-nom" : undefined}>
                        <input aria-label={c.titre} inputMode={c.nombre ? "decimal" : undefined} autoComplete="off" value={lire(l, c.cle)}
                          className={c.nombre ? undefined : "gauche"} onChange={(e) => changer(i, c.cle, e.target.value)} />
                        {c.cle === "nom" && catalogue.proposes && (
                          <label className="flex cursor-pointer items-center gap-2 text-[12px] leading-4">
                            <input type="checkbox" checked={l.propose} onChange={(e) => setLignes((x) => x.map((y, j) => (j === i ? { ...y, propose: e.target.checked } : y)))} />
                            {TA.forfaitPropose}
                          </label>
                        )}
                      </span>
                    ))}
                    <span className="d">
                      <button type="button" className="ko-lien" onClick={() => setLignes((x) => x.filter((_, j) => j !== i))}>{TA.supprimer}</button>
                    </span>
                  </div>
                ))}
              </div>
            </div>
            <ErreursChamps erreur={refus?.erreur ?? null} champs={refus?.champs} />
          </>
        ) : (
          <div className="ag-defile">
            <div className="ag-tab2 ag-e6">
              <span className="t">{TA.entreprises}</span>
              {DEVISES.map((d) => <span key={d} className="t d">{TAG.parMois(d)}</span>)}
              <span className="t d">{TA.conversations}</span>
              <span className="t d">{TA.clients}</span>
              {catalogue.forfaits.map((f) => (
                <div key={f.id} className="contents">
                  <b>{f.nom}{catalogue.proposes?.includes(f.id) && <small className="block text-[12px] font-normal opacity-70">{TA.forfaitPropose}</small>}</b>
                  {DEVISES.map((d) => {
                    const p = prixDe(f, f.prix_mensuel, catalogue.devise)[d];
                    return <span key={d} className="d">{p === undefined ? TA.inconnu : ecrire(p, Number.isInteger(p) ? 0 : 2)}</span>;
                  })}
                  <span className="d">{TA.nombre(f.conversations)}</span>
                  <span className="d">{TA.nombre(abonnes[f.id] ?? 0)}</span>
                </div>
              ))}
            </div>
            {!catalogue.forfaits.length && <p className="ag-vide">{TA.aucunForfait}</p>}
          </div>
        )}
      </section>
      {fenetre}
    </>
  );
}
