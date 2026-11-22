import { Bandeau } from "@/components/admin/erreurs";
import { Pastille } from "@/components/admin/pastille";
import { Tuile } from "@/components/admin/tuile";
import { Tete } from "@/components/console/tete";
import { accueil } from "@/lib/accueil";
import { ouRefus, RefusChamps } from "@/lib/admin/atelier";
import { TA } from "@/lib/admin/textes";
import { chiffresDe } from "@/lib/espace";
import { T } from "@/lib/textes";

// L'accueil d'un agent en service (lot E4.1) : son prénom, en ligne, et trois chiffres des 7 derniers jours, en tuiles de
// l'admin. Lus au nom du client : l'atelier ne lui rend jamais les coûts. Le suivi injoignable : pas de « en ligne », sa phrase.

const GRILLE = "grid grid-cols-[repeat(auto-fit,minmax(128px,1fr))] gap-3";

function Agent({ prenom, enLigne }: { prenom: string; enLigne: boolean }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <Tete couleur={0} yeux={0} className="w-11 flex-none" />
      <b className="truncate text-[17px] font-extrabold">{prenom}</b>
      {enLigne && <Pastille etat="ok" texte={T.enLigne} />}
    </div>
  );
}

export async function EnLigne({ client, prenom }: { client: string; prenom: string }) {
  const r = await ouRefus(accueil.suivi(client, 7));
  if (r instanceof RefusChamps) {
    return (
      <section className="flex flex-col gap-3">
        <Agent prenom={prenom} enLigne={false} />
        <Bandeau etat="warn">{r.message}</Bandeau>
      </section>
    );
  }
  const c = chiffresDe(r.activite);
  const valeur = (n: number | null, texte: (n: number) => string) => (n === null ? TA.inconnu : texte(n));
  return (
    <section className="flex flex-col gap-3">
      <Agent prenom={prenom} enLigne />
      <p className="m-0 text-[13px] text-muted-ink">{T.septJours}</p>
      <div className={GRILLE}>
        <Tuile titre={T.personnesServies} valeur={valeur(c.personnes, TA.nombre)} />
        <Tuile titre={T.messagesRepondus} valeur={valeur(c.messages, TA.nombre)} />
        <Tuile titre={T.delaiReponse} valeur={valeur(c.delai, TA.secondes)} />
      </div>
    </section>
  );
}

/** La forme de l'accueil d'un agent en service, le temps que son suivi réponde. */
export function AttenteEnLigne({ prenom }: { prenom: string }) {
  return (
    <section aria-busy="true" className="flex flex-col gap-3">
      <Agent prenom={prenom} enLigne={false} />
      <div className={GRILLE}>
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-[86px] animate-pulse rounded-2xl bg-hover" />
        ))}
      </div>
    </section>
  );
}
