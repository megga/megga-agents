import { notFound } from "next/navigation";
import { Bloc, CaseLigne, HautBloc, LigneBloc } from "@/components/admin/dossiers";
import { Bandeau } from "@/components/admin/erreurs";
import { peut, voitAccesClient } from "@/lib/admin/acces";
import { atelier, ouRefus, RefusChamps, type Corps } from "@/lib/admin/atelier";
import { comptesDuClient } from "@/lib/admin/comptes";
import { gardePage } from "@/lib/admin/garde";
import { nomPays, paysTries } from "@/lib/admin/pays";
import { doubleDe, ilYa } from "@/lib/admin/reglages-vue";
import { TA } from "@/lib/admin/textes";
import { pret } from "@/lib/base";
import { ChoixPays } from "../pays";
import { ClesLogiciels, ComptesClient, CreerCle, Jetons, type CleVue } from "./acces";

// L'onglet Accès d'un client (toile Console MEGGA, C-Clients, lot D5) : ses comptes (comptes.voir ; les gestes avec
// comptes.gerer), ses jetons et les clés de ses logiciels (acces.gerer ; aucune route ne liste les jetons), son pays
// (clients.creer). Hors Cloudflare, ou jamais mis en service, l'atelier refuse de lister et de créer une clé (409) : sa phrase
// tient lieu de liste. Qui tient l'agent est en tête du dossier (layout.tsx).

/** Une clé de la liste de l'atelier, sans rien d'autre que ce que l'écran montre : le jour de sa création, jamais la clé. */
function cleVue(c: Corps): CleVue {
  const jour = (v: unknown) => (typeof v === "number" ? TA.moment(v).slice(0, 10) : null);
  return {
    id: String(c.id ?? ""),
    logiciel: String(c.logiciel ?? ""),
    parMinute: typeof c.par_minute === "number" ? c.par_minute : null,
    creeLe: jour(c.cree) ?? TA.inconnu,
    retireeLe: jour(c.retiree),
  };
}

export default async function PageAcces({ params }: PageProps<"/admin/clients/[id]/acces">) {
  const { id } = await params;
  const a = await gardePage(undefined, id);
  if (!voitAccesClient(a)) notFound();
  const gerer = peut(a, "acces.gerer");
  const db = await pret();
  const [c, cles, comptes] = await Promise.all([
    ouRefus(atelier.client(id)),
    gerer ? ouRefus(atelier.cles(id)) : null,
    peut(a, "comptes.voir") ? comptesDuClient(db, a, id) : null,
  ]);
  if (c instanceof RefusChamps && c.statut === 404) notFound();
  // L'atelier injoignable : sa phrase, et les comptes quand même (ils vivent dans la base de la console ; un compte à suspendre
  // n'attend pas l'atelier). Les jetons, les clés et le pays passent par lui.
  const lu = c instanceof RefusChamps ? null : c;
  const maintenant = new Date();
  return (
    <>
      {c instanceof RefusChamps && <Bandeau>{c.message}</Bandeau>}
      {comptes && (
        <Bloc>
          <HautBloc titre={TA.comptes} />
          <ComptesClient
            gerer={peut(a, "comptes.gerer")}
            comptes={comptes.map((x) => ({
              id: x.id,
              nom: x.nom,
              image: x.image,
              sous: TA.compteEtat(x.courriel, x.suspendu ? TA.suspenduMinuscule : doubleDe(x.facteurs)),
              droite: x.derniereConnexion ? ilYa(x.derniereConnexion, maintenant) : TA.jamaisConnecte,
              suspendu: x.suspendu,
              sessions: x.sessions,
              deuxFacteurs: x.deuxFacteurs,
              main: x.main,
            }))}
          />
        </Bloc>
      )}
      {lu && gerer && (
        <Bloc>
          <Jetons id={id} nom={lu.entreprise || id} />
        </Bloc>
      )}
      {lu && gerer && (
        <Bloc>
          <HautBloc titre={TA.clesDesLogiciels}>{cles && !(cles instanceof RefusChamps) && <CreerCle id={id} />}</HautBloc>
          {cles instanceof RefusChamps ? <Bandeau etat={cles.statut === 409 ? "faint" : "accent"}>{cles.message}</Bandeau> : cles && <ClesLogiciels id={id} cles={cles.cles.map(cleVue)} />}
        </Bloc>
      )}
      {lu && peut(a, "clients.creer") && (
        <Bloc>
          <HautBloc titre={TA.pays} />
          <LigneBloc gauche={<CaseLigne nom="lieu" />} nom={lu.pays ? nomPays(lu.pays) : TA.aucunPays}>
            <ChoixPays id={id} pays={lu.pays ?? null} liste={paysTries()} />
          </LigneBloc>
        </Bloc>
      )}
    </>
  );
}

export const instant = false;
