"use client";

import { useEffect, useId, useState } from "react";
import { flushSync } from "react-dom";
import { ChampMotDePasse } from "@/components/clone/champ-mot-de-passe";
import { pousser, useChemin } from "@/components/clone/onboarding/chemin";
import { Bouton, Coquille, Ecran, LienDiscret, Pied, titreLie } from "@/components/clone/onboarding/coquille";
import { TA } from "@/lib/admin/textes";
import { TC } from "@/lib/textes-clone";
import { surPlace } from "../suite";

// Le mot de passe oublié (docs/clone-agent/24, étape 4), dans la coquille de l'onboarding (maquette validée par Julien le
// 22.12.2026) : l'e-mail (/connexion/oublie), puis le code reçu et le nouveau mot de passe (/connexion/oublie/code). Après,
// tous les appareils sont déconnectés ; la connexion demande toujours la clé d'accès ou le code de l'application.

const BASE = "/connexion/oublie";
const CODE = `${BASE}/code`;

/** Le champ qui porte une erreur : le code, le nouveau mot de passe ou sa confirmation ; les autres se disent en bas. */
const champDe = (erreur: string | null) =>
  erreur === TC.erreurCode ? "code" : erreur === TA.motDePasseCourt || erreur === TA.motDePasseLong ? "nouveau" : erreur === TA.confirmationDifferente ? "confirmation" : null;

