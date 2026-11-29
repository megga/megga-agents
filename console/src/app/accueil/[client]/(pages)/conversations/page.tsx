import { notFound } from "next/navigation";
import Link from "next/link";
import { Bandeau } from "@/components/admin/erreurs";
import { Tableau } from "@/components/admin/tableau";
import { accueil, ficheDuRendu, gardeEspace, LIMITE_CONVERSATIONS } from "@/lib/accueil";
import { atelierBranche, ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { TA } from "@/lib/admin/textes";
import { cheminEspace, PERSONNE } from "@/lib/espace";
import { T } from "@/lib/textes";

// Les conversations du client (lot E4.2) : les personnes qui ont écrit à son agent, la plus récente d'abord ; ?p= ouvre les
// derniers échanges avec l'une d'elles. MEGGA ne lit jamais une conversation : l'écran n'existe que pour un compte du client
// (un externe), jamais pour l'équipe de MEGGA, même superadmin, qui agit pourtant au nom du client dans l'atelier. Lues au
// nom du client ; hors Cloudflare, elles ne quittent pas l'installation (409 de l'atelier).

type Message = { quand: number | null; sens: string; genre: string; texte: string };

function Echanges({ personne, messages }: { personne: string; messages: Message[] }) {
  return (
    <section className="trait flex min-w-0 flex-col gap-3 rounded-2xl bg-bg px-5 pt-4 pb-5">
      <h2 className="m-0 text-[18px] font-extrabold break-all">{personne}</h2>
      {messages.length === 0 && <p className="m-0 text-[13.5px] text-muted-ink">{T.videMessages}</p>}
      {messages.map((m, i) => {
        const envoye = m.sens === "envoye";
        const genre = Object.hasOwn(T.genresMessage, m.genre) ? T.genresMessage[m.genre] : null;
        return (
          <div key={i} className={"flex max-w-[75%] flex-col gap-1 max-[760px]:max-w-[90%] " + (envoye ? "self-end items-end" : "self-start")}>
            <div className={"rounded-[20px] px-4 py-2.5 whitespace-pre-wrap wrap-anywhere " + (envoye ? "bg-hover" : "trait bg-bg")}>
              <span className="sr-only">{envoye ? T.envoye : T.recu} </span>
              {m.texte}
            </div>
            <span className="text-[12px] text-faint">{genre ? `${genre}, ${TA.moment(m.quand)}` : TA.moment(m.quand)}</span>
          </div>
        );
      })}
    </section>
  );
}

export default async function ConversationsEspace({ params, searchParams }: PageProps<"/accueil/[client]/conversations">) {
  const { client } = await params;
  const a = await gardeEspace(client);
  if (!a.externe) notFound();
  if (!atelierBranche()) notFound();
  const p = (await searchParams).p;
  const choisie = typeof p === "string" && PERSONNE.test(p) ? p : null;
  const titre = <h1 className="m-0 text-[26px] font-extrabold tracking-[-0.02em]">{T.menuConversations}</h1>;
  const c = await ouRefus(ficheDuRendu(client));
  if (c instanceof RefusChamps && c.statut === 404) notFound();
  if (!(c instanceof RefusChamps) && c.version_en_service == null) {
    return (
      <>
        {titre}
        <Bandeau etat="faint">{T.conversationsAvantService}</Bandeau>
      </>
    );
  }
  const [liste, vue] = await Promise.all([ouRefus(accueil.conversations(client)), choisie ? ouRefus(accueil.echanges(client, choisie)) : null]);
  if (liste instanceof RefusChamps) {
    if (liste.statut === 404) notFound();
    return (
      <>
        {titre}
        <Bandeau etat={liste.statut === 409 ? "faint" : "accent"}>{liste.statut === 409 ? T.conversationsChezVous : T.serviceIndisponible}</Bandeau>
      </>
    );
  }
  const lien = (personne: string) => `${cheminEspace(client, "conversations")}?p=${encodeURIComponent(personne)}`;
  return (
    <>
      {titre}
      {vue instanceof RefusChamps && vue.statut !== 400 && vue.statut !== 404 && <Bandeau>{T.serviceIndisponible}</Bandeau>}
      {vue && !(vue instanceof RefusChamps) && <Echanges personne={vue.personne} messages={vue.messages} />}
      <Tableau
        colonnes={[T.personne, T.nombreMessages, T.dernierMessage]}
        vide={T.videConversations}
        replier={[1, 2]}
        lignes={liste.conversations.map((x) => [
          PERSONNE.test(x.personne) ? (
            <Link key="personne" href={lien(x.personne)} aria-current={x.personne === choisie ? "page" : undefined}
              className="font-bold break-all text-ink hover:underline aria-[current=page]:underline">
              {x.personne}
            </Link>
          ) : (
            <b key="personne" className="font-bold break-all">{x.personne}</b>
          ),
          <span key="messages" className="tabular-nums">{TA.nombre(x.messages)}</span>,
          <span key="derniere" className="whitespace-nowrap">{TA.moment(x.derniere)}</span>,
        ])}
      />
      {liste.conversations.length >= LIMITE_CONVERSATIONS && <p className="m-0 text-[13px] text-muted-ink">{T.plusRecentes(LIMITE_CONVERSATIONS)}</p>}
    </>
  );
}

export const instant = false;
