"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { jourDe } from "@/lib/admin/facturation";
import { TA } from "@/lib/admin/textes";
import type { Offre, Offres, Rythme } from "@/lib/offres";
import { T } from "@/lib/textes";

// Les forfaits que l'entreprise peut demander, dans sa devise, au mois ou à l'année. Demander prévient MEGGA, qui règle le
// changement avec elle : rien n'est débité et son agent ne change pas d'ici là. Une demande à la fois ; une autre la remplace.

const BOUTON = "trait rounded-full bg-bg px-4 py-2 text-[14px] font-bold text-ink hover:bg-hover disabled:bg-eteint-fond disabled:text-eteint-texte";

/** prixActuel : ce qu'elle paie par mois, qui peut différer du prix affiché aujourd'hui. */
export function OffresClient({ client, offres, prixActuel }: { client: string; offres: Offres; prixActuel: number | null }) {
  const router = useRouter();
  const [rythme, setRythme] = useState<Rythme>(offres.demande?.rythme ?? offres.actuel?.rythme ?? "mensuel");
  const [occupe, setOccupe] = useState(false);
  const [souci, setSouci] = useState<string | null>(null);
  const [retiree, setRetiree] = useState(false);
  // Le bouton cliqué disparaît avec la réponse : le focus va à la phrase qui la dit.
  const etat = useRef<HTMLDivElement>(null);
  const cle = offres.demande ? `${offres.demande.forfait} ${offres.demande.rythme}` : "";
  const avant = useRef(cle);
  useEffect(() => {
    if (avant.current === cle) return;
    avant.current = cle;
    etat.current?.focus();
  }, [cle]);
  async function envoyer(methode: "PUT" | "DELETE", corps?: { forfait: string; rythme: Rythme }) {
    if (occupe) return;
    setOccupe(true);
    setSouci(null);
    try {
      const r = await fetch(`/api/accueil/${encodeURIComponent(client)}/demande-forfait`, {
        method: methode, headers: { "content-type": "application/json" }, body: corps && JSON.stringify(corps),
      });
      if (r.ok) {
        setRetiree(methode === "DELETE");
        router.refresh();
      } else {
        const lu = await r.json().catch(() => ({}));
        setSouci(typeof lu.erreur === "string" ? lu.erreur : T.erreurGenerale);
      }
    } catch {
      setSouci(T.serviceIndisponible);
    }
    setOccupe(false);
  }
  const { demande, actuel, devise } = offres;
  const carte = (f: Offre) => {
    const sien = actuel?.forfait === f.id && actuel.rythme === rythme;
    const attend = demande?.forfait === f.id && demande.rythme === rythme;
    return (
      <li key={f.id} className="trait flex min-w-0 flex-col gap-2 rounded-2xl bg-bg p-4" data-testid={`offre-${f.id}`}>
        <b className="text-[15px]">{f.nom}</b>
        <span className="text-[20px] font-extrabold">{TA.montantEn(sien && prixActuel !== null ? prixActuel : f.prix[rythme], devise)}</span>
        <span className="text-[13.5px] text-muted-ink">{T.offreConversations(TA.nombre(f.conversations))}</span>
        <span className="mt-auto pt-2">
          {sien || attend ? (
            <span className="text-[14px] font-semibold">{sien ? T.offreActuelle : T.offreDemandee}</span>
          ) : (
            <button type="button" disabled={occupe} aria-label={T.demanderForfait(f.nom)} className={BOUTON}
              onClick={() => void envoyer("PUT", { forfait: f.id, rythme })}>
              {T.demander}
            </button>
          )}
        </span>
      </li>
    );
  };
  return (
    <section className="flex flex-col gap-3" data-testid="offres">
      <h2 className="m-0 text-[18px] font-extrabold">{T.offresTitre}</h2>
      <p className="m-0 text-[14px] text-muted-ink">{T.offresDetail}</p>
      <div className="flex flex-wrap items-center gap-3 text-[14px]">
        <div ref={etat} role="status" tabIndex={-1} className="outline-none">
          {demande ? T.demandeEnvoyee(demande.nom, T.rythmes[demande.rythme], jourDe(demande.quand)) : retiree ? T.demandeRetiree : null}
        </div>
        {demande && <button type="button" disabled={occupe} className={BOUTON} onClick={() => void envoyer("DELETE")}>{T.retirerDemande}</button>}
      </div>
      {offres.forfaits.length > 0 && <fieldset className="m-0 flex flex-wrap gap-4 border-0 p-0">
        <legend className="sr-only">{T.offresRythme}</legend>
        {(["mensuel", "annuel"] as const).map((r) => (
          <label key={r} className="flex cursor-pointer items-center gap-2 text-[14px]">
            <input type="radio" name="rythme-offres" value={r} checked={rythme === r} onChange={() => setRythme(r)} />
            {T.offresRythmes[r]}
          </label>
        ))}
      </fieldset>}
      <ul className="m-0 grid list-none grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3 p-0">{offres.forfaits.map(carte)}</ul>
      {souci && <span role="alert" className="text-[13.5px] font-semibold text-marque">{souci}</span>}
    </section>
  );
}
