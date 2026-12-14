import Link from "next/link";
import { Fragment } from "react";
import { Bandeau } from "@/components/admin/erreurs";
import { EcranDossiers, PlaceDossier } from "@/components/admin/dossiers";
import { Icone } from "@/components/admin/icones";
import { LienIntention } from "@/components/admin/lien-en-route";
import { BarrePages } from "@/components/admin/pieces";
import { initiale } from "@/components/console/avatar";
import { filtrerClients, peut, type Acces } from "@/lib/admin/acces";
import { atelier, ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { gardePage } from "@/lib/admin/garde";
import {
  auteursDuJournal,
  clonesDuJournal,
  debutPeriode,
  jourDeZurich,
  lireGeste,
  lireJournal,
  nombresParJour,
  type FiltresJournal,
  type LigneJournal,
  type RechercheJournal,
} from "@/lib/admin/journal";
import { heure, issue, lignesDetail, quandRelatif, titreJour, type Noms } from "@/lib/admin/journal-vue";
import { listerMembres } from "@/lib/admin/membres";
import { listerRoles } from "@/lib/admin/roles";
import { TA } from "@/lib/admin/textes";
import { TJ } from "@/lib/admin/textes-journal";
import { pret } from "@/lib/base";
import type { Base } from "@/lib/donnees/base";
import { adresseJournal, adresseVue, initiales, lireParams, nombreDeFiltres, type ParamsJournal, type Vue } from "./adresse";
import { JournalMoteur } from "./moteur";
import { OutilsJournal, type ClientFiltre } from "./recherche";

// Le journal (toile Console MEGGA, Journal.dc.html, 06.12.2026) : les gestes de l'équipe, du plus récent au plus ancien, par
// pages de 50, rangés par jour de Zurich avec le nombre de gestes du jour sur toute la sélection ; à côté, le dossier du geste
// choisi (le plus récent d'office sur un grand cadre). La recherche, les Filtres (Résultat, Période, Client, clones compris), la
// pilule Qui, la page et le geste ouvert passent par l'adresse (adresse.ts). Deux onglets à droite du titre, Équipe et Moteur
// (moteur.tsx, les événements du moteur lus dans l'atelier), sous le même droit journal.voir. Un
// membre limité à une liste n'y lit que ses gestes et ceux qui touchent ses clients (conditions, lib/admin/journal.ts),
// dossier, nombres et filtres compris.

const premierMot = (nom: string) => nom.split(/[\s@]/)[0] || nom;
/** Le nom de qui a agi, comme le dossier l'écrit ; le serveur, sans compte. */
const nomDe = (l: LigneJournal, noms: Noms) => (l.qui ? (noms.membres.get(l.qui) ?? l.courriel ?? l.qui) : TA.leServeur);
/** Le prénom de qui a agi, à droite d'une ligne. */
const acteurDe = (l: LigneJournal, noms: Noms) => (l.qui ? premierMot(nomDe(l, noms)) : TA.leServeur);
const libelle = (action: string) => TA.actionsJournal[action] ?? TJ.actionsJournal[action] ?? action;

/** Ce que le geste touche, pour son rond et la carte du dossier : un client nommé, un clone (son titulaire), sinon rien. */
type Touche = { genre: "client"; id: string; nom: string } | { genre: "clone"; titulaire: string } | null;

function touche(l: LigneJournal, noms: Noms, titulaires: Map<string, string>): Touche {
  if (l.cible?.startsWith("client:")) {
    const id = l.cible.slice(7);
    const nom = noms.clients.get(id);
    return nom ? { genre: "client", id, nom } : null;
  }
  if (l.cible?.startsWith("compte:")) {
    const t = titulaires.get(l.cible.slice(7));
    return t ? { genre: "clone", titulaire: t } : null;
  }
  return null;
}

/** Le rond d'une ligne ou de la tête du dossier : les initiales du client touché, l'icône d'un clone, sinon l'initiale de qui a agi. */
function Rond({ t, l, noms, classe }: { t: Touche; l: LigneJournal; noms: Noms; classe: string }) {
  if (t?.genre === "clone") {
    return (
      <span aria-hidden className={classe}>
        <Icone nom="utilisateur" className="kjq-rond-ic" />
      </span>
    );
  }
  return (
    <span aria-hidden className={classe}>
      {t?.genre === "client" ? initiales(t.nom) : initiale(nomDe(l, noms))}
    </span>
  );
}

/** Les filtres de l'adresse, pour la lecture : la période en jours de Zurich, les clients choisis en cibles du journal. */
function filtres(p: ParamsJournal, cibles: Map<string, string>, maintenant: Date): FiltresJournal {
  return {
    membre: p.membre ?? undefined,
    resultats: p.res.length === 1 && p.res[0] !== "expire" ? [p.res[0]] : undefined,
    depuis: p.per ? debutPeriode(p.per, maintenant) : undefined,
    // Un client choisi qui n'est plus de ceux que le membre voit ne passe pas : la liste vide ne laisse rien passer.
    cibles: p.cli.length ? p.cli.map((c) => cibles.get(c)).filter((c): c is string => !!c) : undefined,
    page: p.p,
  };
}

/** Les noms des comptes touchés et des membres partis : lus dans la table des comptes, les clones par leur titulaire opaque. */
async function nommerComptes(db: Base, a: Acces, lignes: LigneJournal[], noms: Noms, titulaires: Map<string, string>) {
  const voitComptes = peut(a, "comptes.voir");
  const aNommer = new Set<string>();
  for (const l of lignes) {
    if (l.cible?.startsWith("compte:") && voitComptes) aNommer.add(l.cible.slice(7));
    if (l.cible?.startsWith("membre:") && !noms.membres.has(l.cible.slice(7))) aNommer.add(l.cible.slice(7));
  }
  if (!aNommer.size) return;
  const ids = [...aNommer];
  const marques = ids.map(() => "?").join(", ");
  const comptes = await db.tous<{ id: string; name: string | null; email: string }>(`SELECT id, name, email FROM "user" WHERE id IN (${marques})`, ...ids);
  for (const c of comptes) {
    // Le compte d'un titulaire de clone se lit par son titulaire opaque, jamais par son nom ni son e-mail (lot C1.6).
    const nom = titulaires.get(c.id) ?? (c.name?.trim() || c.email);
    if (voitComptes) noms.comptes.set(c.id, nom);
    if (!noms.membres.has(c.id)) noms.membres.set(c.id, nom);
  }
}

/** Les deux onglets du journal, à droite du titre ; chacun repart de zéro. */
function Vues({ vue }: { vue: Vue }) {
  return (
    <nav aria-label={TA.journal} className="kjq-glisse">
      {(["equipe", "moteur"] as const).map((v) => (
        <Link key={v} href={adresseVue(v)} scroll={false} aria-current={vue === v ? "page" : undefined}>
          {TA.vuesJournal[v]}
        </Link>
      ))}
    </nav>
  );
}

export default async function PageJournal({ searchParams }: PageProps<"/admin/journal">) {
  const a = await gardePage("journal.voir");
  const p = lireParams(await searchParams);
  if (p.vue === "moteur") {
    return (
      <EcranDossiers titre={TA.journal} ouvert={p.m !== null} droite={<Vues vue="moteur" />}>
        <JournalMoteur a={a} p={p} />
      </EcranDossiers>
    );
  }
  const db = await pret();
  const maintenant = new Date();

  // Les noms des clients ne se lisent qu'avec le droit de les voir ; les clones, avec celui de voir les comptes ou les clones.
  const voitClients = peut(a, "clients.voir");
  const voitClones = peut(a, "comptes.voir") || peut(a, "clones.voir");
  const [lus, roles, membres, clones] = await Promise.all([
    voitClients ? ouRefus(atelier.clients()) : Promise.resolve(null),
    listerRoles(db),
    listerMembres(db),
    voitClones ? clonesDuJournal(db, a) : Promise.resolve([]),
  ]);
  const clients = !lus || lus instanceof RefusChamps ? [] : filtrerClients(a, lus.clients);
  const noms: Noms = {
    clients: new Map(clients.map((c) => [c.id, c.entreprise || c.id])),
    roles: new Map(roles.map((r) => [r.id, r.nom])),
    membres: new Map(membres.map((m) => [m.utilisateur, m.nom || m.courriel])),
    comptes: new Map(),
  };
  const titulaires = new Map(clones.map((c) => [c.cible.slice(7), c.titulaire]));
  // Les clients du filtre : leur nom, puis les clones par leur titulaire ; chacun mène à sa cible du journal.
  const cibles = new Map<string, string>([...clients.map((c) => [c.id, `client:${c.id}`] as const), ...clones.map((c) => [c.titulaire, c.cible] as const)]);
  const choixClients: ClientFiltre[] = [
    ...clients.map((c) => ({ cle: c.id, nom: c.entreprise || c.id, mono: false })).sort((x, y) => x.nom.localeCompare(y.nom, "fr")),
    ...clones.map((c) => ({ cle: c.titulaire, nom: c.titulaire, mono: true })),
  ];

  const texte = p.q.toLocaleLowerCase("fr");
  const recherche: RechercheJournal | undefined = texte
    ? {
        texte,
        actions: Object.entries({ ...TJ.actionsJournal, ...TA.actionsJournal }).filter(([, v]) => v.toLocaleLowerCase("fr").includes(texte)).map(([k]) => k),
        clients: clients.filter((c) => (c.entreprise ?? "").toLocaleLowerCase("fr").includes(texte)).map((c) => c.id),
      }
    : undefined;
  const f = filtres(p, cibles, maintenant);
  const [{ lignes, pages, page, total }, auteurs, choisi] = await Promise.all([
    lireJournal(db, a, f, recherche),
    auteursDuJournal(db, a),
    p.g ? lireGeste(db, a, p.g) : Promise.resolve(undefined),
  ]);
  const jours = [...new Set(lignes.map((l) => jourDeZurich(l.quand)))];
  const [nombres] = await Promise.all([nombresParJour(db, a, f, recherche, jours), nommerComptes(db, a, choisi ? [...lignes, choisi] : lignes, noms, titulaires)]);

  const ouvert = choisi !== undefined;
  const montre = choisi ?? lignes[0];
  const ici = { ...p, p: page };
  const sans = { ...ici, g: null };
  const agents = new Map(clients.map((c) => [c.id, c.nom_agent ?? c.id]));
  const pilule = [{ id: null as string | null, nom: TA.tous }, ...auteurs.map((x) => ({ id: x.id as string | null, nom: premierMot(noms.membres.get(x.id) ?? x.nom) }))];

  // Les gestes de la page, par jour de Zurich, chacun avec le nombre du jour sur toute la sélection.
  const groupes: { jour: string; titre: string; lignes: LigneJournal[] }[] = [];
  for (const l of lignes) {
    const j = jourDeZurich(l.quand);
    const dernier = groupes.at(-1);
    if (dernier?.jour === j) dernier.lignes.push(l);
    else groupes.push({ jour: j, titre: titreJour(l.quand, maintenant), lignes: [l] });
  }

  return (
    <EcranDossiers titre={TA.journal} ouvert={ouvert} droite={<Vues vue="equipe" />}>
      <section aria-label={TA.journal} className={"ko-maitre @max-[1000px]:w-full @max-[1000px]:flex-1 " + (ouvert ? "@max-[1000px]:hidden" : "")}>
        <div className="kj-outils">
          <OutilsJournal p={sans} clients={choixClients} />
          {pilule.length > 2 && (
            <nav aria-label={TA.quiAgit} className="kjq-glisse">
              {pilule.map((x) => (
                <Link key={x.id ?? ""} href={adresseJournal({ ...sans, membre: x.id, p: 1 })} scroll={false} aria-current={p.membre === x.id ? "page" : undefined}>
                  {x.nom}
                </Link>
              ))}
            </nav>
          )}
          {lus instanceof RefusChamps && <Bandeau>{lus.message}</Bandeau>}
        </div>
        <div className="ko-lignes">
          {groupes.map((j) => (
            <Fragment key={j.jour}>
              <span className="kj-groupe">
                {j.titre}
                <span className="kj-gn">{TA.nombre(nombres.get(j.jour) ?? j.lignes.length)}</span>
              </span>
              {j.lignes.map((l) => {
                const r = issue(l.resultat);
                return (
                  <LienIntention
                    key={l.id}
                    href={adresseJournal({ ...ici, g: l.id })}
                    scroll={false}
                    aria-current={choisi?.id === l.id ? "page" : undefined}
                    data-defaut={!ouvert && montre?.id === l.id ? "" : undefined}
                    className="kj-l"
                  >
                    <Rond t={touche(l, noms, titulaires)} l={l} noms={noms} classe="kjq-ini" />
                    <span className="kj-t">
                      <b>{libelle(l.action)}</b>
                      {r.genre !== "ok" && (
                        <span className="etat-plein etat-panne kjq-etat">
                          <Icone nom="interdit" className="size-3" />
                          {r.texte}
                        </span>
                      )}
                    </span>
                    <span className="kj-fin">
                      <span className="kj-qui">{acteurDe(l, noms)}</span>
                      <span className="kj-heure">{heure(l.quand)}</span>
                    </span>
                  </LienIntention>
                );
              })}
            </Fragment>
          ))}
          {total === 0 && <div className="ko-vide">{p.q || p.membre || nombreDeFiltres(p) ? TA.aucunGesteTrouve : TA.videJournal}</div>}
        </div>
        {pages > 1 && (
          <div className="kj-pages">
            <BarrePages page={page} pages={pages} precedente={adresseJournal({ ...sans, p: page - 1 })} suivante={adresseJournal({ ...sans, p: page + 1 })} />
          </div>
        )}
      </section>
      <PlaceDossier ouvert={ouvert} carte>
        {montre && (
          <DossierGeste
            l={montre}
            t={touche(montre, noms, titulaires)}
            noms={noms}
            agents={agents}
            voitClients={voitClients}
            voitClones={peut(a, "clones.voir")}
            niveau={ouvert ? "h1" : "h2"}
            retour={adresseJournal(sans)}
            maintenant={maintenant}
          />
        )}
      </PlaceDossier>
    </EcranDossiers>
  );
}

function DossierGeste({ l, t, noms, agents, voitClients, voitClones, niveau, retour, maintenant }: {
  l: LigneJournal;
  t: Touche;
  noms: Noms;
  agents: Map<string, string>;
  voitClients: boolean;
  voitClones: boolean;
  niveau: "h1" | "h2";
  retour: string;
  maintenant: Date;
}) {
  const r = issue(l.resultat);
  const quoi = libelle(l.action);
  const Titre = niveau;
  const detail = lignesDetail(l.detail);
  // La carte du client ou du clone touché, qui mène à sa fiche : seulement pour qui peut l'ouvrir.
  const carte =
    t?.genre === "client" && voitClients
      ? { href: `/admin/entreprises/${encodeURIComponent(t.id)}`, rond: <span aria-hidden className="kjq-ini kjq-ini-lien">{initiales(t.nom)}</span>, nom: t.nom, mono: false, sous: agents.get(t.id) ?? "" }
      : t?.genre === "clone" && voitClones
        ? {
            href: `/admin/clones?id=${encodeURIComponent(t.titulaire)}`,
            rond: (
              <span aria-hidden className="kjq-ini kjq-ini-lien">
                <Icone nom="utilisateur" className="kjq-rond-ic" />
              </span>
            ),
            nom: t.titulaire,
            mono: true,
            sous: "",
          }
        : null;
  return (
    <article aria-label={quoi} className="ko-detail kj-dossier">
      <Link href={retour} scroll={false} className="kjq-retour">
        <Icone nom="gauche" />
        {TA.retourJournal}
      </Link>
      <header className="kjq-dtete">
        <Rond t={t} l={l} noms={noms} classe="kjq-ini kjq-ini-grand" />
        <div className="kjq-dtxt">
          <Titre>{quoi}</Titre>
          <span>{TA.parQui(nomDe(l, noms), quandRelatif(l.quand, maintenant))}</span>
        </div>
      </header>
      <div className="kjq-dcorps">
        <div key={l.id} className="kjq-pile ko-entre">
          {carte && (
            <Link href={carte.href} className="kj-lien">
              {carte.rond}
              <span className="kj-ltxt">
                <b className={carte.mono ? "kjq-mono" : undefined}>{carte.nom}</b>
                {carte.sous && <span>{carte.sous}</span>}
              </span>
              <Icone nom="droite" />
            </Link>
          )}
          {r.genre !== "ok" && (
            <div className="kjq-panneau">
              <div className="kjq-kv">
                <span>{TA.resultat}</span>
                <b>
                  <span className="etat-plein etat-panne kjq-etat">
                    <Icone nom="interdit" className="size-3.5" />
                    {r.texte}
                  </span>
                </b>
                {r.raison && (
                  <>
                    <span>{TA.raison}</span>
                    <b>{r.raison}</b>
                  </>
                )}
              </div>
            </div>
          )}
          {detail.length > 0 && (
            <div className="kjq-panneau">
              <span className="kjq-et">{TA.detail}</span>
              <div className="kjq-kv">
                {detail.map((x, i) => (
                  <Fragment key={i}>
                    <span>{x.cle}</span>
                    <b>{x.valeur}</b>
                  </Fragment>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}

export const instant = false;
