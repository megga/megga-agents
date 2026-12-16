import Link from "next/link";
import { Fragment } from "react";
import { PlaceDossier } from "@/components/admin/dossiers";
import { Bandeau } from "@/components/admin/erreurs";
import { Icone, type NomIcone } from "@/components/admin/icones";
import { LienIntention } from "@/components/admin/lien-en-route";
import { BarrePages } from "@/components/admin/pieces";
import { RefusMeta } from "@/components/admin/refus-meta";
import { filtrerClients, peut, type Acces } from "@/lib/admin/acces";
import { atelier, ouRefus, RefusChamps, type JournalMoteur as JournalMoteurLu, type LigneMoteur } from "@/lib/admin/atelier";
import { debutPeriode, jourDeZurich } from "@/lib/admin/journal";
import { heure, quandRelatif, titreJour } from "@/lib/admin/journal-vue";
import { listerMembres } from "@/lib/admin/membres";
import { lireMoteur } from "@/lib/admin/moteur";
import { causeEnvoi, detailMoteur, etatMoteur, libelleMoteur, nomTouche, sousMoteur } from "@/lib/admin/moteur-vue";
import { TA } from "@/lib/admin/textes";
import { pret } from "@/lib/base";
import { adresseJournal, GENRES, initiales, type ParamsJournal } from "./adresse";
import { OutilsJournal } from "./recherche";

// L'onglet Moteur du journal (toile Console MEGGA, Journal.dc.html, vue Moteur ; pièces J-Moteur, J-Envoi) : les événements
// du moteur de toutes les entreprises (le pilotage des installations, les gestes sur la base, les envois refusés par Meta),
// lus dans l'atelier (lib/admin/moteur.ts) par pages de 50, rangés par jour de Zurich avec le nombre du jour sur toute la
// sélection. La pilule Quoi (Tous, Installations, Base, Envois), les Filtres (Résultat, Période, Entreprise) et la recherche
// passent par l'adresse. L'atelier ne cherche pas dans le texte : la recherche porte sur le nom des entreprises. Le dossier :
// l'entreprise, le résultat et sa raison, pour un envoi la même explication du code que la fiche, puis le Détail.

const ICONES: Record<LigneMoteur["genre"], NomIcone> = { installations: "serveur", base: "base", envois: "envoyer" };

/** Le rond d'une ligne : les initiales de l'entreprise, sinon l'icône de ce qui a bougé (l'atelier, un client inconnu). */
function Rond({ l, noms, classe }: { l: LigneMoteur; noms: ReadonlyMap<string, string>; classe: string }) {
  const nom = noms.get(l.client);
  return (
    <span aria-hidden className={classe}>
      {nom ? initiales(nom) : <Icone nom={ICONES[l.genre]} className="kjq-rond-ic" />}
    </span>
  );
}

function Badge({ l, taille }: { l: LigneMoteur; taille: string }) {
  const e = etatMoteur(l.resultat);
  if (!e) return null;
  return (
    <span className={"etat-plein kjq-etat " + e.classe}>
      <Icone nom={e.icone} className={taille} />
      {e.texte}
    </span>
  );
}

