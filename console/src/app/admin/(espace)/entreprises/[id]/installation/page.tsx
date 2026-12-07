import { notFound } from "next/navigation";
import { Bloc, CaseLigne, CleValeur, HautBloc, LigneBloc } from "@/components/admin/dossiers";
import { Bandeau } from "@/components/admin/erreurs";
import { peut } from "@/lib/admin/acces";
import { atelier, ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { estObjet } from "@/lib/admin/champs";
import { gardePage } from "@/lib/admin/garde";
import { ilYa } from "@/lib/admin/reglages-vue";
import { TA } from "@/lib/admin/textes";
import { GesteCle, ProposerImage } from "./installation";

// L'onglet Installation d'un client hors Cloudflare (toile Console MEGGA, C-Clients, lot D5 ; clients.voir), où l'écran
// Installations est fondu : en tête, la clé de l'installation, son dernier relevé et son image (les gestes avec
// installations.gerer) ; puis son état d'après le relevé, les vingt derniers ordres et le journal du pilotage. Un bandeau quand
// l'atelier n'a pas sa clé de pilotage (aucun ordre ne peut partir). Un client servi par la porte n'a pas d'installation : la
// phrase de l'atelier (409).

type Objet = Record<string, unknown>;
const liste = (v: unknown): Objet[] => (Array.isArray(v) ? v.filter(estObjet) : []);
const moment = (v: unknown) => (typeof v === "number" ? TA.moment(v) : TA.inconnu);
const jour = (v: unknown) => (typeof v === "number" ? TA.moment(v).slice(0, 10) : TA.inconnu);
const texte = (v: unknown) => (typeof v === "string" && v ? v : TA.inconnu);
const ouiNon = (v: unknown) => (v === true ? TA.oui : v === false ? TA.non : TA.inconnu);
const etatPilotage = (v: unknown) => (typeof v === "string" ? (TA.etatsPilotage[v] ?? v) : TA.inconnu);

/** L'agent de l'installation, sans sa version (dite sur la ligne de l'image) : il répond, ou il est en panne et pourquoi. */
function agent(a: unknown): string {
  if (!estObjet(a) || a.ok === undefined) return TA.inconnu;
  return a.ok ? TA.repond : TA.agentEnPanne(texte(a.erreur));
}

function licence(a: unknown): string {
  const l = estObjet(a) && estObjet(a.licence) ? a.licence : null;
  if (!l) return TA.inconnu;
  const etat = typeof l.etat === "string" ? (TA.etatsLicence[l.etat] ?? l.etat) : TA.inconnu;
  return typeof l.jusqu_au === "string" ? TA.licenceJusqua(etat, TA.jour(l.jusqu_au)) : etat;
}

function versionServie(c: unknown): string {
  if (!estObjet(c)) return TA.inconnu;
  return c.source === "pilotage" && typeof c.version === "number" ? TA.versionNumero(c.version) : TA.sonFichier;
}

/** La clé de l'installation : enregistrée le, révoquée le, ou aucune. */
function cleSous(i: Objet | null): string {
  if (!i) return TA.aucuneCle;
  if (i.revoquee != null) return TA.revoqueeLeJour(jour(i.revoquee));
  return TA.enregistreeLeJour(jour(i.enregistree));
}

export default async function PageInstallation({ params }: PageProps<"/admin/entreprises/[id]/installation">) {
  const { id } = await params;
  const a = await gardePage("clients.voir", id);
  const [r, toutes] = await Promise.all([ouRefus(atelier.installation(id)), ouRefus(atelier.installations())]);
  if (r instanceof RefusChamps) {
    if (r.statut === 404) notFound();
    return <Bandeau etat={r.statut === 409 ? "faint" : "accent"}>{r.message}</Bandeau>;
  }
  const i = estObjet(r.installation) ? r.installation : null;
  const gerer = peut(a, "installations.gerer");
  const maintenant = new Date();
  const version = i && estObjet(i.agent) && typeof i.agent.version === "string" && i.agent.version ? i.agent.version : null;
  const ordres = liste(r.ordres);
  const journal = liste(r.journal);
  return (
    <>
      {!(toutes instanceof RefusChamps) && !toutes.cle_pilotage && <Bandeau etat="warn">{TA.sansClePilotage}</Bandeau>}
      <Bloc>
        <HautBloc titre={TA.installationChezClient} />
        <LigneBloc gauche={<CaseLigne nom="cadenas" />} nom={TA.cleInstallation} sous={cleSous(i)}>
          {gerer && <GesteCle id={id} revocable={!!i && i.revoquee == null} />}
        </LigneBloc>
        <LigneBloc
          gauche={<CaseLigne nom="activite" />}
          nom={TA.dernierReleve}
          sous={i && typeof i.releve === "number" ? ilYa(i.releve, maintenant) : TA.jamais}
          droite={i && i.revoquee == null && i.silencieuse ? <span className="font-[500] text-warn">{TA.installationSilencieuse}</span> : undefined}
        />
        <LigneBloc gauche={<CaseLigne nom="document" />} nom={TA.image} sous={version ? TA.versionInstallee(version) : TA.inconnu}>
          {gerer && <ProposerImage id={id} />}
        </LigneBloc>
      </Bloc>
      {i && (
        <Bloc>
          <HautBloc titre={TA.etat} />
          <CleValeur cle={TA.pilotage}>{typeof i.pilotage === "string" ? (TA.modesPilotage[i.pilotage] ?? i.pilotage) : TA.inconnu}</CleValeur>
          <CleValeur cle={TA.accordClient}>{ouiNon(i.accord)}</CleValeur>
          <CleValeur cle={TA.misesAJour}>{i.mises_a_jour === true ? TA.misesAJourPilote : i.mises_a_jour === false ? TA.misesAJourClient : TA.inconnu}</CleValeur>
          <CleValeur cle={TA.agentInstallation}>{agent(i.agent)}</CleValeur>
          <CleValeur cle={TA.versionServie}>{versionServie(i.configuration)}</CleValeur>
          <CleValeur cle={TA.ecart}>{i.ecart === true ? <span className="text-warn">{TA.ecart}</span> : i.ecart === false ? TA.aucunEcart : TA.inconnu}</CleValeur>
          <CleValeur cle={TA.licence}>{licence(i.agent)}</CleValeur>
          <CleValeur cle={TA.empreinteCle}><span className="wrap-anywhere">{texte(i.cle)}</span></CleValeur>
        </Bloc>
      )}
      <Bloc>
        <HautBloc titre={TA.ordresCourt} />
        {ordres.length ? (
          ordres.map((o, n) => (
            <LigneBloc
              key={`${String(o.numero ?? "")}-${n}`}
              gauche={<CaseLigne nom="envoyer" />}
              nom={(typeof o.genre === "string" ? (TA.genresOrdre[o.genre] ?? o.genre) : TA.inconnu) + (o.version != null ? ` ${String(o.version)}` : "")}
              sous={[
                etatPilotage(o.etat),
                TA.deposeLeA(moment(o.cree)),
                ...(o.maj != null ? [TA.majLeA(moment(o.maj))] : []),
                ...(o.expire != null ? [TA.expireLeA(moment(o.expire))] : []),
                ...(typeof o.detail === "string" && o.detail ? [o.detail] : []),
              ].join(", ")}
              droite={<span className="text-faint">{TA.ordreNumero(texte(String(o.numero ?? "")))}</span>}
            />
          ))
        ) : (
          <p className="m-0 py-2 text-[14px] text-faint">{TA.videOrdres}</p>
        )}
      </Bloc>
      <Bloc>
        <HautBloc titre={TA.journalPilotageCourt} />
        {journal.length ? (
          journal.map((l, n) => (
            <LigneBloc
              key={n}
              gauche={<CaseLigne nom="journal" />}
              nom={etatPilotage(l.evenement)}
              sous={[moment(l.quand), ...(typeof l.numero === "number" ? [TA.ordreN(String(l.numero))] : []), ...(typeof l.detail === "string" && l.detail ? [l.detail] : [])].join(", ")}
            />
          ))
        ) : (
          <p className="m-0 py-2 text-[14px] text-faint">{TA.videJournalPilotage}</p>
        )}
      </Bloc>
    </>
  );
}

export const instant = false;
