"use client";

import { type PointerEvent, useId, useState } from "react";
import { useAgents, VisageAgent } from "@/components/clone/agents";
import { type AgentVu, couleurDe, specialiteDe } from "@/lib/clone-agents";
import { type Devise, prix } from "@/lib/clone-paiement";
import { AUTRES, dateCourte, dateLongue, GRIS_AUTRES, type Ligne, minutesRendues, nb, numeroAgent, type Utilisation, vueDe } from "@/lib/clone-utilisation";
import { TC } from "@/lib/textes-clone";

// Utilisation (docs/clone-agent/25), d'après la toile du logiciel (Réglages, Utilisation) : le chiffre du mois et sa jauge
// partagée par couleur, les jours de la période (les jours à venir en pistes claires), puis la liste, à hauteur fixe, qui
// défile. Survoler ou toucher un jour met son détail dans la liste ; toucher une ligne la fait ressortir et la descend au
// pied de chaque jour. Le choix « Agents | Applications » est toujours là, sur « Agents » d'abord : chaque agent y a son
// visage, son rôle et la couleur de sa fiche.

const U = TC.utilisation;
/** Le survol ne vient que d'une souris : au doigt, un toucher choisit, rien ne reste collé. */
const souris = (e: PointerEvent) => e.pointerType === "mouse";
/** Un focus venu du clavier (un toucher ou un clic en donnent aussi un, sans rien survoler). */
function auClavier(el: Element): boolean {
  try {
    return el.matches(":focus-visible");
  } catch {
    return true;
  }
}

/** Le visage d'un agent dans un rond à sa couleur ; le logo d'une application (sa marque en fond léger), la bulle des conversations, ou l'initiale. */
function Visuel({ l, agent, rond }: { l: Ligne; agent?: AgentVu; rond: boolean }) {
  const [casse, setCasse] = useState(false);
  const { versions } = useAgents();
  return (
    <span className={`grid size-7 flex-none place-items-center ${rond ? "rounded-full" : "rounded-[9px]"}`} style={{ background: `color-mix(in srgb, ${l.couleur} ${rond ? 22 : 16}%, var(--ut-sous))` }}>
      {agent ? (
        <VisageAgent agent={agent} className="size-[22px]" version={versions[agent.id] ?? 0} />
      ) : l.id === "conversation" && !rond ? (
        <svg width="20" height="20" viewBox="-64 -64 640 640" aria-hidden="true" className="block text-c-texte-2">
          <path
            fill="currentColor"
            d="M512 240c0 114.9-114.6 208-256 208c-37.1 0-72.3-6.4-104.1-17.9c-11.9 8.7-31.3 20.6-54.3 30.6C73.6 471.1 44.7 480 16 480c-6.5 0-12.3-3.9-14.8-9.9s-1.1-12.8 3.4-17.4l.3-.3c.3-.3.7-.7 1.3-1.4c1.1-1.2 2.8-3.1 4.9-5.7c4.1-5 9.6-12.4 15.2-21.6c10-16.6 19.5-38.4 21.4-62.9C17.7 326.8 0 285.1 0 240C0 125.1 114.6 32 256 32s256 93.1 256 208"
          />
        </svg>
      ) : l.logo && !casse ? (
        // eslint-disable-next-line @next/next/no-img-element -- un logo copié sur notre domaine (public/logos/), petit, sans optimisation à faire
        <img
          src={l.logo}
          alt=""
          referrerPolicy="no-referrer"
          className="block size-4 object-contain"
          // Un logo déjà en échec avant que la page ne s'anime : son erreur ne reviendra pas, on la lit ici.
          ref={(img) => {
            if (img?.complete && !img.naturalWidth) setCasse(true);
          }}
          onError={() => setCasse(true)}
        />
      ) : (
        <span aria-hidden="true" className="text-[12px] font-extrabold" style={{ color: l.couleur }}>
          {(Array.from(l.nom)[0] ?? "").toUpperCase()}
        </span>
      )}
    </span>
  );
}

