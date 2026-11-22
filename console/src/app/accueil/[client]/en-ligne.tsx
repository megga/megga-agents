import { Bandeau } from "@/components/admin/erreurs";
import { Pastille } from "@/components/admin/pastille";
import { Tete } from "@/components/console/tete";
import { accueil } from "@/lib/accueil";
import { ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { TA } from "@/lib/admin/textes";
import { chiffresDe, enLigneDe } from "@/lib/espace";
import { T } from "@/lib/textes";

// L'accueil d'un agent en service (lot E4.1) : son prénom, en ligne, et trois chiffres des 7 derniers jours, aux tailles des
// tuiles de l'admin, dans une seule carte à trois colonnes (elle tient aussi sur un téléphone). Lus au nom du client :
// l'atelier ne lui rend jamais les coûts. Le suivi injoignable, ou une installation muette (ses chiffres seraient anciens) :
// ni « en ligne » ni chiffres, une phrase simple.

function Agent({ prenom, enLigne }: { prenom: string; enLigne: boolean }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <Tete couleur={0} yeux={0} className="w-11 flex-none" />
      <b className="truncate text-[17px] font-extrabold">{prenom}</b>
      {enLigne && <Pastille etat="ok" texte={T.enLigne} />}
    </div>
  );
}

function Chiffre({ titre, valeur }: { titre: string; valeur: string }) {
  return (
    <div className="flex min-w-0 flex-col justify-between gap-1 px-4 pt-3 pb-3.5 max-[760px]:px-3">
      <span className="text-[12.5px] font-semibold break-words text-muted-ink">{titre}</span>
      <b className="text-[26px] leading-tight font-extrabold tracking-[-0.02em] whitespace-nowrap text-ink tabular-nums max-[760px]:text-[20px] max-[400px]:text-[17px]">
        {valeur}
      </b>
    </div>
  );
}

export async function EnLigne({ client, prenom }: { client: string; prenom: string }) {
  const r = await ouRefus(accueil.suivi(client, 7));
  if (r instanceof RefusChamps || !enLigneDe(r)) {
    return (
      <section className="flex flex-col gap-3">
        <Agent prenom={prenom} enLigne={false} />
        <Bandeau etat="warn">{T.serviceIndisponible}</Bandeau>
      </section>
    );
  }
  const c = chiffresDe(r.activite);
  const valeur = (n: number | null, texte: (n: number) => string) => (n === null ? TA.inconnu : texte(n));
  return (
    <section className="flex flex-col gap-3">
      <Agent prenom={prenom} enLigne />
      <p className="m-0 text-[13px] text-muted-ink">{T.septJours}</p>
      <div className="trait grid grid-cols-3 rounded-2xl bg-bg">
        <Chiffre titre={T.personnesServies} valeur={valeur(c.personnes, TA.nombre)} />
        <Chiffre titre={T.messagesRepondus} valeur={valeur(c.messages, TA.nombre)} />
        <Chiffre titre={T.delaiReponse} valeur={valeur(c.delai, TA.secondes)} />
      </div>
    </section>
  );
}

/** La forme de l'accueil d'un agent en service, le temps que son suivi réponde. */
export function AttenteEnLigne({ prenom }: { prenom: string }) {
  return (
    <section aria-busy="true" className="flex flex-col gap-3">
      <Agent prenom={prenom} enLigne={false} />
      <p className="m-0 text-[13px] text-muted-ink">{T.septJours}</p>
      <div className="h-[86px] animate-pulse rounded-2xl bg-hover" />
    </section>
  );
}
