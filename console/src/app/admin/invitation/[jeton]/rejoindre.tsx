"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { BasEquipe, BOUTON2_EQUIPE, BOUTON_EQUIPE, CHAMP_EQUIPE, ErreurEquipe, ETIQUETTE_EQUIPE, SOUS_TITRE_EQUIPE } from "@/components/admin/cadre-equipe";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { etatInvitation } from "@/lib/admin/invitations";
import { TA } from "@/lib/admin/textes";
import { authClient } from "@/lib/auth-client";
import { T } from "@/lib/textes";

/** Le nom de l'en-tête que lit le serveur (ENTETE_INVITATION, auth.ts, côté serveur seulement). */
const ENTETE_INVITATION = "x-megga-invitation-token";

type Etat = ReturnType<typeof etatInvitation>;

/**
 * Le jeton, gardé le temps d'aller se connecter : dans cet onglet seulement, jamais mis dans une adresse de retour (il
 * partirait vers Google ou Microsoft). /admin/invitation le relit puis l'efface. Il ne part au serveur que dans le corps
 * de l'acceptation (POST /api/admin/invitation) et, à l'inscription, dans l'en-tête ENTETE_INVITATION : en mode invitation,
 * le serveur ne crée le compte qu'avec lui (auth.ts).
 */
export const CLE_JETON = "megga.admin.invitation";

/** La phrase d'un refus de Better Auth à l'inscription. */
function erreurInscription(code: string | undefined): string {
  if (code?.startsWith("USER_ALREADY_EXISTS")) return TA.courrielDejaInscrit;
  if (code === "PASSWORD_TOO_SHORT") return TA.motDePasseCourt;
  if (code === "INSCRIPTION_SUR_INVITATION") return T.inscriptionSurInvitation;
  return TA.erreurInterne;
}

/**
 * Ce que montre la page d'une invitation, sous son titre (cadre.tsx). courriel : celui de l'invitation (vide si elle n'est
 * plus valable) ; c'est le seul que l'inscription accepte ici. equipe : un membre de MEGGA, sur l'admin ; « Se connecter »
 * mène alors à l'entrée de l'équipe, sinon à la connexion des clients, et revient ici dans les deux cas.
 */