export function Oubli() {
  const [courriel, setCourriel] = useState("");
  // L'adresse du code demandé : son écran s'ouvre pour elle seule ; puis le mot de passe changé.
  const [codePour, setCodePour] = useState<string | null>(null);
  const [fait, setFait] = useState(false);
  const [code, setCode] = useState("");
  const [nouveau, setNouveau] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const ids = useId();
  const chemin = useChemin();
  const vue = chemin === CODE && codePour !== null && codePour === courriel.trim() ? (fait ? "fait" : "code") : "courriel";
  // Une erreur se lit à son écran seulement.
  const [vueVue, setVueVue] = useState(vue);
  if (vue !== vueVue) {
    setVueVue(vue);
    setErreur(null);
  }
  // L'adresse du code ouverte sans l'avoir demandé : l'écran de l'e-mail, à son adresse, sans entrée de plus.
  useEffect(() => {
    if (vue === "courriel" && window.location.pathname === CODE) window.history.replaceState(null, "", BASE);
  }, [vue, chemin]);

  /** Un geste à la route ; true s'il a réussi, sinon le refus est dit à l'écran. */
  async function geste(corps: Record<string, unknown>): Promise<boolean> {
    setEnvoi(true);
    setErreur(null);
    const ici = surPlace();
    try {
      const r = await fetch("/api/clone/mot-de-passe-oublie", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...corps, courriel }) });
      if (r.ok) return true;
      const c = (await r.json().catch(() => ({}))) as { erreur?: string };
      if (ici()) refuser(c.erreur ?? TC.erreurGenerale);
      return false;
    } catch {
      if (ici()) refuser(TC.erreurGenerale);
      return false;
    } finally {
      setEnvoi(false);
    }
  }

  /** Le refus d'un champ se dit sous lui, où le curseur revient. */
  function refuser(texte: string) {
    // Rendu tout de suite : la phrase est là pour être montrée.
    flushSync(() => setErreur(texte));
    const champ = document.getElementById(champDe(texte) ?? "");
    if (!champ) return;
    champ.focus({ preventScroll: true });
    // Sur un petit écran, la carte défile juste assez pour montrer le champ, puis la phrase ; déjà visibles, rien ne bouge.
    champ.scrollIntoView({ block: "nearest" });
    document.getElementById(`${ids}-err`)?.scrollIntoView({ block: "nearest" });
  }

  async function demander(e?: React.FormEvent) {
    e?.preventDefault();
    if (envoi) return;
    const ici = surPlace();
    if (await geste({ geste: "demander" })) {
      setCode("");
      setFait(false);
      setCodePour(courriel.trim());
      if (vue !== "code" && ici()) pousser(CODE);
    }
  }

  async function changer(e: React.FormEvent) {
    e.preventDefault();
    if (envoi) return;
    setErreur(null);
    if (nouveau !== confirmation) return refuser(TA.confirmationDifferente);
    const ici = surPlace();
    if (await geste({ geste: "changer", code, nouveau })) {
      // Rien du mot de passe ne reste dans la page.
      setNouveau("");
      setConfirmation("");
      setFait(true);
      // Revenu à l'e-mail entre-temps : le mot de passe a changé, l'écran qui le dit se rouvre.
      if (!ici() && window.location.pathname === BASE) pousser(CODE);
    }
  }

  const enChamp = champDe(erreur);
  const message = (id?: string) => (
    <p id={id} role="alert" className="ob-msg-err">
      {erreur}
    </p>
  );
  /** Ce qu'un champ dit de son erreur, et la phrase sous lui. */
  const etat = (id: string) => ({ "aria-invalid": enChamp === id || undefined, "aria-describedby": enChamp === id ? `${ids}-err` : undefined, className: `ob-in${enChamp === id ? " ob-err" : ""}` });
  const dessous = (id: string) => enChamp === id && message(`${ids}-err`);
  const champMotDePasse = (id: string, titre: string, valeur: string, changerValeur: (v: string) => void) => (
    <div className="ob-ch">
      <label htmlFor={id} className="ob-lib">
        {titre}
      </label>
      <ChampMotDePasse id={id} required oeilEteint={envoi} autoComplete="new-password" value={valeur} onChange={(e) => changerValeur(e.target.value)} {...etat(id)} style={{ paddingRight: 52 }} />
      {dessous(id)}
    </div>
  );

  let ecran: React.ReactNode;
  if (vue === "fait")
    ecran = (
      <Ecran
        key="fait"
        titre={titreLie(TC.oubliTitre)}
        pied={
          <Pied>
            <a href="/connexion" className="ob-btn">
              {TC.seConnecter}
            </a>
          </Pied>
        }
      >
        {/* Une phrase par ligne. */}
        <p role="status" className="ob-dit whitespace-pre-line">
          {TC.oubliFait.replaceAll(". ", ".\n")}
        </p>
      </Ecran>
    );
  else if (vue === "code") {
    // L'adresse à l'encre, dans la phrase grise.
    const [avant, apres] = TC.oubliCodeParti("\n").split("\n");
    ecran = (
      <Ecran
        key="code"
        titre={titreLie(TC.oubliTitre)}
        focus="code"
        envoyer={changer}
        pied={
          <Pied
            renvoi
            gauche={
              <LienDiscret disabled={envoi} onClick={() => void demander()}>
                {TC.renvoyer}
              </LienDiscret>
            }
          >
            <Bouton type="submit" occupe={envoi}>
              {TC.oubliChanger}
            </Bouton>
          </Pied>
        }
      >
        <p role="status" className="ob-lib">
          {avant}
          <span className="wrap-anywhere text-(--ob-encre)">{codePour}</span>
          {apres}
        </p>
        <div className="ob-ch">
          <label htmlFor="code" className="ob-lib">
            {TC.codeCourrielTitre}
          </label>
          <input id="code" required inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} onChange={(e) => setCode(e.target.value)} {...etat("code")} />
          {dessous("code")}
        </div>
        {champMotDePasse("nouveau", TA.nouveauMotDePasse, nouveau, setNouveau)}
        {champMotDePasse("confirmation", TA.confirmerMotDePasse, confirmation, setConfirmation)}
        {erreur && !enChamp && message()}
      </Ecran>
    );
  } else
    ecran = (
      <Ecran
        key="courriel"
        titre={titreLie(TC.oubliTitre)}
        focus="courriel"
        envoyer={demander}
        pied={
          <Pied gauche={<LienDiscret href="/connexion">{TC.oubliRetour}</LienDiscret>}>
            <Bouton type="submit" occupe={envoi}>
              {TC.oubliRecevoir}
            </Bouton>
          </Pied>
        }
      >
        <label className="ob-ch">
          <span className="ob-lib">{TC.courriel}</span>
          <input id="courriel" type="email" required autoComplete="email" readOnly={envoi} value={courriel} onChange={(e) => setCourriel(e.target.value)} className="ob-in" />
        </label>
        {erreur && message()}
      </Ecran>
    );

  return (
    <Coquille onglet={TC.oubliTitre} panneau={vue === "code" ? "eau" : "rose"}>
      {ecran}
    </Coquille>
  );
}
