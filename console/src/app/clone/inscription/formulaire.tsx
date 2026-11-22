"use client";

import { CheckIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { BOUTON, CHAMP, ETIQUETTE, Erreur } from "@/components/clone/carte";
import { HautBas } from "@/components/console/icones";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TC } from "@/lib/textes-clone";

type Pays = { code: string; nom: string };

/** Une case à cocher sobre : la case et son libellé, cliquables ensemble. */
function Case({ id, coche, onChange, children }: { id: string; coche: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-start gap-2.5 text-[13.5px] leading-snug text-ink">
      <input id={id} type="checkbox" checked={coche} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-[#D2372D]" />
      <span>{children}</span>
    </label>
  );
}

export function FormulaireClone({ pays }: { pays: Pays[] }) {
  const [prenom, setPrenom] = useState("");
  const [courriel, setCourriel] = useState("");
  const [motDePasse, setMotDePasse] = useState("");
  const [choix, setChoix] = useState<Pays | null>(null);
  const [majeur, setMajeur] = useState(false);
  const [traitement, setTraitement] = useState(false);
  const [comptes, setComptes] = useState(false);
  const [ue, setUe] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [attente, setAttente] = useState(false);
  const router = useRouter();

  async function valider(e: React.FormEvent) {
    e.preventDefault();
    setErreur(null);
    if (!choix) return setErreur(TC.erreurChamps);
    if (motDePasse.length < 8) return setErreur(TC.erreurMotDePasseCourt);
    if (!majeur) return setErreur(TC.erreurMajeur);
    if (!traitement || !comptes) return setErreur(TC.erreurAccords);
    setEnvoi(true);
    const r = await fetch("/api/clone/inscription", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ prenom, courriel, motDePasse, pays: choix.code, majeur, accordTraitement: traitement, accordComptes: comptes, accordUe: ue }),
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

  if (attente) return <p className="m-0 text-center text-[15px] font-semibold text-ink">{TC.erreurIndisponible}</p>;

  return (
    <form onSubmit={valider} className="flex flex-col gap-3.5">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="prenom" className={ETIQUETTE}>{TC.prenom}</Label>
        <Input id="prenom" required maxLength={40} autoComplete="given-name" value={prenom} onChange={(e) => setPrenom(e.target.value)} className={CHAMP} />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="courriel" className={ETIQUETTE}>{TC.courriel}</Label>
        <Input id="courriel" type="email" required autoComplete="email" value={courriel} onChange={(e) => setCourriel(e.target.value)} className={CHAMP} />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="mot-de-passe" className={ETIQUETTE}>{TC.motDePasse}</Label>
        <Input id="mot-de-passe" type="password" required minLength={8} autoComplete="new-password" value={motDePasse} onChange={(e) => setMotDePasse(e.target.value)} className={CHAMP} />
      </div>
      <div className="flex flex-col gap-1.5">
        <span id="etiquette-pays" className={ETIQUETTE}>{TC.pays}</span>
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={choix ? `${TC.pays} : ${choix.nom}` : TC.pays}
            className="trait flex h-11 items-center justify-between rounded-xl bg-bg px-3.5 text-left text-[15px] text-ink"
          >
            <span className={choix ? "" : "text-faint"}>{choix?.nom ?? TC.choisirPays}</span>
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
      <Button type="submit" disabled={envoi} aria-live="polite" className={BOUTON}>
        {envoi ? TC.creation : TC.creer}
      </Button>
      <p className="mt-2 mb-0 text-center text-[13.5px] text-muted-ink">
        {TC.dejaUnCompte}{" "}
        <a href="/connexion" className="font-bold text-ink hover:underline">{TC.seConnecter}</a>
      </p>
    </form>
  );
}