export async function JournalMoteur({ a, p }: { a: Acces; p: ParamsJournal }) {
  const maintenant = new Date();
  const voitClients = peut(a, "clients.voir");
  const [lus, membres] = await Promise.all([voitClients ? ouRefus(atelier.clients()) : Promise.resolve(null), pret().then(listerMembres)]);
  const clients = !lus || lus instanceof RefusChamps ? [] : filtrerClients(a, lus.clients);
  const noms = new Map(clients.map((c) => [c.id, c.entreprise || c.id]));
  const agents = new Map(clients.map((c) => [c.id, c.nom_agent ?? ""]));
  const nomsMembres = new Map(membres.map((m) => [m.utilisateur, m.nom || m.courriel]));

  // La recherche : les entreprises dont le nom contient le texte ; avec des entreprises choisies, celles des deux.
  const texte = p.q.toLocaleLowerCase("fr");
  const cherchees = texte ? clients.filter((c) => (c.entreprise || c.id).toLocaleLowerCase("fr").includes(texte)).map((c) => c.id) : null;
  // Un clone choisi dans Équipe (t_…) n'a pas d'événement du moteur : il ne part pas à l'atelier, qui le refuserait (400).
  const choisies = p.cli.length ? p.cli.filter((c) => /^(:[a-z]{2,20}|[a-z0-9][a-z0-9-]{1,62})$/.test(c)) : null;
  const entreprises = cherchees && choisies ? choisies.filter((c) => cherchees.includes(c)) : (cherchees ?? choisies ?? undefined);

  const lu = await ouRefus(
    lireMoteur(a, {
      page: p.p,
      resultats: p.res.length ? p.res : undefined,
      genres: p.quoi ? [p.quoi] : undefined,
      depuis: p.per ? debutPeriode(p.per, maintenant) : undefined,
      clients: entreprises,
    }),
  );
  const refus = lu instanceof RefusChamps ? lu : null;
  const vide: JournalMoteurLu = { lignes: [], page: 1, pages: 1, total: 0, par_page: 50, jours: {}, incomplet: [] };
  const { lignes, page, pages, total, jours, incomplet } = lu instanceof RefusChamps ? vide : lu;

  const choisi = p.m ? lignes.find((l) => l.id === p.m) : undefined;
  const ouvert = choisi !== undefined;
  const montre = choisi ?? lignes[0];
  const ici = { ...p, p: page };
  const sans = { ...ici, m: null };

  const groupes: { jour: string; titre: string; lignes: LigneMoteur[] }[] = [];
  for (const l of lignes) {
    const j = jourDeZurich(l.quand);
    const dernier = groupes.at(-1);
    if (dernier?.jour === j) dernier.lignes.push(l);
    else groupes.push({ jour: j, titre: titreJour(l.quand, maintenant), lignes: [l] });
  }
  const pilule = [{ id: null, nom: TA.tous }, ...GENRES.map((g) => ({ id: g, nom: TA.genresMoteur[g] }))];
  const choix = clients.map((c) => ({ cle: c.id, nom: c.entreprise || c.id, mono: false })).sort((x, y) => x.nom.localeCompare(y.nom, "fr"));

  return (
    <>
      <section aria-label={TA.journal} className={"ko-maitre @max-[1000px]:w-full @max-[1000px]:flex-1 " + (ouvert ? "@max-[1000px]:hidden" : "")}>
        <div className="kj-outils">
          <OutilsJournal p={sans} clients={choix} moteur />
          <nav aria-label={TA.quoi} className="kjq-glisse">
            {pilule.map((x) => (
              <Link key={x.id ?? ""} href={adresseJournal({ ...sans, quoi: x.id, p: 1 })} scroll={false} aria-current={p.quoi === x.id ? "page" : undefined}>
                {x.nom}
              </Link>
            ))}
          </nav>
          {lus instanceof RefusChamps && <Bandeau>{lus.message}</Bandeau>}
          {refus && <Bandeau>{refus.message}</Bandeau>}
          {incomplet.length > 0 && <Bandeau etat="warn">{TA.moteurIncomplet}</Bandeau>}
        </div>
        <div className="ko-lignes">
          {groupes.map((j) => (
            <Fragment key={j.jour}>
              <span className="kj-groupe">
                {j.titre}
                <span className="kj-gn">{TA.nombre(jours[j.jour] ?? j.lignes.length)}</span>
              </span>
              {j.lignes.map((l) => (
                <LienIntention
                  key={l.id}
                  href={adresseJournal({ ...ici, m: l.id })}
                  scroll={false}
                  aria-current={choisi?.id === l.id ? "page" : undefined}
                  data-defaut={!ouvert && montre?.id === l.id ? "" : undefined}
                  className="kj-l"
                >
                  <Rond l={l} noms={noms} classe="kjq-ini" />
                  <span className="kj-t">
                    <b>{libelleMoteur(l)}</b>
                    {l.genre !== "envois" && <Badge l={l} taille="size-3" />}
                    <span className="kj-sous">{sousMoteur(l, noms)}</span>
                  </span>
                  <span className="kj-fin">
                    <span className="kj-heure">{heure(l.quand)}</span>
                  </span>
                </LienIntention>
              ))}
            </Fragment>
          ))}
          {total === 0 && !refus && <div className="ko-vide">{TA.aucunGesteTrouve}</div>}
        </div>
        {pages > 1 && (
          <div className="kj-pages">
            <BarrePages page={page} pages={pages} precedente={adresseJournal({ ...sans, p: page - 1 })} suivante={adresseJournal({ ...sans, p: page + 1 })} />
          </div>
        )}
      </section>
      <PlaceDossier ouvert={ouvert} carte>
        {montre && (
          <DossierMoteur
            l={montre}
            noms={noms}
            agents={agents}
            membres={nomsMembres}
            voitClients={voitClients}
            niveau={ouvert ? "h1" : "h2"}
            retour={adresseJournal(sans)}
            maintenant={maintenant}
          />
        )}
      </PlaceDossier>
    </>
  );
}

