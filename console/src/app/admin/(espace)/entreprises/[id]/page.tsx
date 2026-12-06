import { Fragment } from "react";
import { notFound } from "next/navigation";
import { Bandeau } from "@/components/admin/erreurs";
import { Icone } from "@/components/admin/icones";
import { atelier, ouRefus, RefusChamps, type Alerte } from "@/lib/admin/atelier";
import { jourEnLettres, suiviDe } from "@/lib/admin/entreprises";
import { gardePage } from "@/lib/admin/garde";
import { estEnCours, texteGenre, trierAlertes } from "@/lib/admin/suivi";
import { TA } from "@/lib/admin/textes";
import { TE } from "@/lib/admin/textes-entreprises";
import { Depliable } from "../depliable";

// L'onglet Suivi d'une entreprise (toile, Entreprises.dc.html) : ses 30 derniers jours, lus dans le relevé chiffré (tours,
// personnes par jour, échecs et secours, réponse et cas lents ; les tours jour par jour ; ses outils), son agent (le prénom,
// les rappels prévus), sa voix, puis ses alertes, qui remplacent l'onglet Alertes d'avant. Aucune conversation n'est lue.

const N = (n: number) => n.toLocaleString("fr-CH");

function Kpi({ lib, val, sous }: { lib: string; val: string; sous?: string }) {
  return (
    <div className="ken-kpi">
      <span>{lib}</span>
      <b>{val}</b>
      {sous && <span>{sous}</span>}
    </div>
  );
}

function Titre({ icone, children, droite }: { icone: React.ReactNode; children: React.ReactNode; droite?: React.ReactNode }) {
  return (
    <div className="ken-ph">
      <h3 className="ken-et">
        {icone}
        {children}
      </h3>
      {droite !== undefined && <span>{droite}</span>}
    </div>
  );
}

/** Une alerte : quoi (dit en clair), quand, et « En cours » quand le souci dure. Le détail technique n'est pas montré. */
function LigneAlerte({ a }: { a: Alerte }) {
  return (
    <div className="ken-l">
      <span className="ken-l-txt">
        <b>{texteGenre(a.genre)}</b>
        <span>{a.quand != null ? TA.moment(a.quand) : TA.inconnu}</span>
      </span>
      {estEnCours(a) ? (
        <span className="ken-etat" data-etat="souci" data-plein="">
          {TA.enCours}
        </span>
      ) : a.resolue ? (
        <span className="ken-etat" data-etat="forme" data-plein="">
          {TA.resolueLe(TA.moment(a.resolue))}
        </span>
      ) : null}
    </div>
  );
}

