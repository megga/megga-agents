import Link from "next/link";
import { Barres } from "@/components/admin/barres";
import { Bandeau } from "@/components/admin/erreurs";
import { ChoixPeriode } from "@/components/admin/periode";
import { Tableau } from "@/components/admin/tableau";
import { Tuile } from "@/components/admin/tuile";
import { analyser } from "@/lib/admin/analyses";
import { atelier, ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { gardePage } from "@/lib/admin/garde";
import { agregerReleves } from "@/lib/admin/releves";
import { joursDe } from "@/lib/admin/suivi";
import { TA } from "@/lib/admin/textes";

// Les coûts (couts.voir), dans la section Argent (lot D2 : la Vue d'ensemble ne montre plus d'argent ; Analyses y est fondue).
// D'après le relevé chiffré, pour la période choisie : le coût et le coût d'une conversation, jour par jour, par modèle avec
// ses jetons, la voix et l'écoute, puis chaque client. Bornés au périmètre du membre. Jamais une conversation lue. Le lot D3
// refera Argent en dossiers.

const nombre = (n: number) => <span className="whitespace-nowrap tabular-nums">{TA.nombre(n)}</span>;
const montant = (n: number | null | undefined) =>
  <span className="whitespace-nowrap tabular-nums">{n == null ? TA.inconnu : TA.montant(n)}</span>;
const sousTitre = "m-0 text-[17px] font-[500]";

export default async function PageCouts({ searchParams }: PageProps<"/admin/couts">) {
  const a = await gardePage("couts.voir");
  const jours = joursDe((await searchParams).jours);
  const titre = <h1 className="m-0 text-[28px] leading-[35px] font-[500] tracking-[-0.84px] @max-[700px]:text-[24px] @max-[700px]:leading-[30px]">{TA.couts}</h1>;
  const r = await ouRefus(atelier.releves(jours));
  if (r instanceof RefusChamps) {
    return (
      <>
        {titre}
        <Bandeau>{r.message}</Bandeau>
      </>
    );
  }
  const v = analyser(r, a);
  const cout = v.tuiles.cout;
  const sansTarif = agregerReleves(r, a).sansTarif;
  return (
    <>
      {titre}
      <ChoixPeriode jours={jours} chemin="/admin/couts" />
      {cout && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-3">
          <Tuile titre={TA.cout} valeur={TA.montantEn(cout.total, cout.devise)} />
          {cout.parConversation !== null && <Tuile titre={TA.coutParConversation} valeur={TA.montantEn(cout.parConversation, cout.devise)} />}
        </div>
      )}
      {sansTarif.length > 0 && <Bandeau etat="warn">{TA.sansTarif(sansTarif.map(TA.nomPoste).join(", "))}</Bandeau>}
      {cout && <Barres jours={v.parJour.map((j) => ({ jour: j.jour, valeurs: [j.cout] }))} legendes={[TA.coutParJour(cout.devise)]} />}
      <h2 className={sousTitre}>{TA.parModele}</h2>
      <Tableau
        colonnes={[TA.modele, TA.tours, TA.entree, TA.sortie, TA.cacheLecture, ...(cout ? [TA.coutEn(cout.devise)] : [])]}
        vide={TA.videModeles}
        replier={cout ? [2, 3, 4, 5] : [2, 3, 4]}
        lignes={v.modeles.map((m) => [
          <b key="modele" className="font-bold break-all">{m.modele}</b>,
          nombre(m.tours), nombre(m.entree), nombre(m.sortie), nombre(m.cacheLecture),
          ...(cout ? [montant(m.cout)] : []),
        ])}
      />
      {cout && v.autresPostes.length > 0 && (
        <>
          <h2 className={sousTitre}>{TA.voixEtEcoute}</h2>
          <Tableau
            colonnes={[TA.poste, TA.coutEn(cout.devise)]}
            vide={TA.aucunPoste}
            lignes={v.autresPostes.map((p) => [<span key="poste">{TA.nomPoste(p.poste)}</span>, montant(p.cout)])}
          />
        </>
      )}
      <h2 className={sousTitre}>{TA.parClient}</h2>
      <Tableau
        colonnes={[TA.client, TA.conversations, TA.tours, ...(cout ? [TA.coutEn(cout.devise), TA.coutParConversationEn(cout.devise)] : [])]}
        vide={TA.videParClient}
        replier={cout ? [2, 3, 4] : [2]}
        lignes={v.clients.map((c) => [
          <Link key="client" href={`/admin/clients/${encodeURIComponent(c.client)}?jours=${jours}`} className="font-bold text-ink hover:underline">
            {c.entreprise || c.client}
          </Link>,
          nombre(c.conversations), nombre(c.tours),
          ...(cout ? [montant(c.cout), montant(c.coutParConversation)] : []),
        ])}
      />
    </>
  );
}

export const instant = false;
