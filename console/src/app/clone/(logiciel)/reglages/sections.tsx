import { notFound, redirect } from "next/navigation";
import { estAnnulation } from "@/app/connexion/erreurs";
import { DoubleAuthentification } from "@/components/admin/double-authentification";
import { Panne } from "@/components/clone/etats";
import { IconeClone } from "@/components/clone/icones";
import { LienReglages } from "@/components/clone/reglages";
import { CARTE, R_CARTE, R_LIGNE, R_TXT, R_VAL, TITRE_BLOC } from "@/components/clone/styles";
import { ClesAcces } from "@/components/compte/cles-acces";
import { appareilsDe } from "@/lib/admin/compte";
import { TA } from "@/lib/admin/textes";
import { clesDe, facteursDe, fournisseursActifs, session } from "@/lib/auth";
import { pret } from "@/lib/base";
import { aUnePlaceEnCours, auClone, prenomAPart, RefusPorte } from "@/lib/clone";
import { pageApplications } from "@/lib/clone-applications";
import { type EtatAccueil, type Ingestion, type Portrait, SERVICES } from "@/lib/clone-accueil";
import { estConservation } from "@/lib/clone-conservation";
import { etatDuPont, interrupteurDe } from "@/lib/clone-entreprise";
import { courrielDe, type gardeClone } from "@/lib/clone-garde";
import { ID_OUTIL, serveur, type ServeurOutils } from "@/lib/clone-outils";
import { sansForfait } from "@/lib/clone-paiement";
import { borne, paiementDuClone, pauseDuClone } from "@/lib/clone-profil";
import { identifiantSupportDe } from "@/lib/clone-support";
import { utilisationDe } from "@/lib/clone-utilisation";
import { contactSecurite } from "@/lib/courriel";
import type { Base } from "@/lib/donnees/base";
import { aUnMotDePasse, comptesLiesDe, estFournisseur, NOM_FOURNISSEUR } from "@/lib/fournisseurs";
import { origineEspace } from "@/lib/hotes";
import { navigateurDe } from "@/lib/navigateur";
import { vueClone } from "@/lib/parrainage";
import { supportBranche } from "@/lib/support-en-ligne";
import { TC } from "@/lib/textes-clone";
import { EcranAide } from "../aide/ecran";
import { EcranAutonomie } from "../autonomie/ecran";
import { EcranPortrait } from "../portrait/ecran";
import { AppareilsClone } from "../securite/activite/appareils";
import { ChangerAdresse } from "../securite/adresse/changer";
import { CodesSecours } from "../securite/codes-secours";
import { ComptesLies } from "../securite/comptes-lies";
import { ChangerMotDePasse } from "../securite/mot-de-passe";
import { Prenom } from "../securite/prenom";
import { EcranUtilisation } from "../utilisation/ecran";
import { EcranApplications } from "./applications";
import { ReglagesConfidentialite } from "./confidentialite";
import { EcranForfait } from "./forfait";
import { ReglagesGeneral } from "./general";
import { EcranSources } from "./sources";

// Les sections des Réglages, lues côté serveur pour le titulaire (toile, Reglages ; lot 5 de l'audit) : les écrans d'avant y
// entrent tels quels (le portrait, l'autonomie, les comptes et les outils, la sécurité et l'activité, l'utilisation, l'aide),
// avec Forfait et crédits (lot 3 de l'audit). La porte injoignable : la section le dit, le reste des Réglages reste ouvert.

type Titulaire = Awaited<ReturnType<typeof gardeClone>>;
export type Recherche = Record<string, string | string[] | undefined>;
const un = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

