"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Confirmation } from "@/components/admin/confirmation";
import { useDemande } from "@/components/admin/demande";
import { envoyer, refusDe, refusNet } from "@/components/admin/envoyer";
import { ErreursChamps } from "@/components/admin/erreurs";
import { cadre, champ, etiquette, titreBloc } from "@/components/admin/formulaire";
import { SecretUnique } from "@/components/admin/secret";
import { LigneEspace } from "@/components/console/ligne";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TA } from "@/lib/admin/textes";
import { LOGICIEL, nomLogiciel } from "@/lib/cles-client";
import { T } from "@/lib/textes";

// L'écran Clés d'API : ce que le développeur appelle, une clé neuve pour un logiciel (montrée une seule fois), et les clés en
// service, chacune à retirer. Chaque geste se confirme ; un refus de l'atelier (cinq clés au plus) dit sa raison. Un agent
// endormi se réveille d'abord : l'écran le dit pendant l'attente. La liste se relit après chaque geste, même refusé : une réponse
// perdue a pu suivre un geste fait. Une clé créée, elle ne se relit qu'à la fermeture de sa fenêtre : une relecture en panne
// remplace l'écran, et ferait perdre une clé qu'on ne reverra plus.

/** Une clé telle que l'écran la montre : jamais la clé elle-même, que l'atelier ne garde pas. */
export type CleVue = { id: string; logiciel: string; creeLe: string | null };

export function EcranCles({ client, adresse, cles }: { client: string; adresse: string; cles: CleVue[] }) {
  const router = useRouter();
  const { avant, fenetre } = useDemande();
  const [logiciel, setLogiciel] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [retrait, setRetrait] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);
  const url = `/api/accueil/${encodeURIComponent(client)}/cles`;

  async function creer() {
    setErreur(null);
    setEnvoi(true);
    try {
      const r = await envoyer<{ cle: string }>(url, "POST", { logiciel });
      setLogiciel("");
      if (r?.cle) setSecret(r.cle);
      else router.refresh();
    } catch (e) {
      setErreur(refusNet(e) ? refusDe(e).erreur : T.cleIncertaine);
      router.refresh();
    } finally {
      setEnvoi(false);
    }
  }

  async function retirer(id: string) {
    setRetrait(true);
    try {
      await envoyer(`${url}/${encodeURIComponent(id)}`, "DELETE");
    } finally {
      setRetrait(false);
      router.refresh();
    }
  }

  return (
    <>
      <p className="m-0 text-[14.5px] text-muted-ink">{T.clesUsage}</p>
      <LigneEspace nom={T.adresseApi} sous={<span className="break-all select-all">{adresse}</span>} />
      <section className={cadre}>
        <h2 className={titreBloc}>{T.nouvelleCle}</h2>
        <form onSubmit={avant(T.creerCleQuestion(logiciel), T.creerCle, creer)} className="flex flex-col gap-3">
          <div className="flex max-w-[320px] flex-col gap-1.5">
            <Label htmlFor="cle-logiciel" className={etiquette}>{T.nomDuLogiciel}</Label>
            <Input id="cle-logiciel" value={logiciel} autoComplete="off" autoCapitalize="none" spellCheck={false} aria-describedby="cle-logiciel-regle"
              onChange={(e) => setLogiciel(nomLogiciel(e.target.value))} className={champ} />
            <span id="cle-logiciel-regle" className="text-[13px] text-muted-ink">{T.nomLogicielRegle}</span>
          </div>
          {envoi && <p role="status" className="m-0 text-[14px] text-muted-ink">{T.agentSeReveille}</p>}
          <ErreursChamps erreur={erreur} />
          <div>
            <button type="submit" disabled={!LOGICIEL.test(logiciel) || envoi} className="rounded-full bg-marque px-4 py-2 text-[14px] font-bold text-on-marque disabled:bg-eteint-fond disabled:text-eteint-texte">
              {T.creerCle}
            </button>
          </div>
        </form>
      </section>
      {cles.length ? (
        <div className="flex flex-col gap-2">
          <p className="m-0 text-[14px] text-muted-ink">{T.clesRestent}</p>
          {cles.map((c) => (
            <LigneEspace key={c.id} nom={c.logiciel} sous={c.creeLe ? T.cleCreeeLe(c.creeLe) : undefined}>
              <Confirmation
                titre={T.retirerCleQuestion(c.logiciel)}
                effet={retrait ? T.agentSeReveille : T.retirerCleEffet}
                bouton={T.retirerCle}
                onConfirmer={() => retirer(c.id)}
              >
                {T.retirerCle}
              </Confirmation>
            </LigneEspace>
          ))}
        </div>
      ) : (
        <p className="m-0 text-[14.5px] text-muted-ink">{TA.videCles}</p>
      )}
      <SecretUnique phrase={T.cleUneFois} valeur={secret} onFermer={() => (setSecret(null), router.refresh())} />
      {fenetre}
    </>
  );
}
