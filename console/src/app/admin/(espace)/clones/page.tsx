import { Bandeau } from "@/components/admin/erreurs";
import { cadre, titreBloc } from "@/components/admin/formulaire";
import { ChoixPopulation, OngletsClones } from "@/components/admin/population";
import { Onglets } from "@/components/admin/onglets";
import { Tableau } from "@/components/admin/tableau";
import { Tuile } from "@/components/admin/tuile";
import { peut, type Acces } from "@/lib/admin/acces";
import { clonesBranches, demandeDeRelance, ficheClone, identifiant, totauxClones, type Fiche } from "@/lib/admin/clones";
import { gestesDuClone } from "@/lib/admin/comptes";
import { gardePage } from "@/lib/admin/garde";
import { nomPays } from "@/lib/admin/pays";
import { TA } from "@/lib/admin/textes";
import { TAC } from "@/lib/admin/textes-argent-clones";
import { TCA } from "@/lib/admin/textes-clones";
import { Refus } from "@/lib/agents";
import { pret } from "@/lib/base";
import { supportDuTitulaire } from "@/lib/clone-support";
import { ArgentDuTitulaire } from "./argent";
import { ChercherTitulaire } from "./chercher";
import { GestesCompte } from "./compte";
import { GestesClone } from "./gestes";

// Les clones vus de MEGGA (lot C1.6, docs/clone-agent/10-console.md) : des totaux, jamais une liste de personnes ; la fiche
// d'un titulaire, pour le support, en nombres (son état, son relevé), jamais son portrait ni son journal. Elle s'ouvre par son
// identifiant opaque, retrouvé aussi par son identifiant de support ou son adresse e-mail, entiers (lot 4 de l'audit, B7 :
// ChercherTitulaire, noté au journal) ; elle montre l'identifiant de support que le titulaire lit dans son Aide. Couper (une
// personne) et relancer (deux) avec clones.gerer ; les gestes sur son compte avec comptes.gerer (lot D5).

const ZONES: Record<string, string> = { europe: "Europe", "etats-unis": "États-Unis", autres: "Autres" };
const parNombre = (o: Record<string, number>) => Object.entries(o).sort((a, b) => b[1] - a[1]);
const nomOffre = (c: string) => (c === "autres" ? ZONES.autres : (TCA.offres[c] ?? c));
const jour = (iso: string) => new Intl.DateTimeFormat("fr-CH", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" }).format(new Date(iso));
// L'offre et l'état sont déjà dans la fiche : le relevé ne les répète pas.
const DEJA_DANS_LA_FICHE = new Set(["offre", "coupe"]);

/** Le nom d'une mesure du relevé, en français ; une mesure inconnue garde son nom. */
function nomMesure(k: string): string {
  if (TCA.mesures[k]) return TCA.mesures[k];
  if (k.startsWith("actions_")) return TCA.actions(k.slice(8));
  if (k.startsWith("validations_")) return TCA.validations(k.slice(12));
  return k;
}

/** Sa valeur : le coût en dollars (compté en millionièmes), l'instance prête par oui ou non, sinon le nombre. */
function valeurMesure(k: string, v: number | string): string {
  if (typeof v !== "number") return String(v);
  if (k === "cout_micro") return TA.montantEn(v / 1_000_000, "USD");
  if (k === "initialise") return v ? TCA.oui : TCA.non;
  return TA.nombre(v);
}

function Repartition({ titre, colonne, valeurs, nom, vide = TCA.vide }: { titre: string; colonne: string; valeurs: Record<string, number>; nom: (c: string) => string; vide?: string }) {
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <h2 className="m-0 text-[17px] font-extrabold">{titre}</h2>
      <Tableau
        colonnes={[colonne, TCA.nombre]}
        vide={vide}
        lignes={parNombre(valeurs).map(([c, n]) => [<b key="c" className="font-bold">{nom(c)}</b>, <span key="n" className="tabular-nums">{TA.nombre(n)}</span>])}
      />
    </section>
  );
}

/**
 * La fiche d'un titulaire : son identifiant et celui du support, puis deux onglets pour qui voit les coûts (lot 3 de l'audit,
 * 3.6, choix de Julien du 01.12.2026) : Suivi (son état, son relevé, les gestes sur le clone et le compte) et Argent.
 */