/** Ce que montre une adresse des Réglages : la section, et sa page s'il y en a une (son nom, au-dessus d'elle). */
export async function sectionReglages(e: Titulaire, section: string, page: string | undefined, r: Recherche): Promise<{ contenu: React.ReactNode; sousPage?: string }> {
  const db = await pret();
  // Les pages d'une section : l'activité du compte, le changement d'e-mail ; une application qui a des sources (Gmail).
  const pageApplication = section === "applications" && (SERVICES as readonly string[]).includes(page ?? "");
  if (page && !(section === "compte" && (page === "activite" || page === "adresse")) && !pageApplication) notFound();
  switch (section) {
    case "portrait": {
      const p = await auClone<Portrait>(e.lien.titulaire, "/portrait").catch(() => null);
      return { contenu: p ? <EcranPortrait initial={p} /> : <Panne /> };
    }
    case "autonomie": {
      const etat = await auClone<EtatAccueil>(e.lien.titulaire, "/accueil").catch(() => null);
      return { contenu: etat ? <EcranAutonomie initial={etat} /> : <Panne /> };
    }
    case "applications": {
      if (page) {
        // La page d'une application : ce que le clone y lit (Mes sources), tant qu'elle en a.
        const ingestion = await auClone<Ingestion>(e.lien.titulaire, "/ingestion").catch(() => null);
        if (ingestion && !ingestion.sources.some((s) => s.service === page)) notFound();
        return { contenu: ingestion ? <EcranSources initial={ingestion} service={page} /> : <Panne />, sousPage: TC.services[page] ?? page };
      }
      const [etat, serveurs, catalogue] = await Promise.all([
        auClone<EtatAccueil>(e.lien.titulaire, "/accueil").catch(() => null),
        // Les outils tiers (lots C4.6a et C4.6b du clone) : une panne les tait, les comptes restent.
        auClone<unknown[]>(e.lien.titulaire, "/outils")
          .then((l): ServeurOutils[] => (Array.isArray(l) ? l.map(serveur) : []))
          .catch((): ServeurOutils[] => []),
        // Le catalogue des applications (lot C4.6c) : sa première page ; fermé ou en panne, il se tait.
        auClone<unknown>(e.lien.titulaire, "/applications").then(pageApplications, () => null),
      ]);
      // ?compte= : le retour de l'écran de consentement de Google ou de Microsoft ; ?outils= : celui d'un éditeur.
      const compte = un(r.compte);
      const outils = un(r.outils);
      const retour = compte === "refuse" || compte === "erreur" ? compte : null;
      // Le souci général déjà dit en haut de la section : jamais une seconde fois.
      const retourOutils = outils === "branche" || outils === "refuse" || (outils === "erreur" && etat) ? outils : null;
      // L'application du retour (une application à clé, sous-lot 26.8) : sa fenêtre s'y rouvre.
      const service = un(r.service);
      const serviceRetour = typeof service === "string" && ID_OUTIL.test(service) ? service : null;
      return {
        contenu: (
          <>
            {!etat && <Panne />}
            <EcranApplications comptes={etat} serveurs={serveurs} catalogue={catalogue} retour={retour} retourOutils={retourOutils} service={serviceRetour} />
          </>
        ),
      };
    }
    case "confidentialite": {
      const [facteurs, p, garde, cloneSeul] = await Promise.all([
        facteursDe(db, e.utilisateur),
        // Ce qui s'arrête avec le compte (la confirmation de la suppression) : l'essai ou l'abonnement.
        paiementDuClone(e.lien.titulaire),
        // « Garder vos conversations » : une panne, une lenteur, ou une porte d'avant ce réglage (404) taisent la ligne.
        borne(
          3_500,
          () =>
            auClone<{ garde?: unknown }>(e.lien.titulaire, "/reglages/conversations", undefined, process.env, 3_000).then(
              (c) => (estConservation(c.garde) ? c.garde : null),
              (x: unknown) => {
                console.error("conservation dans Confidentialité :", x instanceof RefusPorte ? x.statut : "panne");
                return null;
              },
            ),
          null,
        ),
        aUnePlaceEnCours(db, e.utilisateur),
      ]);
      return { contenu: <ReglagesConfidentialite facteurs={facteurs} garde={garde} abonnement={p ? { etat: p.etat, offre: p.offre } : null} cloneSeul={cloneSeul} /> };
    }
    case "compte":
      if (page === "activite") return { contenu: await sectionActivite(e), sousPage: TC.activiteTitre };
      if (page === "adresse")
        return {
          contenu: (
            <section className={CARTE}>
              <ChangerAdresse actuelle={await courrielDe(db, e.utilisateur)} facteurs={await facteursDe(db, e.utilisateur)} />
            </section>
          ),
          sousPage: TC.adresseTitre,
        };
      return { contenu: await sectionCompte(e, r) };
    case "utilisation": {
      const [u, p] = await Promise.all([
        auClone<unknown>(e.lien.titulaire, "/utilisation")
          .then(utilisationDe)
          .catch(() => null),
        paiementDuClone(e.lien.titulaire),
      ]);
      // Pendant l'essai, ses crédits et sa fin ; au-delà de l'offre, ce que l'usage a payé (lot 3 de l'audit).
      const auDela = p && p.usage.credits > 0 ? { credits: p.usage.credits, montant: p.usage.montant, devise: p.devise } : null;
      // Sans abonnement : ni forfait ni renouvellement ; résilié (abonnement actif, comme dans Forfait) : jusqu'où l'accès
      // reste ouvert (le jour en UTC, comme la période).
      const arret = p?.etat === "actif" && p.arret ? new Date(p.arret).toISOString().slice(0, 10) : null;
      return { contenu: u ? <EcranUtilisation u={u} essai={p?.etat === "essai"} sansAbonnement={p?.etat === "sans"} arret={arret} auDela={auDela} /> : <Panne /> };
    }
    case "forfait": {
      // Le retour de la page de paiement de Stripe (?session=cs_..., « Choisir » sans abonnement) : l'abonnement relu tout de
      // suite (une seconde fois si Stripe tarde), puis la page sans le paramètre. Le portail revient sans rien : l'état se relit.
      const retourDeStripe = un(r.session);
      if (retourDeStripe && /^cs_\w{1,200}$/.test(retourDeStripe)) {
        const relire = () => borne(8_000, () => auClone<{ etat?: unknown }>(e.lien.titulaire, "/paiement/retour", { session: retourDeStripe }, process.env, 8_000), null);
        const lu = await relire();
        if (!lu || lu.etat === "sans") await relire();
        redirect("/clone/reglages/forfait");
      }
      const [p, facteurs, parrainage] = await Promise.all([
        paiementDuClone(e.lien.titulaire),
        facteursDe(db, e.utilisateur),
        // Le parrainage (la toile le met ici) : une panne ou une lenteur le tait, le forfait reste.
        // La borne laisse au délai de la lecture le temps de lever : une lenteur s'écrit au journal comme une panne.
        borne(
          3_500,
          () =>
            auClone<unknown>(e.lien.titulaire, "/parrainage", undefined, process.env, 3_000).then(vueClone, (x: unknown) => {
              console.error("parrainage dans Forfait :", x instanceof RefusPorte ? x.statut : "panne");
              return null;
            }),
          null,
        ),
      ]);
      // Paiement coupé : rien à payer, la section n'existe pas (reglages/contenu.tsx la retire du menu).
      if (sansForfait(p)) notFound();
      // ?acheter=1 : la fenêtre d'achat ouverte d'emblée (l'avis de l'argent de la conversation, « Acheter des crédits »).
      return { contenu: p ? <EcranForfait initial={p} facteurs={facteurs} acheterDAbord={un(r.acheter) === "1"} parrainage={parrainage} origine={origineEspace()} /> : <Panne /> };
    }
    case "aide":
      return { contenu: <EcranAide identifiant={await identifiantSupportDe(db, e.utilisateur)} contact={contactSecurite()} enLigne={supportBranche()} /> };
    default: {
      const [courriel, pause, questions] = await Promise.all([courrielDe(db, e.utilisateur), pauseDuClone(e.lien.titulaire), questionsEntreprise(db)]);
      return { contenu: <ReglagesGeneral prenom={e.prenom} courriel={courriel} pause={pause} questions={questions} /> };
    }
  }
}

