import Link from "next/link";
import { Fragment } from "react";
import { Bandeau } from "@/components/admin/erreurs";
import { Bloc, CleValeur, Dossier, GROUPE, LigneDossier, ListeDossiers, PlaceDossier, Visage } from "@/components/admin/dossiers";
import { Icone } from "@/components/admin/icones";
import { initiale } from "@/components/console/avatar";
import { filtrerClients, peut } from "@/lib/admin/acces";
import { atelier, ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { gardePage } from "@/lib/admin/garde";
import { auteursDuJournal, LIGNES_PAR_PAGE, lireGeste, lireGestes, type LigneJournal } from "@/lib/admin/journal";
import { heure, issue, lignesDetail, parJour, quandRelatif, surQuoi, type Noms } from "@/lib/admin/journal-vue";
import { listerMembres } from "@/lib/admin/membres";
import { listerRoles } from "@/lib/admin/roles";
import { TA } from "@/lib/admin/textes";
import { pret } from "@/lib/base";
import { RechercheJournal } from "./recherche";
import { MarquePagePleine } from "@/components/admin/rail-dossiers";

// Le journal en Dossiers (toile Console MEGGA, C-Journal, lot D4) : chaque geste de l'équipe en ligne, rangé par jour, et
// son dossier (qui, quand, le résultat, le client touché, le détail). La recherche, le membre de la pilule, « Plus
// anciens » (?n=) et le geste ouvert (?g=) passent par l'adresse. Un membre limité à une liste n'y lit que ses gestes et ceux
// qui touchent ses clients (conditions, lib/admin/journal.ts), dossier compris. Sur un grand cadre, le plus récent s'ouvre
// d'office à côté de la liste ; sur un petit, la liste seule, puis le geste choisi avec son retour.

type Parametres = { membre: string | null; q: string; n: number; g: number | null };
/** « Plus anciens » s'arrête là (40 fois 50 gestes) : au-delà, l'adresse resterait la même. */
const PAGES_MAX = 40;

function lire(p: Record<string, string | string[] | undefined>): Parametres {
  const un = (cle: string) => {
    const v = p[cle];
    return (Array.isArray(v) ? v[0] : v)?.trim() || null;
  };
  const n = Number(un("n"));
  const g = Number(un("g"));
  return {
    membre: un("membre"),
    q: (un("q") ?? "").slice(0, 100),
    n: Number.isSafeInteger(n) && n >= 1 ? Math.min(n, PAGES_MAX) : 1,
    g: Number.isSafeInteger(g) && g >= 1 ? g : null,
  };
}

/** L'adresse du journal ; ce qui vaut sa valeur de départ ne s'écrit pas. */
function adresse(p: Parametres): string {
  const q = new URLSearchParams();
  if (p.membre) q.set("membre", p.membre);
  if (p.q) q.set("q", p.q);
  if (p.n > 1) q.set("n", String(p.n));
  if (p.g) q.set("g", String(p.g));
  const s = q.toString();
  return "/admin/journal" + (s ? "?" + s : "");
}

const premierMot = (nom: string) => nom.split(/[\s@]/)[0] || nom;
/** Le nom de qui a agi, comme la liste et le dossier l'écrivent ; le serveur, sans compte. */
const nomDe = (l: LigneJournal, noms: Noms) => (l.qui ? (noms.membres.get(l.qui) ?? l.courriel ?? l.qui) : TA.leServeur);

export default async function PageJournal({ searchParams }: PageProps<"/admin/journal">) {
  const a = await gardePage("journal.voir");
  const p = lire(await searchParams);
  const db = await pret();
  const maintenant = new Date();

  // Les noms des clients et des comptes ne se lisent qu'avec le droit de les voir ; sinon, leur identifiant, comme avant.
  const voitClients = peut(a, "clients.voir");
  const [lus, roles, membres] = await Promise.all([
    voitClients ? ouRefus(atelier.clients()) : Promise.resolve(null),
    listerRoles(db),
    listerMembres(db),
  ]);
  const clients = !lus || lus instanceof RefusChamps ? [] : filtrerClients(a, lus.clients);
  const noms: Noms = {
    clients: new Map(clients.map((c) => [c.id, c.entreprise || c.id])),
    roles: new Map(roles.map((r) => [r.id, r.nom])),
    membres: new Map(membres.map((m) => [m.utilisateur, m.nom || m.courriel])),
    comptes: new Map(),
  };
  const texte = p.q.toLocaleLowerCase("fr");
  const recherche = texte
    ? {
        texte,
        actions: Object.entries(TA.actionsJournal).filter(([, v]) => v.toLocaleLowerCase("fr").includes(texte)).map(([k]) => k),
        clients: clients.filter((c) => (c.entreprise ?? "").toLocaleLowerCase("fr").includes(texte)).map((c) => c.id),
      }
    : undefined;
  const [{ lignes, encore }, auteurs, choisi] = await Promise.all([
    lireGestes(db, a, { membre: p.membre ?? undefined, recherche, combien: p.n * LIGNES_PAR_PAGE }),
    auteursDuJournal(db, a),
    p.g ? lireGeste(db, a, p.g) : Promise.resolve(undefined),
  ]);

  // Les comptes touchés (avec comptes.voir) et les membres partis depuis : leur nom, lu dans la table des comptes.
  const aNommer = new Set<string>();
  for (const l of choisi ? [...lignes, choisi] : lignes) {
    if (l.cible?.startsWith("compte:") && peut(a, "comptes.voir")) aNommer.add(l.cible.slice(7));
    if (l.cible?.startsWith("membre:") && !noms.membres.has(l.cible.slice(7))) aNommer.add(l.cible.slice(7));
  }
  if (aNommer.size) {
    const ids = [...aNommer];
    const marques = ids.map(() => "?").join(", ");
    const [comptes, clones] = await Promise.all([
      db.tous<{ id: string; name: string | null; email: string }>(`SELECT id, name, email FROM "user" WHERE id IN (${marques})`, ...ids),
      // Le compte d'un titulaire de clone se lit par son titulaire opaque, jamais par son nom ni son e-mail (lot C1.6), comme
      // dans la fiche de son clone où ses gestes se font (lot D5).
      db.tous<{ utilisateur: string; titulaire: string }>(`SELECT utilisateur, titulaire FROM clone_compte WHERE utilisateur IN (${marques})`, ...ids),
    ]);
    const titulaires = new Map(clones.map((c) => [c.utilisateur, c.titulaire]));
    // Le nom d'un compte touché, seulement avec comptes.voir (celui d'un membre parti ne doit pas nommer un compte).
    const voitComptes = peut(a, "comptes.voir");
    for (const c of comptes) {
      const nom = titulaires.get(c.id) ?? (c.name?.trim() || c.email);
      if (voitComptes) noms.comptes.set(c.id, nom);
      if (!noms.membres.has(c.id)) noms.membres.set(c.id, nom);
    }
  }

  const ouvert = choisi !== undefined;
  const montre = choisi ?? lignes[0];
  const sans = { ...p, g: null };

  const agents = new Map(clients.map((c) => [c.id, c.nom_agent ?? c.id]));
  const pilule = [{ id: null as string | null, nom: TA.tous }, ...auteurs.map((x) => ({ id: x.id as string | null, nom: premierMot(noms.membres.get(x.id) ?? x.nom) }))];

  return (
    <div className="flex h-full min-h-0 w-full">
      <ListeDossiers
        titre={TA.journal}
        niveau={ouvert ? "h2" : "h1"}
        ouvert={ouvert}
        haut={
          <>
            <RechercheJournal key={p.membre ?? ""} q={p.q} membre={p.membre} />
            {pilule.length > 2 && (
              <nav aria-label={TA.quiAgit} className="mx-1 flex max-w-full flex-none gap-1 overflow-x-auto rounded-[22px] bg-carte p-1 [scrollbar-width:none]">
                {pilule.map((x) => (
                  <Link
                    key={x.id ?? ""}
                    href={adresse({ ...sans, membre: x.id, n: 1 })}
                    scroll={false}
                    aria-current={p.membre === x.id ? "page" : undefined}
                    className="flex h-9 flex-1 items-center justify-center rounded-full px-3.5 text-[14px] font-[500] whitespace-nowrap text-muted-ink transition-colors hover:text-ink aria-[current=page]:bg-bleu aria-[current=page]:text-on-bleu"
                  >
                    {x.nom}
                  </Link>
                ))}
              </nav>
            )}
            {lus instanceof RefusChamps && <Bandeau>{lus.message}</Bandeau>}
          </>
        }
      >
        {parJour(lignes, maintenant).map((j) => (
          <Fragment key={j.jour}>
            <span className={GROUPE}>{j.jour}</span>
            {j.lignes.map((l) => {
              const r = issue(l.resultat);
              const sur = surQuoi(l, noms);
              return (
                <LigneDossier
                  key={l.id}
                  href={adresse({ ...p, g: l.id })}
                  actif={choisi?.id === l.id}
                  parDefaut={!ouvert && montre?.id === l.id}
                  gauche={<Visage nom={nomDe(l, noms)} image={l.image} />}
                  nom={TA.actionsJournal[l.action] ?? l.action}
                  sous={r.genre === "ok" ? sur : `${r.texte}${sur ? ", " + sur : ""}`}
                  sousClasse={r.genre === "refuse" ? "text-warn" : r.genre === "erreur" ? "text-rouge" : "text-muted-ink"}
                  droite={heure(l.quand)}
                />
              );
            })}
          </Fragment>
        ))}
        {lignes.length === 0 && <p className="m-0 px-3 py-2 text-[14px] text-faint">{p.q || p.membre ? TA.aucunGesteTrouve : TA.videJournal}</p>}
        {encore && p.n < PAGES_MAX && (
          <Link href={adresse({ ...sans, n: p.n + 1 })} scroll={false} className="mx-auto mt-2 flex h-9 flex-none items-center rounded-full bg-carte px-4 text-[13px] font-[500] text-ink hover:bg-champ">
            {TA.plusAnciens}
          </Link>
        )}
      </ListeDossiers>
      <PlaceDossier ouvert={ouvert}>{montre && <DossierGeste l={montre} noms={noms} agents={agents} niveau={ouvert ? "h1" : "h2"} retour={adresse(sans)} maintenant={maintenant} />}</PlaceDossier>
      <MarquePagePleine />
    </div>
  );
}

function DossierGeste({ l, noms, agents, niveau, retour, maintenant }: { l: LigneJournal; noms: Noms; agents: Map<string, string>; niveau: "h1" | "h2"; retour: string; maintenant: Date }) {
  const r = issue(l.resultat);
  const nom = nomDe(l, noms);
  // Le client touché, en carte qui mène à son dossier : seulement pour qui voit les clients (son nom est alors connu).
  const client = l.cible?.startsWith("client:") && noms.clients.has(l.cible.slice(7)) ? l.cible.slice(7) : null;
  const detail = lignesDetail(l.detail);
  return (
    <Dossier
      retour={retour}
      retourTexte={TA.retourJournal}
      visuel={<Visage nom={nom} image={l.image} grand />}
      nom={TA.actionsJournal[l.action] ?? l.action}
      sous={TA.parQui(nom, quandRelatif(l.quand, maintenant))}
      niveau={niveau}
    >
      {client && (
        <Link href={`/admin/entreprises/${encodeURIComponent(client)}`} className="flex items-center gap-3.5 rounded-2xl bg-bg px-3.5 py-3 text-ink transition-colors hover:bg-champ">
          <span aria-hidden className="grid size-11 flex-none place-items-center rounded-full bg-ink text-[16px] font-[600] text-bg">{initiale(noms.clients.get(client) ?? client)}</span>
          <span className="flex min-w-0 flex-1 flex-col">
            <b className="truncate text-[15px] leading-[22px] font-[500]">{noms.clients.get(client) ?? client}</b>
            <span className="truncate text-[13px] text-muted-ink">{agents.get(client) ?? client}</span>
          </span>
          <Icone nom="droite" className="size-[18px] text-faint" />
        </Link>
      )}
      <Bloc>
        <CleValeur cle={TA.resultat}>
          <span className={r.genre === "ok" ? "text-ok" : r.genre === "refuse" ? "text-warn" : "text-rouge"}>{r.texte}</span>
        </CleValeur>
        {r.raison && <CleValeur cle={TA.raison}>{r.raison}</CleValeur>}
      </Bloc>
      {detail.length > 0 && (
        <Bloc>
          <span className="text-[13px] font-[500] text-muted-ink">{TA.detail}</span>
          {detail.map((x, i) => (
            <CleValeur key={i} cle={x.cle}>{x.valeur}</CleValeur>
          ))}
        </Bloc>
      )}
    </Dossier>
  );
}

export const instant = false;
