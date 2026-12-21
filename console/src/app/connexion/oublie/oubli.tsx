"use client";

import Link from "next/link";
import { useState } from "react";
import { EntreeClone } from "@/components/clone/entree";
import { Actions, BOUTON, CHAMP, CHAMP_15, CONTOUR, CONTOUR_BOUTON, ETIQUETTE, ETIQUETTE_TOILE, Erreur, LIEN } from "@/components/clone/entree-styles";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TA } from "@/lib/admin/textes";
import { TC } from "@/lib/textes-clone";

// Le mot de passe oublié (docs/clone-agent/24, étape 4) : le courriel, puis le code reçu et le nouveau mot de passe. Après,
// tous les appareils sont déconnectés ; la connexion demande toujours la clé d'accès ou le code de l'application.
// Le premier temps est aux mesures de la toile (C. Mot de passe oublié : Kumo et Brio) : le titre au milieu, 20 px entre les
// blocs de la carte, le bleu du bouton sur ses 36 px (Button lui laissait un liseré transparent), et « Retour à la connexion »
// sous la carte. Les deux temps suivants (C bis, C ter) gardent leur forme.

type Etape = "courriel" | "code" | "fait";

export function Oubli() {
  const [etape, setEtape] = useState<Etape>("courriel");
  const [courriel, setCourriel] = useState("");
  const [code, setCode] = useState("");
  const [nouveau, setNouveau] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);

  /** Un geste à la route ; true s'il a réussi, sinon le refus est dit à l'écran. */
  async function geste(corps: Record<string, unknown>): Promise<boolean> {
    setEnvoi(true);
    setErreur(null);
    try {
      const r = await fetch("/api/clone/mot-de-passe-oublie", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...corps, courriel }) });
      if (r.ok) return true;
      const c = (await r.json().catch(() => ({}))) as { erreur?: string };
      setErreur(c.erreur ?? TC.erreurGenerale);
      return false;
    } catch {
      setErreur(TC.erreurGenerale);
      return false;
    } finally {
      setEnvoi(false);
    }
  }

  async function demander(e?: React.FormEvent) {
    e?.preventDefault();
    if (await geste({ geste: "demander" })) {
      setCode("");
      setEtape("code");
    }
  }

  async function changer(e: React.FormEvent) {
    e.preventDefault();
    setErreur(null);
    if (nouveau !== confirmation) return setErreur(TA.confirmationDifferente);
    if (await geste({ geste: "changer", code, nouveau })) setEtape("fait");
  }

  const champMotDePasse = (id: string, titre: string, valeur: string, changerValeur: (v: string) => void) => (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id} className={ETIQUETTE}>{titre}</Label>
      <Input id={id} type="password" required autoComplete="new-password" value={valeur} onChange={(e) => changerValeur(e.target.value)} className={CHAMP} />
    </div>
  );
  if (etape === "fait")
    return (
      <EntreeClone scene="oubli" titre={TC.oubliTitre}>
        <div className="flex flex-col gap-3.5">
          <p role="status" className="m-0 text-[15px] font-medium text-ink">{TC.oubliFait}</p>
          <Actions>
            <Link href="/connexion" className={`${BOUTON} inline-flex items-center`}>
              {TC.seConnecter}
            </Link>
          </Actions>
        </div>
      </EntreeClone>
    );

  if (etape === "code")
    return (
      <EntreeClone scene="oubli" titre={TC.oubliTitre}>
        <form onSubmit={changer} className="flex flex-col gap-3.5">
          <p role="status" className="m-0 text-[15px] leading-6 text-muted-ink">{TC.oubliCodeParti(courriel.trim())}</p>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="code" className={ETIQUETTE}>{TC.codeCourrielTitre}</Label>
            <Input id="code" required autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={14} value={code} onChange={(e) => setCode(e.target.value)} className={CHAMP} />
          </div>
          {champMotDePasse("nouveau", TA.nouveauMotDePasse, nouveau, setNouveau)}
          {champMotDePasse("confirmation", TA.confirmerMotDePasse, confirmation, setConfirmation)}
          <Erreur texte={erreur} />
          <Actions
            lien={
              <button type="button" disabled={envoi} className={LIEN} onClick={() => void demander()}>
                {TC.renvoyer}
              </button>
            }
          >
            <Button type="submit" disabled={envoi} className={BOUTON}>{TC.oubliChanger}</Button>
          </Actions>
        </form>
      </EntreeClone>
    );

  return (
    <EntreeClone
      scene="oubli"
      titre={TC.oubliTitre}
      titreCentre
      bas={
        // Comme la toile (.lien) : rien ne change au survol.
        <Link href="/connexion" className={`${LIEN} ${CONTOUR} hover:no-underline!`}>
          {TC.oubliRetour}
        </Link>
      }
    >
      <form onSubmit={demander} className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <Label htmlFor="courriel" className={ETIQUETTE_TOILE}>{TC.courriel}</Label>
          <Input id="courriel" type="email" required autoFocus autoComplete="email" value={courriel} onChange={(e) => setCourriel(e.target.value)} className={CHAMP_15} />
        </div>
        <Erreur texte={erreur} />
        <Actions>
          <Button type="submit" disabled={envoi} className={`${BOUTON} ${CONTOUR_BOUTON} border-0!`}>{TC.oubliRecevoir}</Button>
        </Actions>
      </form>
    </EntreeClone>
  );
}
