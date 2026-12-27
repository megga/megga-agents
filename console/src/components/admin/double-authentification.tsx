"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { renderSVG } from "uqr";
import { useDemande } from "@/components/admin/demande";
import { ErreursChamps, Fait } from "@/components/admin/erreurs";
import { cadre, champ, etiquette, titreBloc } from "@/components/admin/formulaire";
import { AppuiLong } from "@/components/ui/appui-long";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TS } from "@/lib/admin/textes-securite";
import { authClient } from "@/lib/auth-client";
import { cleDe } from "@/lib/cle-totp";
import { type Facteurs, DERNIER_FACTEUR, PREUVE_ATTENDUE } from "@/lib/preuve";
import { useHabitsCompte } from "@/components/compte/habits";
import { FenetrePreuve } from "@/components/compte/preuve";

// La double authentification dans Mon compte (lot C1.4c) : proposée, jamais imposée. Activer : le mot de passe, le code QR
// et le premier code, puis les codes de secours ; les autres appareils sont alors déconnectés (une session déjà ouverte ailleurs
// n'a pas donné de code). Retirer : le mot de passe. Chaque geste se confirme. Un compte qui a déjà un facteur fort (une clé
// d'accès, ce code) donne d'abord sa preuve, si la dernière a plus de 10 minutes (lib/auth.ts, exigerPreuve).

/** L'habit de la console ; le logiciel du clone donne le sien (components/compte/habits.tsx). */
const CONSOLE = {
  cadre,
  titre: titreBloc,
  etiquette,
  champ,
  bouton: "rounded-full bg-bleu px-4 py-2 text-[14px] font-bold text-on-bleu disabled:bg-eteint-fond disabled:text-eteint-texte",
  bouton2: "rounded-full px-4 py-2 text-[14px] font-semibold text-ink hover:bg-hover",
  codes: "trait m-0 grid max-w-[360px] list-none grid-cols-2 gap-x-4 gap-y-1.5 rounded-2xl p-4 font-mono text-[14px] text-ink select-all",
};

/**
 * motDePasse à false : un compte sans mot de passe (né de Google, Microsoft ou Apple) active ou retire la double authentification
 * sans en donner (lib/auth.ts, allowPasswordless) ; la preuve d'identité reste demandée.
 */