async function FicheClone({ f, a, onglet }: { f: Fiche; a: Acces; onglet: string | null }) {
  const argent = peut(a, "couts.voir");
  const vue = argent && onglet === "argent" ? "argent" : "suivi";
  const support = await supportDuTitulaire(await pret(), f.titulaire);
  const ici = `/admin/clones?id=${encodeURIComponent(f.titulaire)}`;
  return (
    <section className={cadre}>
      <h2 className={titreBloc}>{f.titulaire}</h2>
      {support && (
        <p className="m-0 flex flex-wrap gap-x-2 text-[14px]">
          <span className="text-muted-ink">{TCA.identifiantSupport}</span>
          <span className="font-mono font-semibold tracking-wide select-all" data-testid="identifiant-support">{support}</span>
        </p>
      )}
      {argent && (
        <Onglets
          nom={TAC.ongletsFiche}
          onglets={[{ href: ici, texte: TAC.suivi }, { href: `${ici}&onglet=argent`, texte: TAC.argent }]}
          actif={vue === "argent" ? `${ici}&onglet=argent` : ici}
        />
      )}
      {vue === "argent" ? <ArgentDuTitulaire titulaire={f.titulaire} a={a} /> : <SuiviClone f={f} a={a} />}
    </section>
  );
}

/** L'onglet Suivi de la fiche : l'état et le relevé du clone, en nombres ; couper ou relancer ; les gestes sur le compte. */
async function SuiviClone({ f, a }: { f: Fiche; a: Acces }) {
  const gerer = peut(a, "clones.gerer");
  const moi = a.utilisateur;
  const b = await pret();
  // Le compte du titulaire (suspendre, déconnecter, retirer sa double authentification) : ici depuis que l'écran Comptes est
  // fondu (lot D5), avec comptes.gerer.
  const compte = peut(a, "comptes.gerer") ? await gestesDuClone(b, a, f.titulaire) : null;
  // Une demande ne compte que pour un clone encore coupé (une relance faite mais dont la réponse s'est perdue la laisse).
  const d = gerer && f.coupe ? await demandeDeRelance(b, f.titulaire) : null;
  const qui = d && d.par !== moi ? ((await b.un<{ name: string | null; email: string }>('SELECT name, email FROM "user" WHERE id = ?', d.par)) ?? null) : null;
  return (
    <>
      <Tableau
        colonnes={[TCA.etat, TCA.zone, TCA.pays, TCA.offre, TCA.inscritLe, TCA.vuLe]}
        vide={TCA.vide}
        lignes={[[
          <b key="etat" className={f.coupe ? "font-bold text-marque" : "font-bold"}>{f.coupe ? TCA.coupe : TCA.actif}</b>,
          <span key="zone">{ZONES[f.zone] ?? f.zone}</span>,
          <span key="pays">{nomPays(f.pays)}</span>,
          <span key="offre">{nomOffre(f.offre)}</span>,
          <span key="inscrit" className="whitespace-nowrap">{TA.instant(f.inscrit_le)}</span>,
          <span key="vu" className="whitespace-nowrap">{f.vu_le ? jour(f.vu_le) : TCA.jamais}</span>,
        ]]}
      />
      <h3 className="m-0 text-[15px] font-extrabold">{TCA.releve}</h3>
      <Tableau
        colonnes={[TCA.mesure, TCA.valeur]}
        vide={TCA.releveVide}
        lignes={Object.entries(f.releve)
          .filter(([k]) => !DEJA_DANS_LA_FICHE.has(k))
          .map(([k, v]) => [<span key="k">{nomMesure(k)}</span>, <span key="v" className="tabular-nums">{valeurMesure(k, v)}</span>])}
      />
      {d && <p className="m-0 text-[13.5px] font-semibold text-muted-ink">{TCA.demandeePar(d.par === moi ? TCA.vous : qui?.name || qui?.email || d.par)}</p>}
      {gerer && <GestesClone id={f.titulaire} coupe={f.coupe} demandeParAutre={!!d && d.par !== moi} demandeParMoi={!!d && d.par === moi} />}
      {compte && <GestesCompte {...compte} />}
    </>
  );
}

