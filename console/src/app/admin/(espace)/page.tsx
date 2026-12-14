import Link from "next/link";
import { Bandeau } from "@/components/admin/erreurs";
import { Onglets } from "@/components/admin/onglets";
import { BOUTON2, TetePage } from "@/components/admin/pieces";
import { MarquePagePleine } from "@/components/admin/rail-dossiers";
import { peut, voitReglesAlertes, type Acces } from "@/lib/admin/acces";
import { atelier, ouRefus, RefusChamps, type Jours } from "@/lib/admin/atelier";
import { clonesBranches, totauxClones, type Totaux } from "@/lib/admin/clones";
import { drapeau } from "@/lib/admin/drapeaux";
import { gardePage } from "@/lib/admin/garde";
import { vueMonde } from "@/lib/admin/monde";
import { nomPays } from "@/lib/admin/pays";
import { agregerReleves, completer } from "@/lib/admin/releves";
import { santeEntreprises, type Gravite } from "@/lib/admin/sante";
import { TA } from "@/lib/admin/textes";
import { TCA } from "@/lib/admin/textes-clones";
import { TV } from "@/lib/admin/textes-vue";
import { bento, personnesAvant, variation } from "@/lib/admin/vue";
import { Refus } from "@/lib/agents";
import { Barres, Carte, Courbe, Gros, Ligne, Variation } from "./_vue/pieces-vue";
import { ListeToutVoir, type LigneToutVoir } from "./_vue/tout-voir";

// La Vue d'ensemble (toile Console MEGGA, Vue.dc.html, 06.12.2026) : l'activité et la santé de la période, jamais l'argent
// (Argent). Entreprises ou Clones, jamais les deux mêlés. Côté entreprises (clients.voir), tout vient du relevé chiffré (une
// lecture pour tous les clients, aucun conteneur réveillé), borné au périmètre du membre ; la santé est celle de la page
// Santé (santeEntreprises), au moment présent. Côté clones (clones.voir), la porte ne donne que des totaux : les personnes
// actives (du jour, des 7 jours) et les pays ; le reste n'y est pas. « Tout voir » (?voir=outils ou pays) ouvre la liste
// entière, avec sa recherche. Le relevé compte par jour : les barres sont des jours, jamais des heures.

type Qui = "entreprises" | "clones";
type Voir = "outils" | "pays" | null;
type Etat = { qui: Qui; jours: Jours; voir: Voir };

/** L'adresse de la vue ; ce qui vaut sa valeur de départ (Entreprises, 30 jours) ne s'écrit pas. */
function adresse(e: Etat): string {
  const q = new URLSearchParams();
  if (e.qui === "clones") q.set("qui", "clones");
  if (e.jours !== 30) q.set("jours", String(e.jours));
  if (e.voir) q.set("voir", e.voir);
  const s = q.toString();
  return "/admin" + (s ? "?" + s : "");
}

const un = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const PERIODES: Record<Jours, string> = { 1: TV.aujourdhui, 7: TA.periode7j, 30: TA.periode30j };
/** L'ordre et la couleur des états de la carte Santé (toile) ; leurs mots sont ceux de la Vue d'avant (TA.etatsVue). */
const ETATS: { gravite: Gravite; texte: (n: number) => string }[] = [
  { gravite: "panne", texte: TA.etatsVue.panne },
  { gravite: "souci", texte: TA.etatsVue.soucis },
  { gravite: "ecart", texte: TA.etatsVue.ecart },
  { gravite: "silence", texte: TA.etatsVue.silencieux },
];
/** La porte tait les pays de moins de 5 titulaires sous « autres » (clone/src/porte/admin.ts). */
const nomPaysClones = (code: string) => (code === "autres" ? TV.autres : nomPays(code));

export default async function VueEnsemble({ searchParams }: PageProps<"/admin">) {
  const a = await gardePage();
  const moteur = peut(a, "clients.voir");
  const clones = peut(a, "clones.voir");
  const p = await searchParams;
  if (!moteur && !clones) {
    return (
      <div className="ko-ecran kv">
        <MarquePagePleine />
        <TetePage titre={TA.vueEnsemble} />
      </div>
    );
  }
  const qui: Qui = !moteur || (clones && un(p.qui) === "clones") ? "clones" : "entreprises";
  const brut = Number(un(p.jours));
  // Les clones n'ont que le jour et les 7 jours (la porte, totaux) : 30 jours y revient à 7.
  const jours: Jours = brut === 1 || brut === 7 ? brut : qui === "clones" ? 7 : 30;
  const v = un(p.voir);
  const e: Etat = { qui, jours, voir: v === "outils" || v === "pays" ? v : null };
  if (qui === "clones") return <VueClones e={e} entreprises={moteur} />;
  return <VueEntreprises e={e} a={a} clones={clones} />;
}