/**
 * Le lien avec l'agent de l'entreprise (docs/pont-agent-clone.md), allumé ou non, pour un compte qui a son clone et l'espace
 * d'une entreprise. Sans cet espace, la ligne ne se montre que si un lien est resté allumé, pour l'éteindre. Null aussi quand la
 * porte se tait ou date d'avant le pont.
 */
async function questionsEntreprise(db: Base): Promise<boolean | null> {
  const s = await session();
  const i = s && (await interrupteurDe(db, s.user));
  if (!i) return null;
  const actif = await borne(
    1_500,
    () =>
      etatDuPont(i.titulaire, 1_400).catch((x: unknown) => {
        console.error("pont avec l'entreprise dans Général :", x instanceof RefusPorte ? x.statut : "panne");
        return null;
      }),
    null,
  );
  return i.pont || actif ? actif : null;
}

/**
 * Compte et sécurité (docs/clone-agent/24, étape 1) : le prénom, l'e-mail (son changement, une page à part), le mot de passe
 * (à créer pour un compte né d'un fournisseur), les comptes liés (Google, Microsoft, Apple), les clés d'accès, la double
 * authentification et ses codes de secours, puis l'activité et les appareils (une page à part). Chaque modification se
 * confirme, attend la preuve d'identité, s'écrit dans l'activité et part en e-mail d'alerte.
 */
