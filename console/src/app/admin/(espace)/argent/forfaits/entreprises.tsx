"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useDemande } from "@/components/admin/demande";
import { envoyer, refusDe } from "@/components/admin/envoyer";
import { ErreursChamps } from "@/components/admin/erreurs";
import { useNote } from "@/components/admin/note";
import type { CatalogueForfaits, Forfait } from "@/lib/admin/atelier";
import type { ChampErreur } from "@/lib/admin/champs";
import { TA } from "@/lib/admin/textes";
import { TAG } from "@/lib/admin/textes-argent";

// Les forfaits des entreprises (toile Console MEGGA, Argent.dc.html, état Forfaits) : la carte de tête (« Multiple visé ×5,
// remise à l'année 15 % », la recharge et quand elle est proposée) et le tableau des forfaits. « Ajouter un forfait »
// (tarifs.regler sur un périmètre complet) passe le tableau en modification, comme Tarifs : chaque forfait se change, un
// forfait vide s'ajoute, Annuler à gauche, Enregistrer à droite, derrière une confirmation (PUT /api/admin/forfaits, qui
// remplace le catalogue entier ; l'atelier le valide champ par champ et refuse de retirer un forfait pris).

type Ligne = { id: string; nom: string; prix_mensuel: string; conversations: string; remise_annuelle: string; recharge_conversations: string; recharge_prix: string };
type Cle = keyof Ligne;

const texte = (n: number | null | undefined) => (n == null ? "" : String(n));
const nombre = (s: string) => (s.trim() === "" ? undefined : Number(s));
const VIDE: Ligne = { id: "", nom: "", prix_mensuel: "", conversations: "", remise_annuelle: "", recharge_conversations: "", recharge_prix: "" };

const ligneDe = (f: Forfait): Ligne => ({
  id: f.id, nom: f.nom, prix_mensuel: texte(f.prix_mensuel), conversations: texte(f.conversations), remise_annuelle: texte(f.remise_annuelle),
  recharge_conversations: texte(f.recharge?.conversations), recharge_prix: texte(f.recharge?.prix),
});

const COLONNES: { cle: Cle; titre: string; nombre: boolean }[] = [
  { cle: "id", titre: TA.identifiant, nombre: false },
  { cle: "nom", titre: TA.nomForfait, nombre: false },
  { cle: "prix_mensuel", titre: TA.prixMensuel, nombre: true },
  { cle: "conversations", titre: TA.conversations, nombre: true },
  { cle: "remise_annuelle", titre: TA.remiseAnnuelle, nombre: true },
  { cle: "recharge_conversations", titre: TA.rechargeConversations, nombre: true },
  { cle: "recharge_prix", titre: TA.rechargePrix, nombre: true },
];

export type ResumeForfaits = {
  /** « Multiple visé ×5, remise à l'année 15 % », ou le multiple seul si les remises diffèrent. */
  lib: string;
  /** La recharge commune à tous les forfaits, et quand elle est proposée ; null si elle diffère ou manque. */
  recharge: { conversations: string; prix: string; sous: string } | null;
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
  const [devise, setDevise] = useState(catalogue.devise);
  const [multiplicateur, setMultiplicateur] = useState(texte(catalogue.multiplicateur));
  const [retour, setRetour] = useState(catalogue.retour_paiement ?? "");
  const [lignes, setLignes] = useState<Ligne[]>([]);
  const [refus, setRefus] = useState<{ erreur: string; champs: ChampErreur[] } | null>(null);
  const [envoi, setEnvoi] = useState(false);

  const ouvrir = () => {
    setDevise(catalogue.devise);
    setMultiplicateur(texte(catalogue.multiplicateur));
    setRetour(catalogue.retour_paiement ?? "");
    setLignes([...catalogue.forfaits.map(ligneDe), { ...VIDE }]);
    setRefus(null);
    setEdition(true);
  };
  const changer = (i: number, cle: Cle, v: string) => setLignes((l) => l.map((x, j) => (j === i ? { ...x, [cle]: v } : x)));

  async function enregistrer() {
    setEnvoi(true);
    setRefus(null);
    // Une ligne laissée vide (le forfait ajouté sans rien) ne part pas.
    const pleines = lignes.filter((l) => Object.values(l).some((v) => v.trim() !== ""));
    try {
      await envoyer<CatalogueForfaits>("/api/admin/forfaits", "PUT", {
        devise: devise.trim(),
        multiplicateur: nombre(multiplicateur),
        ...(retour.trim() ? { retour_paiement: retour.trim() } : {}),
        forfaits: pleines.map((l) => ({
          id: l.id.trim(), nom: l.nom.trim(), prix_mensuel: nombre(l.prix_mensuel), conversations: nombre(l.conversations),
          remise_annuelle: nombre(l.remise_annuelle) ?? 0,
          recharge: l.recharge_conversations.trim() || l.recharge_prix.trim()
            ? { conversations: nombre(l.recharge_conversations), prix: nombre(l.recharge_prix) } : null,
        })),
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
            <label className="ag-k"><span className="lib">{TA.devise}</span>
              <input className="ag-saisie-note" value={devise} maxLength={3} autoComplete="off" onChange={(e) => setDevise(e.target.value.toUpperCase())} />
            </label>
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
              <div className="ag-kp">
                <div className="ag-k"><span className="lib">{TAG.rechargeEnConversations}</span><b>{resume.recharge.conversations}</b></div>
                <div className="ag-k"><span className="lib">{TAG.prix}</span><b>{resume.recharge.prix}</b></div>
                <div className="ag-k"><span className="lib">{TAG.proposee}</span><b>{resume.recharge.sous}</b></div>
              </div>
            )}
          </>
        )}
      </section>
      <section className="ag-carte ag-remplit" aria-label={TA.forfaits}>
        {edition ? (
          <>
            <div className="ag-defile">
              <div className="ag-tab2 ag-fe">
                {COLONNES.map((c) => <span key={c.cle} className={"t" + (c.nombre ? " d" : "")}>{c.titre}</span>)}
                <span className="t" />
                {lignes.map((l, i) => (
                  <div key={i} className="contents">
                    {COLONNES.map((c) => (
                      <span key={c.cle} className={c.nombre ? "d" : undefined}>
                        <input aria-label={c.titre} inputMode={c.nombre ? "decimal" : undefined} autoComplete="off" value={l[c.cle]}
                          className={c.nombre ? undefined : "gauche"} onChange={(e) => changer(i, c.cle, e.target.value)} />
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
            <div className="ag-tab2 ag-e">
              <span className="t">{TA.entreprises}</span>
              <span className="t d">{TA.prixMensuel}</span>
              <span className="t d">{TA.conversations}</span>
              <span className="t d">{TA.clients}</span>
              {catalogue.forfaits.map((f) => (
                <div key={f.id} className="contents">
                  <b>{f.nom}</b>
                  <span className="d">{TA.montantEn(f.prix_mensuel, catalogue.devise)}</span>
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