/** La tête de la vue : le titre, Entreprises ou Clones (pour qui voit les deux), la période. */
function Tete({ e, deux, periodes }: { e: Etat; deux: boolean; periodes: Jours[] }) {
  const vers = (x: Partial<Etat>) => adresse({ ...e, voir: null, ...x });
  return (
    <TetePage titre={TA.vueEnsemble}>
      {deux && (
        <Onglets
          nom={TV.qui}
          actif={vers({})}
          onglets={[
            { href: vers({ qui: "entreprises" }), texte: TA.entreprises },
            { href: vers({ qui: "clones", jours: e.jours === 30 ? 7 : e.jours }), texte: TA.clones },
          ]}
        />
      )}
      <Onglets nom={TV.periode} actif={vers({})} onglets={periodes.map((j) => ({ href: vers({ jours: j }), texte: PERIODES[j] }))} />
    </TetePage>
  );
}

/** « Tout voir » : la liste entière, sous sa tête (le nombre, le mot) et le retour à la vue. */
function ToutVoir({ e, titre, mot, chercher, colonne, unite, lignes }: {
  e: Etat;
  titre: string;
  mot: string;
  chercher: string;
  colonne: string;
  unite: string;
  lignes: LigneToutVoir[];
}) {
  return (
    <section className="ko-ecran kv" aria-label={titre}>
      <MarquePagePleine />
      <TetePage titre={mot} nombre={lignes.length}>
        <Link href={adresse({ ...e, voir: null })} className={BOUTON2}>
          {TV.retourVue}
        </Link>
      </TetePage>
      <ListeToutVoir titre={titre} chercher={chercher} colonne={colonne} unite={unite} lignes={lignes} />
    </section>
  );
}

function toutVoirPays(e: Etat, lignes: LigneToutVoir[]) {
  return <ToutVoir e={e} titre={TV.paysDesClients} mot={TV.pays} chercher={TV.chercherPays} colonne={TV.pays} unite={TV.clients} lignes={lignes} />;
}