async function sectionCompte(e: Titulaire, r: Recherche) {
  const db = await pret();
  const facteurs = await facteursDe(db, e.utilisateur);
  const motDePasse = await aUnMotDePasse(db, e.utilisateur);
  const prenom = (await prenomAPart(db, e.utilisateur)) ?? (await db.un<{ name: string }>('SELECT name FROM "user" WHERE id = ?', e.utilisateur))?.name ?? "";
  // Le retour de la page d'un fournisseur (Comptes liés) : lié, ou la phrase d'une erreur, jamais le texte reçu.
  const lie = un(r.lie);
  const erreur = un(r.error);
  const retour = estFournisseur(lie)
    ? { fait: TC.lienFait(NOM_FOURNISSEUR[lie]) }
    : un(r.lien) === "erreur" && !estAnnulation(erreur)
      ? { erreur: erreur === "account_already_linked_to_different_user" ? TC.lienAutreCompte : TC.erreurGenerale }
      : null;
  return (
    <>
      <Prenom prenom={prenom} facteurs={facteurs} />
      <section className={R_CARTE} data-testid="adresse">
        <div className={R_LIGNE}>
          <span className={R_TXT}>
            {TC.adresseActuelle}
            <span className={R_VAL}>{await courrielDe(db, e.utilisateur)}</span>
          </span>
          <LienReglages href="/clone/reglages/compte/adresse" className="text-[14px] font-medium text-c-texte no-underline hover:underline">
            {TC.adresseChanger}
          </LienReglages>
        </div>
      </section>
      <ChangerMotDePasse facteurs={facteurs} existe={motDePasse} />
      <ComptesLies lies={await comptesLiesDe(db, e.utilisateur)} actifs={fournisseursActifs()} facteurs={facteurs} retour={retour} />
      <ClesAcces cles={await clesDe(db, e.utilisateur)} facteurs={facteurs} parCourriel />
      <DoubleAuthentification active={facteurs.code} facteurs={facteurs} parCourriel motDePasse={motDePasse} />
      {(facteurs.code || facteurs.secours) && <CodesSecours facteurs={facteurs} />}
      <section className={R_CARTE} data-testid="lien-activite">
        <LienReglages href="/clone/reglages/compte/activite" className={`${R_LIGNE} flex-nowrap text-c-texte no-underline hover:bg-c-survol`}>
          <span className={R_TXT}>{TC.activiteTitre}</span>
          <IconeClone nom="chevronDroite" className="size-4 text-c-texte-3" />
        </LienReglages>
      </section>
    </>
  );
}

type Activite = { le: string; genre: string; appareil: string | null; ville: string | null };

/**
 * Activité et appareils (docs/clone-agent/24, étapes 1 et 3) : les appareils connectés, avec leur ville ; déconnecter chacun
 * des autres, ou tous, et « Ce n'était pas moi » ; puis l'activité récente, que l'instance du titulaire garde. Si la porte ne
 * répond pas, les appareils restent, l'activité le dit.
 */
async function sectionActivite(e: Titulaire) {
  const db = await pret();
  const s = await session();
  const appareils = await appareilsDe(db, e.utilisateur, s?.session.id ?? null);
  const villes = new Map((await db.tous<{ id: string; ville: string | null }>('SELECT id, ville FROM session WHERE "userId" = ?', e.utilisateur)).map((l) => [l.id, l.ville]));
  const activite = await auClone<Activite[]>(e.lien.titulaire, "/activite").catch(() => null);
  return (
    <>
      <AppareilsClone
        facteurs={await facteursDe(db, e.utilisateur)}
        motDePasse={await aUnMotDePasse(db, e.utilisateur)}
        appareils={appareils.map((a) => ({ id: a.id, nom: navigateurDe(a.agent), ville: villes.get(a.id) ?? null, depuis: TA.instant(a.ouverteLe), courant: a.courant }))}
      />
      <section className={CARTE} data-testid="activite-recente">
        <h3 className={TITRE_BLOC}>{TC.activiteRecente}</h3>
        {activite === null ? (
          <p className="m-0 text-[14px] text-c-texte-2">{TC.activiteIndisponible}</p>
        ) : activite.length === 0 ? (
          <p className="m-0 text-[14px] text-c-texte-2">{TC.activiteVide}</p>
        ) : (
          <ul className="m-0 flex max-h-[420px] list-none flex-col gap-0.5 overflow-y-auto p-0 [scrollbar-width:thin]">
            {activite.slice(0, 100).map((a, i) => (
              <li key={`${a.le}-${i}`} className="flex flex-col gap-0.5 rounded-xl px-3 py-2.5 hover:bg-c-survol">
                <span className="text-[14.5px] leading-[21px] text-c-texte">{TC.activiteGenres[a.genre] ?? TC.activiteAutre}</span>
                <span className="text-[13px] text-c-texte-2">{[TA.instant(a.le), a.appareil, a.ville ? TC.presDe(a.ville) : null].filter(Boolean).join(", ")}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
