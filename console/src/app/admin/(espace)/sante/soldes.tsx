"use client";

import { useRouter } from "next/navigation";
import { useState, type CSSProperties } from "react";
import { EtatPlein } from "@/components/admin/dossiers";
import { envoyer, refusDe } from "@/components/admin/envoyer";
import { ErreursChamps } from "@/components/admin/erreurs";
import { Bas, CHAMP, ETIQUETTE, Fenetre } from "@/components/admin/gestes-dossier";
import { Icone } from "@/components/admin/icones";
import { useNote } from "@/components/admin/note";
import { Badge } from "@/components/admin/pieces";
import { jourDuJour, jourTape, lireJour, lireMontant, type VueSolde } from "@/lib/admin/soldes-vue";
import { TV } from "@/lib/admin/textes-vue";

// Les soldes des fournisseurs (toile Console MEGGA, Sante.dc.html, bloc Soldes) : un anneau par fournisseur, le reste en arc
// plein, son nom, son état en un mot, la date de sa remise à zéro. Le solde estimé (Google) porte le « + » d'une recharge : la
// fenêtre demande un montant et un jour, la route les lit comme elle (soldes-vue.ts) et la page se relit. Le calcul et les
// mots sont faits côté serveur (vueSolde) : l'écran ne fait que les poser.

const ROUTE_RECHARGE = "/api/admin/sante/soldes/google/recharges";

export function Soldes({ vues, peutRecharger }: { vues: VueSolde[]; peutRecharger: boolean }) {
  const router = useRouter();
  const dire = useNote();
  const [ouvert, setOuvert] = useState(false);
  const [montant, setMontant] = useState("");
  const [date, setDate] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  // Le jour de la fenêtre et celui de la route sont le même : le jour UTC, celui que compare la porte (soldes-vue.ts).
  const pret = lireMontant(montant) !== null && lireJour(date, jourDuJour()) !== null;

  function ouvrir() {
    setMontant("");
    setDate(jourTape(jourDuJour()));
    setErreur(null);
    setOuvert(true);
  }

  async function enregistrer(e: React.FormEvent) {
    e.preventDefault();
    if (!pret || envoi) return;
    setEnvoi(true);
    setErreur(null);
    try {
      await envoyer(ROUTE_RECHARGE, "POST", { montant, date });
      setOuvert(false);
      dire(TV.soldes.rechargeEnregistree);
      router.refresh();
    } catch (x) {
      setErreur(refusDe(x).erreur);
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <section className="kw-bloc" aria-labelledby="kw-titre">
      <h2 className="kw-titre" id="kw-titre">
        {TV.soldes.titre}
      </h2>
      <ul className="kw-grille" role="list">
        {vues.map((v, i) => (
          <Anneau key={v.id} v={v} rang={i} onRecharge={peutRecharger && v.recharge ? ouvrir : null} />
        ))}
      </ul>
      {peutRecharger && (
        <Fenetre ouvert={ouvert} onFermer={() => setOuvert(false)} titre={TV.soldes.rechargeTitre} fige={envoi}>
          <form onSubmit={enregistrer} className="flex flex-col gap-5">
            <label className="flex flex-col gap-1.5">
              <span className={ETIQUETTE}>{TV.soldes.montant}</span>
              <span className="relative">
                <input
                  inputMode="decimal"
                  autoComplete="off"
                  value={montant}
                  onChange={(x) => setMontant(x.target.value)}
                  className={CHAMP + " pr-14 tabular-nums"}
                />
                <span aria-hidden className="pointer-events-none absolute top-0 right-3.5 text-[14px] leading-10 text-muted-ink">
                  {TV.soldes.unites.USD}
                </span>
              </span>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className={ETIQUETTE}>{TV.soldes.date}</span>
              <input
                inputMode="numeric"
                autoComplete="off"
                placeholder={TV.soldes.modeleDate}
                value={date}
                onChange={(x) => setDate(x.target.value)}
                className={CHAMP + " tabular-nums"}
              />
            </label>
            <ErreursChamps erreur={erreur} />
            <Bas onAnnuler={() => setOuvert(false)} bouton={TV.soldes.enregistrer} pret={pret} envoi={envoi} />
          </form>
        </Fenetre>
      )}
    </section>
  );
}

/**
 * Un anneau : la piste, l'arc (sa longueur est la part restante sur 100, grâce à pathLength), le nombre et l'unité au centre.
 * Le nom accessible dit le fournisseur et sa valeur (« Telnyx 84,20 USD ») ; l'état suit en mots, jamais en couleur seule.
 */
function Anneau({ v, rang, onRecharge }: { v: VueSolde; rang: number; onRecharge: (() => void) | null }) {
  const arc = {
    "--kw-v": v.part,
    "--kw-c": v.arcPanne ? "var(--etat-panne)" : `var(--c-four-${v.teinte})`,
    "--kw-i": rang,
  } as CSSProperties;
  return (
    <li className="kw-col">
      <div className="kw-anneau" role="img" aria-label={v.libelle}>
        <svg className="kw-svg" viewBox="0 0 120 120" aria-hidden focusable="false">
          <circle
            className={"kw-piste" + (v.pistePanne ? " kw-vide" : "") + (v.tiretee ? " kw-estime" : "")}
            cx="60"
            cy="60"
            r="52"
            pathLength="100"
          />
          <circle className="kw-arc" cx="60" cy="60" r="52" pathLength="100" style={arc} />
        </svg>
        <div className="kw-centre">
          <span className="kw-nb">{v.nombre}</span>
          <span className="kw-un">{v.unite}</span>
        </div>
      </div>
      <b className="kw-nom" aria-hidden>
        {v.nom}
      </b>
      <div className="kw-sous">
        {v.etat && <EtatPlein ton={v.etat.ton}>{v.etat.texte}</EtatPlein>}
        {v.estime && <Badge>{TV.soldes.estime}</Badge>}
        {v.date && <span className="kw-date">{v.date}</span>}
        {onRecharge && (
          <button type="button" className="ko-rond kw-plus" aria-label={TV.soldes.saisirRecharge} title={TV.soldes.saisirRecharge} onClick={onRecharge}>
            <Icone nom="plus" className="size-[15px]" />
          </button>
        )}
      </div>
    </li>
  );
}