async function VueEntreprises({ e, a, clones }: { e: Etat; a: Acces; clones: boolean }) {
  const { jours } = e;
  const regles = voitReglesAlertes(a);
  // Le relevé de la période, celui du jour (la santé, au moment présent), celui de deux périodes (la variation des
  // personnes), la liste des clients et l'état des alertes envoyées partent ensemble ; chacun garde son refus.
  const [r, rJour, rDouble, liste, alertes] = await Promise.all([
    ouRefus(atelier.releves(jours)),
    jours === 1 ? null : ouRefus(atelier.releves(1)),
    e.voir ? null : ouRefus(atelier.releves((jours * 2) as 2 | 14 | 60)),
    ouRefus(atelier.clients()),
    regles && !e.voir ? ouRefus(atelier.alertesEnvoyees()) : null,
  ]);
  const illisible = liste instanceof RefusChamps;
  const clientsAtelier = illisible ? null : liste.clients;
  const vu = r instanceof RefusChamps ? null : illisible ? agregerReleves(r, a) : completer(agregerReleves(r, a), r, liste.clients, a);

  if (e.voir === "outils") {
    const lignes = (vu?.outils ?? []).map((o) => ({ nom: o.nom, nombre: TA.nombre(o.appels) }));
    return <ToutVoir e={e} titre={TV.outilsAppelesTitre} mot={lignes.length === 1 ? TV.outil : TV.outils} chercher={TV.chercherOutil} colonne={TV.outil} unite={TV.appels} lignes={lignes} />;
  }
  const monde = vu && clientsAtelier ? vueMonde(vu.lignes, clientsAtelier) : null;
  const pays = [...(monde?.pays ?? [])].sort((x, y) => y.clients - x.clients || nomPays(x.code).localeCompare(nomPays(y.code), "fr"));
  const lignesPays = pays.map((x) => ({ nom: nomPays(x.code), nombre: TA.nombre(x.clients), image: drapeau(x.code) }));
  if (e.voir === "pays") return toutVoirPays(e, lignesPays);

  const releveJour = jours === 1 ? r : rJour;
  const sante = santeEntreprises(a, {
    releve: !releveJour || releveJour instanceof RefusChamps ? null : releveJour,
    clients: clientsAtelier,
    alertes: !alertes || alertes instanceof RefusChamps ? null : alertes,
    maintenant: new Date().getTime(),
  });
  const b = vu && !(r instanceof RefusChamps) ? bento(vu, r, clientsAtelier, a) : null;
  const avant = b && rDouble && !(rDouble instanceof RefusChamps) && !(r instanceof RefusChamps) && r.depuis ? personnesAvant(rDouble, a, r.depuis) : null;
  const ecart = b ? variation(b.personnes.parJour, avant) : null;

  return (
    <div className="ko-ecran kv">
      <MarquePagePleine />
      <Tete e={e} deux={clones} periodes={[1, 7, 30]} />
      <div className="kv-corps">
        {r instanceof RefusChamps && <div className="px-6 pt-4"><Bandeau>{r.message}</Bandeau></div>}
        {illisible && <div className="px-6 pt-4"><Bandeau etat="warn">{TA.clientsIllisibles}</Bandeau></div>}
        {b && (
          <div className="kv-grille ko-entre">
            <Carte etiquette={TV.sante} precision={TV.maintenant}>
              <Gros teinte="turquoise" valeur={TA.nombre(sante.enService - sante.points.length)} unite={TA.surEnForme(sante.enService)} />
              {sante.points.length > 0 && (
                <div className="kv-etats">
                  {ETATS.map((x) => {
                    const n = sante.points.filter((pt) => pt.gravite === x.gravite).length;
                    return n ? (
                      <Link key={x.gravite} href="/admin/sante">
                        <b className={x.gravite}>{TA.nombre(n)}</b>
                        {x.texte(n)}
                      </Link>
                    ) : null;
                  })}
                </div>
              )}
            </Carte>
            <Carte etiquette={TV.conversations} precision={PERIODES[jours]} large>
              <Gros teinte="violet" valeur={TA.nombre(b.conversations.total)} />
              <Barres serie={b.conversations.serie} />
            </Carte>
            <Carte etiquette={TV.personnes}>
              <Gros teinte="mauve" valeur={TA.nombre(b.personnes.parJour)} />
              {ecart !== null && <Variation pourcent={ecart} />}
              <Courbe serie={b.personnes.serie} />
            </Carte>

            <Carte etiquette={TV.echecs}>
              <Gros teinte="rouge" valeur={TA.nombre(b.echecs.total)} />
              {b.echecs.taux !== null && <span className="kv-sous">{TV.tauxDesTours(b.echecs.taux)}</span>}
              <span className="kv-sous kv-bas">{TA.passesAuSecours(b.echecs.secours)}</span>
            </Carte>
            <Carte etiquette={TV.reponse} precision={b.reponse.lente === null ? undefined : TV.casLents(b.reponse.lente)} large>
              {b.reponse.moyenne === null ? <Gros teinte="orange" valeur={TA.inconnu} /> : <Gros teinte="orange" valeur={TV.uneDecimale(b.reponse.moyenne)} unite="s" />}
              <Barres serie={b.reponse.serie} />
            </Carte>
            <Carte etiquette={TV.vocaux}>
              <div className="kv-paire">
                <div><b>{TA.nombre(b.vocaux.entendus)}</b><span>{TA.entendus}</span></div>
                <div><b>{TA.nombre(b.vocaux.dits)}</b><span>{TA.dits}</span></div>
              </div>
              <span className="kv-sous kv-bas">{TA.caracteresDits(b.vocaux.caracteres)}</span>
            </Carte>

            <Carte etiquette={TV.outilsAppeles} precision={TV.appels} large>
              <div className="kv-cols">
                {b.outils.map((o) => <Ligne key={o.nom} nom={o.nom} nombre={TA.nombre(o.appels)} />)}
              </div>
              {(vu?.outils.length ?? 0) > 0 && (
                <Link href={adresse({ ...e, voir: "outils" })} className="ko-lien kv-plus">{TV.toutVoir}</Link>
              )}
            </Carte>
            {monde && (
              <Carte etiquette={TV.pays} precision={TV.clients} large>
                <div className="kv-cols">
                  {lignesPays.slice(0, 4).map((x) => <Ligne key={x.nom} nom={x.nom} nombre={x.nombre} image={x.image} />)}
                </div>
                {lignesPays.length > 0 && (
                  <Link href={adresse({ ...e, voir: "pays" })} className="ko-lien kv-plus">{TV.toutVoir}</Link>
                )}
              </Carte>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

async function VueClones({ e, entreprises }: { e: Etat; entreprises: boolean }) {
  let t: Totaux | null = null;
  let souci: string | null = null;
  if (!clonesBranches()) souci = TCA.porteAbsente;
  else {
    try {
      t = await totauxClones();
    } catch (x) {
      souci = x instanceof Refus ? x.message : TCA.porteMuette;
    }
  }
  const lignesPays = Object.entries(t?.par_pays ?? {})
    .sort((x, y) => (x[0] === "autres" ? 1 : y[0] === "autres" ? -1 : y[1] - x[1]))
    .map(([code, n]) => ({ nom: nomPaysClones(code), nombre: TA.nombre(n), image: drapeau(code) }));
  if (e.voir === "pays") return toutVoirPays(e, lignesPays);
  return (
    <div className="ko-ecran kv">
      <MarquePagePleine />
      <Tete e={e} deux={entreprises} periodes={[1, 7]} />
      <div className="kv-corps">
        {souci && <div className="px-6 pt-4"><Bandeau>{souci}</Bandeau></div>}
        {t && (
          <div className="kv-grille kv-seule ko-entre">
            <Carte etiquette={TV.personnes}>
              <Gros teinte="mauve" valeur={TA.nombre(e.jours === 1 ? t.actifs_jour : t.actifs_7j)} />
            </Carte>
            <Carte etiquette={TV.pays} precision={TV.clients} large>
              <div className="kv-cols">
                {lignesPays.slice(0, 4).map((x) => <Ligne key={x.nom} nom={x.nom} nombre={x.nombre} image={x.image} />)}
              </div>
              {lignesPays.length > 0 && (
                <Link href={adresse({ ...e, voir: "pays" })} className="ko-lien kv-plus">{TV.toutVoir}</Link>
              )}
            </Carte>
          </div>
        )}
      </div>
    </div>
  );
}

export const instant = false;