export default async function PageClones({ searchParams }: PageProps<"/admin/clones">) {
  const a = await gardePage("clones.voir");
  const entreprises = peut(a, "clients.voir") || peut(a, "comptes.voir");
  const titre = <h1 className="m-0 text-[26px] font-extrabold tracking-[-0.02em]">{TA.vueEnsemble}</h1>;
  if (!clonesBranches()) return (<>{titre}<ChoixPopulation actif="/admin/clones" entreprises={entreprises} /><OngletsClones actif="/admin/clones" /><Bandeau etat="warn">{TCA.porteAbsente}</Bandeau></>);
  const parametres = await searchParams;
  const brut = parametres.id;
  const onglet = typeof parametres.onglet === "string" ? parametres.onglet : null;
  const id = typeof brut === "string" && brut ? identifiant(brut) : null;
  let t, f: Fiche | null = null, souci: string | null = null;
  try {
    [t, f] = await Promise.all([totauxClones(), id ? ficheClone(id) : Promise.resolve(null)]);
  } catch (e) {
    souci = e instanceof Refus ? e.message : TCA.porteMuette;
  }
  return (
    <>
      {titre}
      <ChoixPopulation actif="/admin/clones" entreprises={entreprises} />
      <OngletsClones actif="/admin/clones" />
      {souci && <Bandeau>{souci}</Bandeau>}
      {t && (
        <>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
            <Tuile titre={TCA.titulaires} valeur={TA.nombre(t.titulaires)} />
            <Tuile titre={TCA.actifsJour} valeur={TA.nombre(t.actifs_jour)} />
            <Tuile titre={TCA.actifs7j} valeur={TA.nombre(t.actifs_7j)} />
            <Tuile titre={TCA.inscritsJour} valeur={TA.nombre(t.inscrits_jour)} />
            <Tuile titre={TCA.inscrits7j} valeur={TA.nombre(t.inscrits_7j)} />
            <Tuile titre={TCA.coupes} valeur={TA.nombre(t.coupes)} etat={t.coupes > 0 ? "warn" : undefined} />
            <Tuile titre={TCA.placesGratuites} valeur={TA.nombre(t.places_gratuites)} />
          </div>
          <div className="grid gap-5 min-[1000px]:grid-cols-3">
            {/* La porte tait les zones et les pays de moins de 5 titulaires (clone/src/porte/admin.ts) : vides, ils n'en ont pas zéro. */}
            <Repartition titre={TCA.parZone} colonne={TCA.zone} valeurs={t.par_zone} nom={(c) => ZONES[c] ?? c} vide={t.titulaires > 0 ? TCA.moinsDeCinq : TCA.vide} />
            <Repartition titre={TCA.parPays} colonne={TCA.pays} valeurs={t.par_pays} nom={(c) => (c === "autres" ? ZONES.autres : nomPays(c))} vide={t.titulaires > 0 ? TCA.moinsDeCinq : TCA.vide} />
            <Repartition titre={TCA.parOffre} colonne={TCA.offre} valeurs={t.par_offre} nom={nomOffre} />
          </div>
        </>
      )}
      <ChercherTitulaire initial={id ?? ""} />
      {typeof brut === "string" && brut && !id && <Bandeau etat="warn">{TCA.identifiantInvalide}</Bandeau>}
      {id && !souci && !f && <Bandeau etat="faint">{TCA.introuvable}</Bandeau>}
      {f && <FicheClone f={f} a={a} onglet={onglet} />}
      {id && !f && <CompteSansFiche titulaire={id} a={a} />}
    </>
  );
}

/**
 * La fiche ne se lit pas (la porte muette, ou le clone introuvable chez elle) : les gestes sur le compte du titulaire restent,
 * lus dans la base de la console seule, comme l'ancien écran Comptes (un compte à suspendre n'attend pas la porte).
 */
async function CompteSansFiche({ titulaire, a }: { titulaire: string; a: Acces }) {
  const compte = peut(a, "comptes.gerer") ? await gestesDuClone(await pret(), a, titulaire) : null;
  return compte ? <GestesCompte {...compte} /> : null;
}

export const instant = false;
