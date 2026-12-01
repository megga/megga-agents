"use client";

import { useCallback, useEffect, useState } from "react";
import { IconeClone } from "@/components/clone/icones";
import { LienReglages } from "@/components/clone/reglages";
import { R_PETIT } from "@/components/clone/styles";
import { type EtatAccueil, fournisseurDe, SERVICES } from "@/lib/clone-accueil";
import { TC } from "@/lib/textes-clone";
import { BrancherCompte, cadre, Confirmer, CONTOUR, lireJson, poster } from "../gestes";

/**
 * Les comptes connectés (Google ou Microsoft) et leurs services. sources : les services où le clone lit quelque chose ; leur
 * page (Mes sources, Q12 de l'audit) se rejoint depuis leur ligne.
 */
export function EcranComptes({ initial, retour, sources = [] }: { initial: EtatAccueil; retour: "refuse" | "erreur" | null; sources?: readonly string[] }) {
  const [etat, setEtat] = useState<EtatAccueil>(initial);
  const [ouvert, setOuvert] = useState(false);
  // Un refus chez Google quand un compte est déjà branché : c'est l'autorisation d'agir qui a été refusée (lot C4.2), pas le compte.
  const dejaBranche = initial.comptes.some((c) => c.etat === "branche" && (SERVICES as readonly string[]).includes(c.service));
  const [note, setNote] = useState<string | null>(
    retour === "refuse" ? (dejaBranche ? TC.autorisationRefusee : TC.compteRefuse) : retour === "erreur" ? TC.erreurGenerale : null,
  );
  const relire = useCallback(async () => {
    const e = await lireJson<EtatAccueil>("/api/clone/accueil");
    if (e) setEtat(e);
    return e;
  }, []);
  // Le retour de Google ou de Microsoft lu une fois (connecté, refusé ou en erreur) : l'adresse redevient celle de l'écran.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has("compte")) window.history.replaceState(null, "", "/clone/reglages/applications");
  }, []);

  // Un compte à rebrancher (l'autorisation retirée chez Google, lot C3.1) reste le compte de l'écran : on le rebranche, ou
  // on le débranche.
  const branches = etat.comptes.filter((c) => (c.etat === "branche" || c.etat === "a_rebrancher") && (SERVICES as readonly string[]).includes(c.service));
  // Une seule boîte à la fois (lot C4.5) : une boîte branchée ne laisse à brancher que ses autres services.
  const fournisseur = branches.length ? fournisseurDe(branches[0].service) : null;
  const libres = SERVICES.filter((s) => !branches.some((c) => c.service === s) && (!fournisseur || fournisseurDe(s) === fournisseur));
  const compte = branches.find((c) => c.compte)?.compte;
  const versSources = (s: string) =>
    sources.includes(s) && (
      <LienReglages href={`/clone/reglages/applications/${s}`} className={`${R_PETIT} pr-2`} aria-label={`${TC.mesSources}, ${TC.services[s] ?? s}`}>
        {TC.mesSources}
        <IconeClone nom="chevronDroite" className="size-4 text-c-texte-3" />
      </LienReglages>
    );
  return (
    <>
      {fournisseur && (
        <div className={cadre} data-testid={`compte-${fournisseur}`}>
          <div className="flex flex-col gap-0.5">
            <b>{TC.fournisseurs[fournisseur]}</b>
            {compte && <span className="text-[14px] text-muted-ink">{compte}</span>}
          </div>
          {branches.map((c) =>
            c.etat === "a_rebrancher" ? (
              // Le lien discret à gauche, l'action à droite.
              <div key={c.service} className="flex flex-wrap items-center justify-between gap-3">
                {versSources(c.service)}
                <BrancherCompte service={c.service} libelle={TC.rebrancher(TC.services[c.service] ?? c.service)} />
              </div>
            ) : c.agir ? (
              <div key={c.service} className="flex flex-wrap items-center justify-between gap-3">
                <span data-testid={`agir-${c.service}`}>{TC.brancheAgir(TC.services[c.service] ?? c.service)}</span>
                {versSources(c.service)}
              </div>
            ) : (
              // Branché en lecture : l'autorisation d'agir se donne ici, par le titulaire (lot C4.2).
              <div key={c.service} className="flex flex-wrap items-center justify-between gap-3" data-testid={`lecture-${c.service}`}>
                <span>{TC.branche(TC.services[c.service] ?? c.service)}</span>
                <span className="flex flex-wrap items-center gap-2.5">
                  {versSources(c.service)}
                  <BrancherCompte service={c.service} ecriture libelle={TC.autoriserActions} />
                </span>
              </div>
            ),
          )}
          <div>
            <button type="button" className={CONTOUR} onClick={() => setOuvert(true)}>{TC.debrancher}</button>
          </div>
        </div>
      )}
      {libres.map((s) => (
        <div key={s} className={cadre} data-testid={`brancher-${s}`}>
          <BrancherCompte service={s} />
        </div>
      ))}
      {note && <p role="status" className="text-[14px] text-muted-ink">{note}</p>}
      <Confirmer
        question={TC.debrancherConfirmer(TC.fournisseurs[fournisseur ?? "google"])}
        action={TC.debrancher}
        ouvert={ouvert}
        fermer={() => setOuvert(false)}
        faire={async () => {
          const r = await poster("/api/clone/comptes/debrancher", { fournisseur: fournisseur ?? "google" });
          // Un refus alors que Google n'est plus branché : déjà débranché ailleurs (un autre onglet), l'écran relu le montre.
          // Sinon, ou si l'écran ne se relit pas, le souci est dit : jamais « débranché » sur un écran qui dit le contraire.
          const relu = await relire();
          const encore = !!relu?.comptes.some((c) => (c.etat === "branche" || c.etat === "a_rebrancher") && (SERVICES as readonly string[]).includes(c.service));
          if (!relu || encore) setNote(TC.erreurGenerale);
          else setNote(r.ok ? (r.corps.revoque === true ? TC.debranche : TC.debrancheNonConfirme) : null);
        }}
      />
    </>
  );
}
