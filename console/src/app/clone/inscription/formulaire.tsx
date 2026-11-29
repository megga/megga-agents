"use client";

import { CheckIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { BOUTON, CHAMP, ETIQUETTE, Erreur, TITRE_CARTE } from "@/components/clone/carte";
import { BoutonsFournisseurs, LogoFournisseur, Ou } from "@/components/connexion/fournisseurs";
import { HautBas } from "@/components/console/icones";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Fournisseur } from "@/lib/fournisseurs";
import { TC } from "@/lib/textes-clone";

// L'inscription d'un clone (lot C1.4b ; toile Connexion du 29.11.2026), en deux temps :
// 1. Google, Microsoft, Apple, ou l'e-mail et le mot de passe ;
// 2. « Presque fini » : le prénom, le pays, la majorité et les accords ; puis « Créer votre clone ? », le code reçu à l'adresse
//    quand elle n'est pas garantie (l'e-mail, Microsoft, un compte Google hors Gmail et Workspace), et la naissance du clone.
// Un compte né d'un fournisseur (compte) commence au deuxième temps, avec son adresse et son prénom ; « Changer de compte »
// l'efface (aucun accord n'a été donné) et ramène au premier.

type Pays = { code: string; nom: string };

/** Un compte né de Google, Microsoft ou Apple, qui attend « Presque fini ». */
export type CompteEnAttente = { courriel: string; fournisseur: Fournisseur | null; prenom: string; garantie: boolean };