export default async function PageSuivi({ params }: PageProps<"/admin/entreprises/[id]">) {
  const { id } = await params;
  await gardePage("clients.voir", id);
  const [c, releves, activite] = await Promise.all([ouRefus(atelier.client(id)), ouRefus(atelier.releves(30)), ouRefus(atelier.suivi(id, 30))]);
  if (c instanceof RefusChamps && c.statut === 404) notFound();
  const lu = c instanceof RefusChamps ? null : c;
  // Jamais mis en service, une entreprise n'a pas d'alertes : l'atelier dirait « conteneur injoignable » d'un conteneur qui
  // n'existe pas encore.
  const alertes = lu?.version_en_service != null ? await ouRefus(atelier.alertes(id, 30)) : null;
  const r = releves instanceof RefusChamps ? null : (releves.clients.find((x) => x.id === id) ?? null);
  const s = suiviDe(r, new Date());
  const rappels = activite instanceof RefusChamps ? null : (activite.activite.rappels_en_attente ?? 0);
  const voix = typeof (lu?.config?.voix as { voix?: unknown } | undefined)?.voix === "string" || s.entendus + s.dits + s.caracteres > 0;
  const liste = alertes && !(alertes instanceof RefusChamps) ? trierAlertes(alertes.alertes.map((x) => ({ ...x, client: id })), "quand") : [];
  const dernier = s.barres.length - 1;
  return (
    <>
      {c instanceof RefusChamps && <Bandeau>{c.message}</Bandeau>}
      {releves instanceof RefusChamps && <Bandeau>{releves.message}</Bandeau>}
      <div className="ken-gr">
        <div className="ken-kpis ken-large">
          <Kpi lib={TA.tours} val={N(s.tours)} sous={TE.trenteJours} />
          <Kpi lib={TA.personnes} val={N(s.personnesParJour)} sous={TE.parJour} />
          <Kpi lib={TA.echecs} val={N(s.echecs)} sous={TE.secoursN(s.secours)} />
          <Kpi lib={TE.reponse} val={s.reponse != null ? TE.secondes(s.reponse) : TA.inconnu} sous={s.lents != null ? TE.casLents(TE.secondes(s.lents)) : undefined} />
        </div>
        <section className="ken-panneau ken-large">
          <Titre icone={<Icone nom="barres" className="size-[18px]" />} droite={TE.trenteJours}>
            {TE.toursParJour}
          </Titre>
          <div className="ken-barres">
            {s.barres.map((b, i) => (
              <i
                key={b.jour}
                role="img"
                aria-label={`${jourEnLettres(b.jour)}, ${TE.toursN(b.tours)}`}
                data-creux={b.tours ? undefined : ""}
                data-ici={i === dernier ? "" : undefined}
                style={{ "--h": `${b.hauteur}%`, animationDelay: `${i * 12}ms` } as React.CSSProperties}
              >
                <span className="ken-bulle" aria-hidden>
                  <b>{jourEnLettres(b.jour)}</b>
                  {TE.toursN(b.tours)}
                </span>
              </i>
            ))}
          </div>
        </section>
        <section className="ken-panneau">
          <Titre icone={<Icone nom="serveur" className="size-[18px]" />} droite={N(s.outils.length)}>
            {TE.outils}
          </Titre>
          {s.outils.length ? (
            <Depliable
              classe="ken-tab"
              avant={
                <>
                  <span data-t="" />
                  <span data-t="" data-d="">{TE.appels}</span>
                  <span data-t="" data-d="">{TE.duree}</span>
                </>
              }
            >
              {s.outils.map((o) => (
                <Fragment key={o.nom}>
                  <b>{o.nom}</b>
                  <span data-d="">{N(o.appels)}</span>
                  <span data-d="">{o.duree != null ? TE.secondes(o.duree) : TA.inconnu}</span>
                </Fragment>
              ))}
            </Depliable>
          ) : (
            <p className="ken-vide">{TE.aucunOutil}</p>
          )}
        </section>
        <section className="ken-panneau">
          <Titre icone={<Icone nom="utilisateur" className="size-[18px]" />}>{TE.lAgent}</Titre>
          <dl className="ken-kv">
            <dt>{TE.prenom}</dt>
            <dd>{lu?.nom_agent || TE.aucun}</dd>
            <dt>{TE.prevu}</dt>
            <dd>{rappels == null ? TA.inconnu : rappels ? TE.rappelsN(rappels) : TE.rienDePrevu}</dd>
          </dl>
        </section>
        {voix && (
          <div className="ken-kpis ken-large" data-trois="">
            <Kpi lib={TA.vocauxEntendus} val={N(s.entendus)} />
            <Kpi lib={TA.vocauxDits} val={N(s.dits)} />
            <Kpi lib={TA.voixCaracteres} val={N(s.caracteres)} />
          </div>
        )}
        <section className="ken-panneau ken-large">
          <Titre icone={<Icone nom="alerte" className="size-[18px]" />} droite={alertes ? N(liste.length) : undefined}>
            {TA.alertes}
          </Titre>
          {alertes instanceof RefusChamps ? (
            <Bandeau>{alertes.message}</Bandeau>
          ) : liste.length ? (
            <Depliable classe="flex flex-col">
              {liste.map((a, i) => (
                <LigneAlerte key={`${a.genre}-${a.quand ?? i}-${i}`} a={a} />
              ))}
            </Depliable>
          ) : (
            <p className="ken-vide">{TE.aucuneAlerte}</p>
          )}
        </section>
      </div>
    </>
  );
}

export const instant = false;