export function Rejoindre({ etat, jeton, courriel, equipe }: { etat: Etat; jeton: string; courriel: string; equipe: boolean }) {
  const router = useRouter();
  const [nom, setNom] = useState("");
  const [motDePasse, setMotDePasse] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);

  async function rejoindre(): Promise<boolean> {
    const r = await fetch("/api/admin/invitation", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jeton }),
    });
    if (r.ok) {
      // L'arrivée décidée par la route : l'espace du client (app.megga.ai) ou l'admin (console.megga.ai).
      const { arrivee } = (await r.json().catch(() => ({}))) as { arrivee?: unknown };
      const cible = typeof arrivee === "string" && (arrivee.startsWith("/") || /^https?:\/\//.test(arrivee)) ? arrivee : "/admin";
      if (cible.startsWith("/")) {
        router.replace(cible);
        router.refresh();
      } else window.location.assign(cible);
      return true;
    }
    const corps = await r.json().catch(() => ({}));
    setErreur(corps.erreur || TA.erreurInterne);
    return false;
  }

  async function agir(faire: () => Promise<boolean>) {
    setErreur(null);
    setEnvoi(true);
    try {
      if (!(await faire())) setEnvoi(false);
    } catch {
      setErreur(TA.erreurInterne);
      setEnvoi(false);
    }
  }

  async function inscrire(e: React.FormEvent) {
    e.preventDefault();
    if (motDePasse.length < 8) return setErreur(TA.motDePasseCourt);
    await agir(async () => {
      const { error } = await authClient.signUp.email(
        { name: nom.trim(), email: courriel, password: motDePasse },
        { headers: { [ENTETE_INVITATION]: jeton } },
      );
      if (error) {
        setErreur(erreurInscription(error.code));
        return false;
      }
      const rejoint = await rejoindre();
      if (!rejoint) router.refresh(); // le compte existe : la page se relit avec sa session, sans rester en « sans session »
      return rejoint;
    });
  }

  function garderJeton() {
    try {
      sessionStorage.setItem(CLE_JETON, jeton);
    } catch {
      // sans stockage, le retour de la connexion montrera l'invitation comme invalide : rouvrir le lien suffit
    }
  }

  const champ = "h-11 rounded-xl bg-bg px-3.5 text-[15px] text-ink placeholder:text-faint";

  async function sortir() {
    await authClient.signOut();
    router.refresh(); // la page se relit sans session : créer son compte ou se connecter
  }

  if (equipe)
    return (
      <>
        <p className={SOUS_TITRE_EQUIPE}>{etat === "invalide" ? TA.invitationInvalide : TA.invitationPour(courriel)}</p>

        {etat === "rejoindre" && (
          <BasEquipe>
            <button type="button" disabled={envoi} onClick={() => agir(rejoindre)} className={BOUTON_EQUIPE}>
              {TA.rejoindre}
            </button>
          </BasEquipe>
        )}

        {etat === "autre_courriel" && (
          <>
            <p className="m-0 text-[14.5px] leading-[22px] font-[500] text-ink">{TA.autreCourriel}</p>
            <BasEquipe>
              <button type="button" onClick={sortir} className={BOUTON2_EQUIPE}>
                {TA.seDeconnecter}
              </button>
            </BasEquipe>
          </>
        )}

        {etat === "sans_session" && (
          <form onSubmit={inscrire} className="flex flex-col gap-3.5">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="invitation-nom" className={ETIQUETTE_EQUIPE}>{TA.votreNom}</Label>
              <input id="invitation-nom" required maxLength={120} autoComplete="name" value={nom} onChange={(e) => setNom(e.target.value)} className={CHAMP_EQUIPE} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="invitation-courriel" className={ETIQUETTE_EQUIPE}>{TA.courriel}</Label>
              <input id="invitation-courriel" type="email" readOnly value={courriel} className={CHAMP_EQUIPE} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="invitation-mot-de-passe" className={ETIQUETTE_EQUIPE}>{TA.motDePasse}</Label>
              <input
                id="invitation-mot-de-passe"
                type="password"
                required
                autoComplete="new-password"
                value={motDePasse}
                onChange={(e) => setMotDePasse(e.target.value)}
                className={CHAMP_EQUIPE}
              />
            </div>
            <ErreurEquipe texte={erreur} />
            <div className="mt-2">
              <BasEquipe
                gauche={
                  <span className="text-[14px] text-muted-ink">
                    {TA.dejaUnCompte}{" "}
                    <Link href="/admin/connexion?retour=/admin/invitation" onClick={garderJeton} className="font-[500] text-ink hover:underline">
                      {TA.seConnecter}
                    </Link>
                  </span>
                }
              >
                <button type="submit" disabled={envoi} className={BOUTON_EQUIPE}>
                  {TA.creerEtRejoindre}
                </button>
              </BasEquipe>
            </div>
          </form>
        )}

        {etat !== "sans_session" && <ErreurEquipe texte={erreur} />}
      </>
    );

  return (
    <>
      {etat === "invalide" && <p className="m-0 text-center text-[14.5px] text-muted-ink">{TA.invitationInvalide}</p>}

      {etat !== "invalide" && <p className="mt-0 mb-5 text-center text-[14.5px] break-words text-muted-ink">{TA.invitationPour(courriel)}</p>}

      {etat === "rejoindre" && (
        <Button type="button" disabled={envoi} onClick={() => agir(rejoindre)} className="h-11 w-full rounded-full text-[15px] font-bold">
          {TA.rejoindre}
        </Button>
      )}

      {etat === "autre_courriel" && (
        <>
          <p className="mt-0 mb-4 text-center text-[14px] font-semibold text-ink">{TA.autreCourriel}</p>
          <Button type="button" variant="outline" onClick={sortir} className="h-11 w-full rounded-full text-[14.5px] font-semibold">
            {TA.seDeconnecter}
          </Button>
        </>
      )}

      {etat === "sans_session" && (
        <>
          <form onSubmit={inscrire} className="flex flex-col gap-3.5">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="invitation-nom" className="text-[13px] font-semibold text-muted-ink">{TA.votreNom}</Label>
              <Input id="invitation-nom" required maxLength={120} autoComplete="name" value={nom} onChange={(e) => setNom(e.target.value)} className={champ} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="invitation-courriel" className="text-[13px] font-semibold text-muted-ink">{TA.courriel}</Label>
              <Input id="invitation-courriel" type="email" readOnly value={courriel} className={champ + " bg-side text-muted-ink"} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="invitation-mot-de-passe" className="text-[13px] font-semibold text-muted-ink">{TA.motDePasse}</Label>
              <Input
                id="invitation-mot-de-passe"
                type="password"
                required
                autoComplete="new-password"
                value={motDePasse}
                onChange={(e) => setMotDePasse(e.target.value)}
                className={champ}
              />
            </div>
            <Button type="submit" disabled={envoi} className="mt-1 h-11 rounded-full text-[15px] font-bold">
              {TA.creerEtRejoindre}
            </Button>
          </form>
          <p className="mt-5 mb-0 text-center text-[13.5px] text-muted-ink">
            {TA.dejaUnCompte}{" "}
            <Link href="/connexion?retour=/admin/invitation" onClick={garderJeton} className="font-bold text-ink hover:underline">
              {TA.seConnecter}
            </Link>
          </p>
        </>
      )}

      {erreur && (
        <p role="alert" className="mt-4 mb-0 text-center text-[13.5px] font-semibold text-marque">
          {erreur}
        </p>
      )}
    </>
  );
}