/** Une case à cocher sobre : la case et son libellé, cliquables ensemble. */
function Case({ id, coche, onChange, children }: { id: string; coche: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-start gap-2.5 text-[13.5px] leading-snug text-ink">
      <input id={id} type="checkbox" checked={coche} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-[#D2372D]" />
      <span>{children}</span>
    </label>
  );
}

/** La rangée des actions : le lien discret à gauche, le bouton à droite (règle de Julien du 27.11.2026). */
function Actions({ lien, children }: { lien?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="mt-1 flex flex-wrap-reverse items-center gap-3">
      {lien}
      <span className="ml-auto">{children}</span>
    </div>
  );
}

const PRINCIPAL = "h-9 rounded-full px-3 text-[14px] font-medium";
const LIEN = "mr-auto text-[13.5px] font-bold text-ink hover:underline";

export function FormulaireClone({ pays, fournisseurs = [], compte = null, erreur: erreurInitiale = null }: {
  pays: Pays[];
  fournisseurs?: Fournisseur[];
  compte?: CompteEnAttente | null;
  /** La phrase d'une erreur au retour d'un fournisseur. */
  erreur?: string | null;
}) {
  const [prenom, setPrenom] = useState(compte?.prenom ?? "");
  const [courriel, setCourriel] = useState(compte?.courriel ?? "");
  const [motDePasse, setMotDePasse] = useState("");
  const [choix, setChoix] = useState<Pays | null>(null);
  const [majeur, setMajeur] = useState(false);
  const [traitement, setTraitement] = useState(false);
  const [comptes, setComptes] = useState(false);
  const [ue, setUe] = useState(false);
  const [erreur, setErreur] = useState<string | null>(erreurInitiale);
  const [envoi, setEnvoi] = useState(false);
  const [attente, setAttente] = useState(false);
  // identifiants, puis presque (« Presque fini »), puis confirmation (« Créer votre clone ? »), puis le code reçu par e-mail.
  const [etape, setEtape] = useState<"identifiants" | "presque" | "code">(compte ? "presque" : "identifiants");
  const [confirmer, setConfirmer] = useState(false);
  const [code, setCode] = useState("");
  const router = useRouter();
  // Le code MEGGA : toujours par e-mail ; après un fournisseur, seulement si l'adresse n'est pas garantie.
  const avecCode = !compte || !compte.garantie;

  function suite(e: React.FormEvent) {
    e.preventDefault();
    setErreur(null);
    if (motDePasse.length < 8) return setErreur(TC.erreurMotDePasseCourt);
    setEtape("presque");
  }

  function valider(e: React.FormEvent) {
    e.preventDefault();
    setErreur(null);
    if (!choix) return setErreur(TC.erreurChamps);
    if (!majeur) return setErreur(TC.erreurMajeur);
    if (!traitement || !comptes) return setErreur(TC.erreurAccords);
    setConfirmer(true);
  }

  /** Le code de vérification, envoyé à l'adresse ; la réponse ne dit rien de plus. */
  async function demanderCode(): Promise<boolean> {
    setErreur(null);
    setEnvoi(true);
    const r = await fetch("/api/clone/code", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ courriel }) }).catch(() => null);
    setEnvoi(false);
    if (r?.status === 204) return true;
    const corps = (await r?.json().catch(() => ({}))) as { erreur?: string };
    setErreur(corps.erreur ?? TC.erreurGenerale);
    return false;
  }

  async function creer(e?: React.FormEvent) {
    e?.preventDefault();
    if (!choix) return;
    setErreur(null);
    setEnvoi(true);
    const accords = { pays: choix.code, majeur, accordTraitement: traitement, accordComptes: comptes, accordUe: ue };
    const r = await fetch(compte ? "/api/clone/inscription/fournisseur" : "/api/clone/inscription", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(compte ? { prenom, code, ...accords } : { prenom, courriel, motDePasse, code, ...accords }),
    }).catch(() => null);
    const corps = (await r?.json().catch(() => ({}))) as { suite?: string; erreur?: string; attente?: boolean };
    if (r?.status === 202 && corps.attente) {
      setAttente(true);
      setEnvoi(false);
      return;
    }
    if (!r?.ok || !corps.suite) {
      setErreur(corps.erreur ?? TC.erreurGenerale);
      setEnvoi(false);
      return;
    }
    router.replace(corps.suite);
    router.refresh();
  }

  /** « Changer de compte » : un compte né d'un fournisseur est effacé (aucun accord donné) ; sinon, retour à l'e-mail. */
  async function changerDeCompte() {
    if (!compte) return (setErreur(null), setEtape("identifiants"));
    setEnvoi(true);
    await fetch("/api/clone/inscription/fournisseur", { method: "DELETE" }).catch(() => null);
    // La session vient de se fermer : la page se refait à neuf, sans compte.
    router.replace("/clone/inscription");
    router.refresh();
  }

  if (attente) return <p className="m-0 text-center text-[15px] font-semibold text-ink">{TC.listeAttente}</p>;

  if (etape === "code")
    return (
      <>
        <h1 className={TITRE_CARTE}>{TC.titre}</h1>
        <form onSubmit={creer} className="flex flex-col gap-3.5">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="code-courriel" className={ETIQUETTE}>{TC.codeCourrielTitre}</Label>
            <Input id="code-courriel" required autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} onChange={(e) => setCode(e.target.value)} className={CHAMP} />
          </div>
          <Erreur texte={erreur} />
          <Button type="submit" disabled={envoi} aria-live="polite" className={BOUTON}>{envoi ? TC.creation : TC.creer}</Button>
          <button type="button" disabled={envoi} className="mt-1 text-center text-[13.5px] font-bold text-ink hover:underline" onClick={() => void demanderCode()}>
            {TC.renvoyer}
          </button>
        </form>
      </>
    );

  if (etape === "identifiants")
    return (
      <>
        <h1 className={TITRE_CARTE}>{TC.titre}</h1>
        {fournisseurs.length > 0 && (
          <div className="mb-4 flex flex-col gap-4">
            <BoutonsFournisseurs fournisseurs={fournisseurs} retour="/clone/inscription" />
            <Ou />
          </div>
        )}
        <form onSubmit={suite} className="flex flex-col gap-3.5">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="courriel" className={ETIQUETTE}>{TC.courriel}</Label>
            <Input id="courriel" type="email" required autoComplete="email" value={courriel} onChange={(e) => setCourriel(e.target.value)} className={CHAMP} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="mot-de-passe" className={ETIQUETTE}>{TC.motDePasse}</Label>
            <Input id="mot-de-passe" type="password" required minLength={8} autoComplete="new-password" value={motDePasse} onChange={(e) => setMotDePasse(e.target.value)} className={CHAMP} />
          </div>
          <Erreur texte={erreur} />
          <Actions>
            <Button type="submit" className={PRINCIPAL}>{TC.continuer}</Button>
          </Actions>
          <p className="mt-2 mb-0 text-center text-[13.5px] text-muted-ink">
            {TC.dejaUnCompte}{" "}
            <a href="/connexion" className="font-bold text-ink hover:underline">{TC.seConnecter}</a>
          </p>
        </form>
      </>
    );

  return (
    <>
      <h1 className={TITRE_CARTE}>{TC.presqueFini}</h1>
      <form onSubmit={valider} className="flex flex-col gap-3.5">
        {/* Le compte choisi : son adresse, avec le logo de son fournisseur. */}
        <div className="flex max-w-full items-center gap-2.5 self-start rounded-full bg-hover py-1.5 pr-3.5 pl-1.5 text-[14px] font-medium text-ink" data-testid="compte-choisi">
          {compte?.fournisseur ? (
            <span className="grid size-6 flex-none place-items-center rounded-full bg-white">
              <LogoFournisseur fournisseur={compte.fournisseur} className="size-3.5" />
            </span>
          ) : (
            <span className="w-1" />
          )}
          <span className="truncate">{courriel}</span>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="prenom" className={ETIQUETTE}>{TC.prenom}</Label>
          <Input id="prenom" required maxLength={40} autoComplete="given-name" value={prenom} onChange={(e) => setPrenom(e.target.value)} className={CHAMP} />
        </div>
        <div className="flex flex-col gap-1.5">
          <span id="etiquette-pays" className={ETIQUETTE}>{TC.pays}</span>
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-labelledby="etiquette-pays valeur-pays"
              className="trait flex h-11 items-center justify-between rounded-xl bg-bg px-3.5 text-left text-[15px] text-ink"
            >
              <span id="valeur-pays" className={choix ? "" : "text-faint"}>{choix?.nom ?? TC.choisirPays}</span>
              <HautBas className="size-4 text-muted-ink" />
            </DropdownMenuTrigger>
            <DropdownMenuContent className="max-h-72 w-(--anchor-width) overflow-y-auto">
              {pays.map((p) => (
                <DropdownMenuItem key={p.code} onClick={() => setChoix(p)} className={choix?.code === p.code ? "font-bold" : ""}>
                  <span className="flex-1">{p.nom}</span>
                  {choix?.code === p.code && <CheckIcon className="size-4" />}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <div className="mt-1 flex flex-col gap-2.5">
          {choix?.code === "CH" && <Case id="ue" coche={ue} onChange={setUe}>{TC.accordUe}</Case>}
          <Case id="majeur" coche={majeur} onChange={setMajeur}>{TC.majeur}</Case>
          <Case id="traitement" coche={traitement} onChange={setTraitement}>{TC.accordTraitement}</Case>
          <Case id="comptes" coche={comptes} onChange={setComptes}>{TC.accordComptes}</Case>
        </div>
        <Erreur texte={erreur} />
        <Actions
          lien={
            <button type="button" disabled={envoi} className={LIEN} onClick={() => void changerDeCompte()}>
              {TC.changerDeCompte}
            </button>
          }
        >
          <Button type="submit" disabled={envoi} className={PRINCIPAL}>{avecCode ? TC.continuer : TC.creer}</Button>
        </Actions>
        <Dialog open={confirmer} onOpenChange={setConfirmer}>
          <DialogContent className="max-w-[360px] rounded-[24px]">
            <DialogTitle className="text-[17px] font-bold">{TC.creerConfirmer}</DialogTitle>
            <div className="mt-2 flex gap-2">
              <Button type="button" variant="outline" className="h-10 flex-1 rounded-full" onClick={() => setConfirmer(false)}>{TC.annuler}</Button>
              <Button
                type="button"
                disabled={envoi}
                className="h-10 flex-1 rounded-full font-bold"
                onClick={async () => {
                  if (!avecCode) {
                    setConfirmer(false);
                    return creer();
                  }
                  const ok = await demanderCode();
                  setConfirmer(false);
                  if (ok) setEtape("code");
                }}
              >
                {TC.creer}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </form>
    </>
  );
}