export function EcranUtilisation({ u, essai = false, sansAbonnement = false, arret = null, auDela = null }: {
  u: Utilisation;
  /** L'essai en cours : « Crédits de l'essai », sur ses 50 crédits, et sa fin. */
  essai?: boolean;
  /** Sans abonnement : « Crédits utilisés », sans renouvellement. */
  sansAbonnement?: boolean;
  /** Un abonnement résilié : le jour (AAAA-MM-JJ) jusqu'où l'accès reste ouvert, à la place du renouvellement. */
  arret?: string | null;
  /** Ce que « Continuer à l'usage » a payé dans la période, au-delà de l'offre (des centimes), sur sa propre ligne. */
  auDela?: { credits: number; montant: number; devise: Devise } | null;
}) {
  const [vue, setVue] = useState<"applications" | "agents">("agents");
  // Les agents tels que leur fiche les règle (la barre les a lus) : le visage, le rôle, la couleur. Pas encore lus : l'initiale.
  const { agents } = useAgents();
  const agentDe = (id: string) => {
    const n = numeroAgent(id);
    return n === null ? undefined : agents?.find((a) => a.id === n);
  };
  const couleurs: Record<string, string> = {};
  for (const a of u.agents) {
    const g = agentDe(a.id);
    // Les agents supprimés, ensemble et sans fiche : un gris, jamais la teinte d'un agent.
    if (g) couleurs[a.id] = couleurDe(g);
    else if (agents && numeroAgent(a.id) === null) couleurs[a.id] = GRIS_AUTRES;
  }
  const id = useId();
  const onglet = (v: "applications" | "agents") => `${id}-onglet-${v}`;
  const [jourSurvol, setJourSurvol] = useState(-1);
  const [jourFixe, setJourFixe] = useState(-1);
  const [choisi, setChoisi] = useState("");
  const [survol, setSurvol] = useState("");
  const { jours, lignes, series, sansPart } = vueDe(u, vue, couleurs);
  const parJour = jours.map((_, i) => series.reduce((a, s) => a + s.parJour[i], 0) + sansPart[i]);
  const max = Math.max(1, ...parJour);
  const auj = jours.indexOf(u.periode.aujourdhui);
  const jour = jourSurvol >= 0 ? jourSurvol : jourFixe;
  const enAvant = survol || choisi;
  // Une ligne rangée dans « Autres » fait ressortir « Autres » dans la jauge et les jours.
  const serie = enAvant && lignes.find((l) => l.id === enAvant)?.dansAutres ? AUTRES : enAvant;
  const pale = (id: string) => (serie && serie !== id ? "ut-pale" : "");
  // Sans abonnement, pas de forfait : ni « sur », ni jauge (la toile), quoi que la porte compte encore.
  const total = sansAbonnement ? 0 : u.jauge.inclus + u.jauge.recharges;
  const hauteur = (i: number) => (parJour[i] / max) * 88;
  const position = (i: number) => `calc((100% - var(--g) * ${jours.length - 1}) / ${jours.length} * ${i + 0.5} + var(--g) * ${i})`;
  // Ce qui se pose au-dessus d'un jour (la bulle, « Aujourd'hui ») s'y accroche à proportion : au bord gauche le premier
  // jour, centré au milieu du mois, au bord droit le dernier. Jamais hors de la carte, même sur un téléphone.
  const accroche = (i: number) => `translateX(-${(((i + 0.5) / jours.length) * 100).toFixed(2)}%)`;
  const minutes = minutesRendues(u.jauge.utilises);
  // Pendant l'essai (lot 3 de l'audit) : ses crédits, et sa fin à la place du renouvellement (la fin de la période).
  const titre = essai ? U.creditsEssai : sansAbonnement ? U.creditsUtilises : U.creditsDuMois;
  // Sous le chiffre : le temps rendu, puis la fin de l'essai, de l'accès (résilié) ou le renouvellement ; rien de tel sans
  // abonnement. La toile les sépare d'un point médian, que la console n'écrit pas : une virgule, comme avant.
  const fin = essai ? U.finEssai(dateCourte(u.periode.renouvellement)) : sansAbonnement ? "" : arret ? U.accesJusquAu(dateCourte(arret)) : U.renouvellement(dateCourte(u.periode.renouvellement));
  const sous = [...(minutes > 0 ? [U.rendu(minutes)] : []), ...(fin ? [fin] : [])].join(", ");
  const changer = (v: "applications" | "agents") => {
    if (v === vue) return;
    setVue(v);
    setChoisi("");
    setSurvol("");
  };

  return (
    <section className="flex flex-col rounded-[18px] bg-c-carte px-[18px] pt-4 pb-3.5 text-c-texte @max-[700px]:px-3 @max-[700px]:pt-3.5 @max-[700px]:pb-3" aria-label={titre} data-testid="utilisation">
      <div className="flex flex-wrap items-start justify-between gap-x-[18px] gap-y-3.5">
        <div className="flex min-w-0 flex-col">
          <h2 className="m-0 text-[14.5px] font-normal leading-[21px]">{titre}</h2>
          <p className="m-0 mt-0.5 flex flex-wrap items-baseline gap-x-1.5 gap-y-1 text-[14px] leading-5 text-muted-ink">
            <b className="text-[28px] leading-[34px] font-bold tracking-[-0.8px] text-c-texte tabular-nums">{nb(u.jauge.utilises)}</b>
            {total > 0 && U.sur(nb(total))}
          </p>
          {sous && (
            <p className="m-0 text-[13px] leading-[19px] text-muted-ink" data-testid="sous-chiffre">
              {sous.charAt(0).toUpperCase()}
              {sous.slice(1)}
            </p>
          )}
          {auDela && (
            <p className="m-0 text-[13px] leading-[19px] text-muted-ink" data-testid="au-dela">
              {U.auDela(nb(auDela.credits), prix(auDela.montant, auDela.devise))}
            </p>
          )}
        </div>
        <div
          role="tablist"
          aria-label={U.repartition}
          className="relative grid flex-none grid-cols-2 rounded-[80px] bg-c-fond p-1 @max-[700px]:w-full"
          onKeyDown={(e) => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "Home" && e.key !== "End") return;
            e.preventDefault();
            const cible = e.key === "Home" ? "agents" : e.key === "End" ? "applications" : vue === "agents" ? "applications" : "agents";
            changer(cible);
            document.getElementById(onglet(cible))?.focus();
          }}
        >
          <span
            aria-hidden="true"
            className="absolute inset-y-1 left-1 w-[calc(50%-4px)] rounded-full bg-bleu transition-transform duration-[350ms] ease-[cubic-bezier(.34,1.3,.64,1)]"
            style={{ transform: vue === "applications" ? "translateX(100%)" : "none" }}
          />
          {(["agents", "applications"] as const).map((v) => (
            <button
              key={v}
              id={onglet(v)}
              type="button"
              role="tab"
              aria-selected={vue === v}
              aria-controls={`${id}-panneau`}
              tabIndex={vue === v ? 0 : -1}
              onClick={() => changer(v)}
              className={`relative z-[1] h-8 rounded-full px-3 text-[13.5px] font-semibold whitespace-nowrap transition-colors duration-[250ms] ${vue === v ? "text-white" : "text-c-texte-2 hover:text-c-texte"}`}
            >
              {v === "agents" ? U.agents : U.applications}
            </button>
          ))}
        </div>
      </div>

      {total > 0 && (
        <div role="img" aria-label={U.jauge(nb(u.jauge.utilises), nb(total))} className="mt-3.5 h-2 overflow-hidden rounded-full bg-c-jauge-fond">
          <div
            key={vue}
            className="ut-rempli flex h-full overflow-hidden rounded-full"
            // L'écart entre deux couleurs fond avec la partie remplie : en début de mois, les couleurs restent visibles.
            style={{ width: `${Math.min(100, (u.jauge.utilises / total) * 100)}%`, gap: `min(2px, ${(25 / Math.max(1, series.length)).toFixed(2)}%)` }}
          >
            {series.map((s) => (
              <i key={s.id} className={`block h-full min-w-0 transition-opacity duration-300 ${pale(s.id)}`} style={{ flex: `${s.credits} 1 0`, background: s.couleur, order: serie === s.id ? -1 : 0 }} />
            ))}
          </div>
        </div>
      )}

      <div id={`${id}-panneau`} role="tabpanel" aria-labelledby={onglet(vue)} className="mt-[18px] flex flex-col gap-3.5 @max-[700px]:mt-4 @max-[700px]:gap-3">
        <div className="flex flex-col gap-2 [--g:3px] @max-[700px]:[--g:2px]" onPointerLeave={(e) => souris(e) && setJourSurvol(-1)}>
          <div className="relative grid h-[120px] gap-[var(--g)] @max-[700px]:h-[96px]" style={{ gridTemplateColumns: `repeat(${jours.length}, minmax(0, 1fr))` }}>
            {jours.map((j, i) => {
              // Les jours à venir : une piste claire, rien à survoler.
              if (auj >= 0 && i > auj) return <span key={j} aria-hidden="true" className="h-full rounded-[5px] bg-[color-mix(in_srgb,var(--c-texte)_2.5%,var(--c-carte))]" />;
              const morceaux = series.filter((s) => s.parJour[i] > 0).reverse();
              return (
                <button
                  key={j}
                  type="button"
                  aria-label={`${dateLongue(j)}, ${U.credits(nb(parJour[i]))}`}
                  aria-pressed={jourFixe === i}
                  onPointerEnter={(e) => souris(e) && setJourSurvol(i)}
                  onFocus={(e) => auClavier(e.currentTarget) && setJourSurvol(i)}
                  onBlur={() => setJourSurvol(-1)}
                  onClick={() => setJourFixe(jourFixe === i ? -1 : i)}
                  className={`flex h-full min-w-0 flex-col justify-end rounded-[5px] transition-colors bg-[var(--ut-jour)] ${i === jour ? "[--ut-jour:color-mix(in_srgb,var(--c-texte)_9%,var(--c-carte))]" : "[--ut-jour:color-mix(in_srgb,var(--c-texte)_4.5%,var(--c-carte))] hover:[--ut-jour:color-mix(in_srgb,var(--c-texte)_9%,var(--c-carte))]"}`}
                >
                  {parJour[i] > 0 && (
                    <span
                      key={vue}
                      className="ut-pile flex w-full flex-col gap-[1.5px] overflow-hidden rounded-[5px]"
                      style={{ height: `${hauteur(i)}%`, animationDelay: `${i * 28}ms` }}
                    >
                      {morceaux.map((s) => (
                        <i key={s.id} className={`block min-h-0 transition-opacity duration-300 ${pale(s.id)}`} style={{ flex: `${s.parJour[i]} 1 0`, background: s.couleur, order: serie === s.id ? 1 : 0 }} />
                      ))}
                      {/* Les crédits du jour qui ne sont à aucune application (les tâches d'avant leur suivi) : un gris neutre, au pied. */}
                      {sansPart[i] > 0 && <i className={`block min-h-0 bg-[color-mix(in_srgb,var(--faint)_45%,var(--ut-jour))] transition-opacity duration-300 ${serie ? "ut-pale" : ""}`} style={{ flex: `${sansPart[i]} 1 0`, order: 2 }} />}
                    </span>
                  )}
                </button>
              );
            })}
            {jour >= 0 && (auj < 0 || jour <= auj) && (
              <span
                className="ut-bulle pointer-events-none absolute z-[3] flex items-baseline gap-1.5 rounded-[10px] bg-c-flottant px-2.5 py-[5px] text-[12.5px] leading-[17px] font-semibold whitespace-nowrap text-c-texte shadow-[0_10px_28px_var(--c-ombre)]"
                // Au-dessus de la colonne, sans jamais monter sur la jauge.
                style={{ left: position(jour), bottom: `min(calc(${hauteur(jour)}% + 10px), calc(100% - 10px))`, transform: accroche(jour) }}
              >
                {dateLongue(jours[jour])}
                <span className="font-normal text-muted-ink">{U.credits(nb(parJour[jour]))}</span>
              </span>
            )}
          </div>
          <div className="relative h-[18px] text-[12px] leading-[18px] whitespace-nowrap text-faint" aria-hidden="true">
            {(auj < 0 || auj > 3) && <span className="absolute left-0">{dateCourte(jours[0])}</span>}
            {auj >= 0 && (
              <span className="absolute font-semibold text-muted-ink" style={{ left: position(auj), transform: accroche(auj) }}>
                {U.aujourdhui}
              </span>
            )}
            {(auj < 0 || auj < jours.length - 4) && <span className="absolute right-0">{dateCourte(jours[jours.length - 1])}</span>}
          </div>
        </div>

        {lignes.length > 0 && (
          <div className="min-w-0 pt-2.5 shadow-[inset_0_var(--fin)_0_var(--c-champ-5)]">
            <div key={vue} className="-mx-1.5 grid max-h-[162px] grid-cols-2 content-start gap-x-5 gap-y-0.5 overflow-y-auto px-1.5 [scrollbar-color:var(--c-trait)_transparent] [scrollbar-width:thin] @max-[700px]:max-h-[198px] @max-[700px]:grid-cols-1">
              {lignes.map((l, k) => {
                const valeur = jour >= 0 ? l.parJour[jour] : l.credits;
                const agent = vue === "agents" ? agentDe(l.id) : undefined;
                const role = agent ? (agent.premier ? TC.votreClone : specialiteDe(agent)) : "";
                return (
                  <button
                    key={l.id}
                    type="button"
                    aria-pressed={choisi === l.id}
                    onPointerEnter={(e) => souris(e) && setSurvol(l.id)}
                    onPointerLeave={(e) => souris(e) && setSurvol("")}
                    onClick={() => setChoisi(choisi === l.id ? "" : l.id)}
                    className={`ut-ligne flex min-h-[34px] w-full items-center gap-2.5 rounded-[12px] py-[3px] pr-2.5 pl-[3px] text-left transition-[background-color,opacity] duration-[250ms] ${
                      enAvant === l.id ? "bg-c-eleve [--ut-sous:var(--c-eleve)]" : "[--ut-sous:var(--c-carte)] hover:bg-c-eleve hover:[--ut-sous:var(--c-eleve)]"
                    } ${enAvant && enAvant !== l.id ? "opacity-[.42]" : ""}`}
                    // Les premières lignes arrivent l'une après l'autre ; au-delà de la huitième, toutes ensemble.
                    style={{ animationDelay: `${Math.min(k, 8) * 45}ms` }}
                  >
                    <Visuel l={l} agent={agent} rond={vue === "agents"} />
                    <span className="flex min-w-0 flex-1 flex-col text-[13.5px] leading-[18px] font-semibold whitespace-nowrap">
                      <span className="truncate">{l.nom}</span>
                      {role && <span className="truncate text-[12px] leading-4 font-normal text-c-texte-2">{role}</span>}
                    </span>
                    <span className={`flex-none text-[14px] leading-[18px] font-semibold tabular-nums transition-colors duration-200 ${jour >= 0 && !valeur ? "text-faint" : ""}`}>{nb(valeur)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
