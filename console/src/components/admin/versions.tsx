import Link from "next/link";
import { Pastille } from "./pastille";
import { Tableau } from "./tableau";
import type { Version } from "@/lib/admin/atelier";
import { TA } from "@/lib/admin/textes";
import { differences, enTexte, lisible, type Difference } from "@/lib/admin/versions";

// Les pièces des versions d'un client, partagées par l'onglet Versions de l'admin et l'écran Versions de l'espace du client
// (lot E4.1) : l'historique, la version ouverte (ses gestes, ce qui change par rapport à celle en service, sa configuration),
// et le tableau de ce qui change d'une configuration à l'autre (aussi l'aperçu d'un brouillon, preparer.tsx). Sans directive :
// pur, il se rend côté serveur comme dans le navigateur.

function creeLe(v: Version["cree_le"]): string {
  if (typeof v === "number") return TA.moment(v);
  return typeof v === "string" ? TA.instant(v) : TA.inconnu;
}


/** Ce qui change d'une configuration à l'autre : le réglage, avant, après (repliés sous le réglage dans un cadre étroit). */
export function TableauDifferences({ liste }: { liste: Difference[] }) {
  const valeur = (v: unknown) => <span className="whitespace-pre-wrap wrap-anywhere">{enTexte(v)}</span>;
  return (
    <Tableau
      colonnes={[TA.reglage, TA.avant, TA.apres]}
      vide={TA.rienNeChange}
      replier={[1, 2]}
      lignes={liste.map((d) => [<b key="champ" className="font-bold wrap-anywhere">{d.champ}</b>, valeur(d.avant), valeur(d.apres)])}
    />
  );
}

export function PastillesVersion({ v, enService }: { v: Version; enService: number | null }) {
  return (
    <span className="flex flex-wrap gap-1">
      {v.version === enService && <Pastille etat="ok" texte={TA.enService} />}
      <Pastille etat={v.etat === "brouillon" ? "warn" : "faint"} texte={v.etat === "brouillon" ? TA.brouillon : TA.publiee} />
    </span>
  );
}

/**
 * L'historique : chaque version ouvre lien(n) ; brouillon ou publiée, en service, préparée par MEGGA ou par le client
 * (parLeClient : comment le dire, « Vous » dans l'espace du client).
 */
export function Historique({ versions, enService, choisie, lien, parLeClient = TA.parLeClient }: {
  versions: Version[];
  enService: number | null;
  choisie: number | null;
  lien: (n: number) => string;
  parLeClient?: string;
}) {
  const auteur = (a: Version["auteur"]) => (a === "megga" ? TA.parMegga : a === "client" ? parLeClient : TA.inconnu);
  return (
    <Tableau
      colonnes={[TA.version, TA.etat, TA.prepareePar, TA.base, TA.essais, TA.creeeLe]}
      vide={TA.videVersions}
      replier={[2, 3, 4, 5]}
      lignes={versions.map((v) => [
        <Link key="version" href={lien(v.version)} aria-current={v.version === choisie ? "page" : undefined}
          className="font-bold whitespace-nowrap text-ink hover:underline aria-[current=page]:underline">
          {TA.versionNumero(v.version)}
        </Link>,
        <PastillesVersion key="etat" v={v} enService={enService} />,
        <span key="auteur">{auteur(v.auteur)}</span>,
        <span key="base" className="tabular-nums">{v.base ?? TA.inconnu}</span>,
        <span key="essais" className="tabular-nums">{TA.nombre(v.essais)}</span>,
        <span key="cree" className="whitespace-nowrap">{creeLe(v.cree_le)}</span>,
      ])}
    />
  );
}

/**
 * Une version ouverte : ses gestes (ceux que l'écran permet), ce qui change par rapport à celle en service (configEnService,
 * sa configuration), puis sa configuration à plat.
 */
export function DetailVersion({ v, enService, configEnService, gestes }: {
  v: Version;
  enService: number | null;
  configEnService: Record<string, unknown> | null;
  gestes?: React.ReactNode;
}) {
  const config = v.config ?? {};
  return (
    <section className="trait flex min-w-0 flex-col gap-4 rounded-2xl bg-bg px-5 pt-4 pb-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="m-0 text-[18px] font-extrabold">{TA.versionNumero(v.version)}</h2>
        <PastillesVersion v={v} enService={enService} />
      </div>
      {gestes}
      {enService === null ? (
        <p className="m-0 text-[13.5px] text-muted-ink">{TA.aucuneEnService}</p>
      ) : (
        v.version !== enService && (
          <>
            <h3 className="m-0 text-[16px] font-extrabold">{TA.changeParRapport(enService)}</h3>
            <TableauDifferences liste={differences(configEnService, config)} />
          </>
        )
      )}
      <details className="flex flex-col gap-2">
        <summary className="cursor-pointer text-[16px] font-extrabold">{TA.laConfiguration}</summary>
        <div className="mt-2">
          <Tableau
            colonnes={[TA.reglage, TA.valeur]}
            vide={TA.rienNeChange}
            replier={[1]}
            lignes={lisible(config).map((l) => [
              <b key="champ" className="font-bold wrap-anywhere">{l.champ}</b>,
              <span key="valeur" className="whitespace-pre-wrap wrap-anywhere">{l.valeur}</span>,
            ])}
          />
        </div>
      </details>
    </section>
  );
}