function DossierMoteur({ l, noms, agents, membres, voitClients, niveau, retour, maintenant }: {
  l: LigneMoteur;
  noms: ReadonlyMap<string, string>;
  agents: ReadonlyMap<string, string>;
  membres: ReadonlyMap<string, string>;
  voitClients: boolean;
  niveau: "h1" | "h2";
  retour: string;
  maintenant: Date;
}) {
  const quoi = libelleMoteur(l);
  const Titre = niveau;
  const cause = causeEnvoi(l);
  const detail = detailMoteur(l, membres, maintenant);
  const nom = noms.get(l.client);
  return (
    <article aria-label={quoi} className="ko-detail kj-dossier">
      <Link href={retour} scroll={false} className="kjq-retour">
        <Icone nom="gauche" />
        {TA.retourJournal}
      </Link>
      <header className="kjq-dtete">
        <Rond l={l} noms={noms} classe="kjq-ini kjq-ini-grand" />
        <div className="kjq-dtxt">
          <Titre>{quoi}</Titre>
          <span>{TA.parQui(TA.genreMoteurSeul[l.genre], quandRelatif(l.quand, maintenant))}</span>
        </div>
      </header>
      <div className="kjq-dcorps">
        <div key={l.id} className="kjq-pile ko-entre">
          {nom && voitClients ? (
            <Link href={`/admin/entreprises/${encodeURIComponent(l.client)}`} className="kj-lien">
              <span aria-hidden className="kjq-ini kjq-ini-lien">{initiales(nom)}</span>
              <span className="kj-ltxt">
                <b>{nom}</b>
                {agents.get(l.client) && <span>{agents.get(l.client)}</span>}
              </span>
              <Icone nom="droite" />
            </Link>
          ) : (
            <div className="kj-lien kj-lien-fixe">
              <Rond l={l} noms={noms} classe="kjq-ini kjq-ini-lien" />
              <span className="kj-ltxt">
                <b className={nom || l.client === ":atelier" ? undefined : "kjq-mono"}>{nomTouche(l.client, noms)}</b>
              </span>
            </div>
          )}
          {l.resultat !== "ok" && !cause && (
            <div className="kjq-panneau">
              <div className="kjq-kv">
                <span>{TA.resultat}</span>
                <b>
                  <Badge l={l} taille="size-3.5" />
                </b>
                {l.raison && (
                  <>
                    <span>{TA.raison}</span>
                    <b>{l.raison}</b>
                  </>
                )}
              </div>
            </div>
          )}
          {cause && (
            <div className="kjq-panneau">
              <RefusMeta cause={cause} seul />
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