export function DoubleAuthentification({ active, facteurs = { cle: false, code: active }, parCourriel = false, routePreuve, motDePasse: avecMotDePasse = true }: {
  active: boolean;
  facteurs?: Facteurs;
  parCourriel?: boolean;
  /** La route du code par e-mail : celle du clone par défaut, celle de l'équipe pour un membre interne (Mon compte). */
  routePreuve?: string;
  motDePasse?: boolean;
}) {
  const router = useRouter();
  const h = useHabitsCompte(CONSOLE);
  const { avant, demander, fenetre } = useDemande();
  const [motDePasse, setMotDePasse] = useState("");
  const [uri, setUri] = useState<string | null>(null);
  const [secours, setSecours] = useState<string[] | null>(null);
  const [code, setCode] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [fait, setFait] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  // Le geste à refaire après la preuve d'identité.
  const [apresPreuve, setApresPreuve] = useState<(() => Promise<void>) | null>(null);
  const qr = useMemo(() => (uri ? renderSVG(uri, { border: 1 }) : ""), [uri]);

  const geste = async (f: () => Promise<string | null>) => {
    setEnvoi(true);
    setErreur(null);
    setFait(null);
    setErreur(await f());
    setEnvoi(false);
  };

  const commencer = (): Promise<void> =>
    geste(async () => {
      const { data, error } = await authClient.twoFactor.enable(avecMotDePasse ? { password: motDePasse } : {});
      if (error?.code === PREUVE_ATTENDUE) return (setApresPreuve(() => commencer), null);
      if (error || !data || !("totpURI" in data)) return TS.erreurMotDePasse;
      setMotDePasse("");
      setUri(data.totpURI);
      setSecours(data.backupCodes);
      return null;
    });

  const verifier = () =>
    geste(async () => {
      const { error } = await authClient.twoFactor.verifyTotp({ code: code.replace(/\s/g, "") });
      if (error) return TS.erreurCode;
      await authClient.revokeOtherSessions();
      setUri(null);
      setCode("");
      return null;
    });

  const retirer = (): Promise<void> =>
    geste(async () => {
      const { error } = await authClient.twoFactor.disable(avecMotDePasse ? { password: motDePasse } : {});
      if (error?.code === PREUVE_ATTENDUE) return (setApresPreuve(() => retirer), null);
      if (error?.code === DERNIER_FACTEUR) return TS.sansFacteur;
      if (error) return TS.erreurMotDePasse;
      setMotDePasse("");
      setFait(TS.retiree);
      router.refresh();
      return null;
    });

  /** Les codes de secours sont notés. */
  const finir = () => {
    setSecours(null);
    setFait(TS.activee);
    router.refresh();
  };

  const champMotDePasse = (
    <div className="flex max-w-[360px] flex-col gap-1.5">
      <Label htmlFor="double-mot-de-passe" className={h.etiquette}>{TS.motDePasse}</Label>
      <Input id="double-mot-de-passe" type="password" required autoComplete="current-password" value={motDePasse} onChange={(e) => setMotDePasse(e.target.value)} className={h.champ} />
    </div>
  );

  let corps: React.ReactNode;
  if (uri)
    corps = (
      <form onSubmit={(e) => (e.preventDefault(), verifier())} className="flex flex-col gap-3">
        <div className="w-[168px] rounded-2xl bg-white p-2" dangerouslySetInnerHTML={{ __html: qr }} />
        <p className="m-0 text-[12.5px] text-muted-ink">
          {TS.cle}
          <br />
          <code className="text-[13px] font-semibold tracking-wide text-ink select-all">{cleDe(uri)}</code>
        </p>
        <div className="flex max-w-[220px] flex-col gap-1.5">
          <Label htmlFor="double-code" className={h.etiquette}>{TS.code}</Label>
          <Input id="double-code" required inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} onChange={(e) => setCode(e.target.value)} className={h.champ} />
        </div>
        <ErreursChamps erreur={erreur} />
        <div className="flex gap-2">
          <button type="button" onClick={() => (setUri(null), setSecours(null), setCode(""), setErreur(null))} className={h.bouton2}>
            {TS.annuler}
          </button>
          <button type="submit" disabled={envoi || !code} className={h.bouton}>{TS.verifier}</button>
        </div>
      </form>
    );
  else if (secours)
    corps = (
      <div className="flex flex-col gap-3">
        <p className={h.etiquette + " m-0"}>{TS.codesSecours}</p>
        <ul className={h.codes}>
          {secours.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
        <div>
          <AppuiLong className={h.bouton} faire={finir} demander={() => demander(TS.codesNotesConfirmer, TS.codesNotes, finir)}>
            {TS.codesNotes}
          </AppuiLong>
        </div>
      </div>
    );
  else
    corps = (
      <form onSubmit={active ? avant(TS.retirerConfirmer, TS.retirer, retirer) : avant(TS.activerConfirmer, TS.activer, commencer)} className="flex flex-col gap-3">
        {avecMotDePasse && champMotDePasse}
        <ErreursChamps erreur={erreur} />
        <Fait texte={fait} />
        <div>
          <button type="submit" disabled={envoi || (avecMotDePasse && !motDePasse)} className={h.bouton}>{active ? TS.retirer : TS.activer}</button>
        </div>
      </form>
    );

  return (
    <section className={h.cadre}>
      {fenetre}
      <h2 className={h.titre}>{TS.titre}</h2>
      {corps}
      <FenetrePreuve
        facteurs={facteurs}
        parCourriel={parCourriel}
        route={routePreuve}
        ouvert={apresPreuve !== null}
        fermer={() => setApresPreuve(null)}
        fait={async () => {
          const f = apresPreuve;
          setApresPreuve(null);
          await f?.();
        }}
      />
    </section>
  );
}
