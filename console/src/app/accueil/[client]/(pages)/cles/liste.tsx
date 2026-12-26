import { Bandeau } from "@/components/admin/erreurs";
import { accueil } from "@/lib/accueil";
import { ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { TA } from "@/lib/admin/textes";
import { adresseApi, clesEnService } from "@/lib/cles-client";
import { T } from "@/lib/textes";
import { EcranCles } from "./cles";

/** Les clés, lues dans la base de l'agent, qui se réveille s'il dormait : la page montre son titre sans les attendre. */
export async function ListeCles({ client }: { client: string }) {
  const r = await ouRefus(accueil.cles(client));
  if (r instanceof RefusChamps) return r.statut === 409 ? <p className="m-0 text-[14.5px] text-muted-ink">{T.clesChezVous}</p> : <Bandeau>{T.serviceIndisponible}</Bandeau>;
  const cles = clesEnService(r).map((c) => ({ id: c.id, logiciel: c.logiciel, creeLe: c.cree === null ? null : TA.moment(c.cree).slice(0, 10) }));
  return <EcranCles client={client} adresse={adresseApi(client)} cles={cles} />;
}
