"use client";

import { useState } from "react";
import { useDemande } from "@/components/admin/demande";
import { CaseLigne, HautBloc, LigneBloc, Visage } from "@/components/admin/dossiers";
import { envoyer, refusDe } from "@/components/admin/envoyer";
import { ErreursChamps } from "@/components/admin/erreurs";
import { MenuCompte, type GestesSurCompte } from "@/components/admin/gestes-compte";
import { Bas, CHAMP, Fenetre, MenuPlus, PETIT_PLEIN, SOUS_TITRE, useGeste } from "@/components/admin/gestes-dossier";
import { SecretUnique } from "@/components/admin/secret";
import { DialogDescription } from "@/components/ui/dialog";
import { TA } from "@/lib/admin/textes";

// Les gestes de l'onglet Accès d'un client (toile Console MEGGA, C-Clients, lot D5) : ses comptes (comptes.gerer, et la main
// sur chacun : peutSuspendre, peutRetirerDoubleAuthentification ; en inviter un, au superadmin), ses jetons et les clés de ses logiciels (acces.gerer). Ce qui
// coupe ou retire passe par le « … » de sa ligne et se confirme ; suspendre demande son motif. Un jeton ou une clé n'est tenu
// que par SecretUnique, le temps de le copier : fermé, il est oublié.

const client = (id: string) => `/api/admin/clients/${encodeURIComponent(id)}`;

/** Un message sous les lignes : un refus (rouge) ou un avertissement rendu par la route (ambre). */
type Message = { texte: string; classe: string } | null;

function Ligne({ message }: { message: Message }) {
  return message ? <p role={message.classe === "text-rouge" ? "alert" : "status"} className={"m-0 text-[13px] font-[500] " + message.classe}>{message.texte}</p> : null;
}

/** Un compte du client, tel que sa ligne le montre, avec les gestes que le membre a la main de faire. */
export type CompteLigne = GestesSurCompte & { image: string | null; sous: string; droite: string };

/** Les comptes du client : une ligne chacun ; avec comptes.gerer, le « … » de ce que le membre a la main de faire. */
export function ComptesClient({ comptes, gerer }: { comptes: CompteLigne[]; gerer: boolean }) {
  if (!comptes.length) return <p className="m-0 py-2 text-[14px] text-faint">{TA.aucunCompte}</p>;
  return (
    <>
      {comptes.map((c) => (
        <LigneBloc key={c.id} gauche={<Visage nom={c.nom} image={c.image} />} nom={c.nom} sous={c.sous} droite={<span className="text-faint">{c.droite}</span>}>
          {gerer && <MenuCompte c={c} />}
        </LigneBloc>
      ))}
    </>
  );
}

/**
 * « Inviter l'entreprise », en haut des comptes : un e-mail suffit ; le périmètre est cette entreprise et le rôle celui qui lui
 * ouvre son espace (page.tsx). Aucun e-mail ne part : le lien est montré une fois, à envoyer soi-même. role null : aucun rôle
 * n'ouvre l'espace, la fenêtre le dit et n'envoie rien.
 */
export function InviterEntreprise({ id, nom, role, jours }: { id: string; nom: string; role: string | null; jours: number }) {
  const { erreur, setErreur, router } = useGeste();
  const [ouvert, setOuvert] = useState(false);
  const [courriel, setCourriel] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const [lien, setLien] = useState<string | null>(null);
  const pret = role !== null && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(courriel.trim());

  async function inviter(e: React.FormEvent) {
    e.preventDefault();
    if (!pret) return;
    setEnvoi(true);
    setErreur(null);
    try {
      const r = await envoyer<{ lien: string }>("/api/admin/equipe/invitations", "POST", { courriel: courriel.trim(), role, externe: true, perimetre: [id], finAcces: null });
      setOuvert(false);
      // Le lien d'un client est déjà complet (l'adresse de l'espace client) ; sans elle, en local, il est relatif.
      // Relu à la fermeture de la fenêtre du lien : une relecture en panne remplacerait l'écran, et le lien serait perdu.
      if (r) setLien(new URL(r.lien, window.location.origin).href);
      else router.refresh();
    } catch (x) {
      setErreur(refusDe(x).erreur);
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setCourriel("");
          setErreur(null);
          setOuvert(true);
        }}
        className={PETIT_PLEIN}
      >
        {TA.inviterEntreprise}
      </button>
      <Fenetre ouvert={ouvert} onFermer={() => setOuvert(false)} titre={TA.inviterEntreprise}>
        <DialogDescription className={SOUS_TITRE}>{role === null ? TA.aucunRoleExterne : TA.inviterEntrepriseSous(nom)}</DialogDescription>
        <form onSubmit={inviter} className="flex flex-col gap-[22px]">
          <label className="flex flex-col gap-1.5">
            <span className="text-[13px] font-[500] text-muted-ink">{TA.courriel}</span>
            <input type="email" autoComplete="off" value={courriel} disabled={role === null} onChange={(e) => setCourriel(e.target.value)} className={CHAMP} />
          </label>
          {role !== null && <p className="m-0 text-[13.5px] text-muted-ink">{TA.lienAEnvoyer(jours)}</p>}
          <ErreursChamps erreur={erreur} />
          <Bas onAnnuler={() => setOuvert(false)} bouton={TA.inviter} pret={pret} envoi={envoi} />
        </form>
      </Fenetre>
      <SecretUnique valeur={lien} onFermer={() => (setLien(null), router.refresh())} />
    </>
  );
}

/** Les jetons du client : aucune route ne les liste ; en créer un (montré une fois), ou les retirer tous (dans le « … »). */
export function Jetons({ id, nom }: { id: string; nom: string }) {
  const { demander, fenetre } = useDemande();
  const [secret, setSecret] = useState<string | null>(null);
  const [message, setMessage] = useState<Message>(null);

  async function creer() {
    setMessage(null);
    try {
      const r = await envoyer<{ jeton: string }>(`${client(id)}/jetons`, "POST");
      setSecret(r?.jeton ?? null);
    } catch (e) {
      setMessage({ texte: refusDe(e).erreur, classe: "text-rouge" });
    }
  }

  async function retirer() {
    setMessage(null);
    try {
      const r = await envoyer<{ retires: number }>(`${client(id)}/jetons`, "DELETE");
      setMessage({ texte: TA.jetonsRetires(r?.retires ?? 0), classe: "text-ok" });
    } catch (e) {
      setMessage({ texte: refusDe(e).erreur, classe: "text-rouge" });
    }
  }

  return (
    <>
      <HautBloc titre={TA.jetons}>
        <button type="button" onClick={() => demander(TA.creerJetonPour(nom), TA.creer, () => void creer())} className={PETIT_PLEIN}>{TA.creerJeton}</button>
        <MenuPlus nom={TA.plusDeGestes} elements={[{ texte: TA.retirerJetons, rouge: true, faire: () => demander(TA.retirerJetonsTitre, TA.retirerJetons, () => void retirer()) }]} />
      </HautBloc>
      <Ligne message={message} />
      <SecretUnique valeur={secret} onFermer={() => setSecret(null)} />
      {fenetre}
    </>
  );
}

/** Une clé telle que l'écran la montre : jamais la clé elle-même, que l'atelier ne garde pas. */
export type CleVue = { id: string; logiciel: string; parMinute: number | null; creeLe: string; retireeLe: string | null };

/** Les clés des logiciels du client : une ligne chacune, Retirer dans son « … ». */
export function ClesLogiciels({ id, cles }: { id: string; cles: CleVue[] }) {
  const { erreur, faire } = useGeste();
  const { demander, fenetre } = useDemande();
  if (!cles.length) return <p className="m-0 py-2 text-[14px] text-faint">{TA.videCles}</p>;
  return (
    <>
      {cles.map((c) => (
        <LigneBloc
          key={c.id}
          gauche={<CaseLigne nom="cadenas" />}
          nom={c.logiciel}
          sous={c.retireeLe ? TA.retireeLe(c.retireeLe) : TA.cleCreeeLe(c.creeLe, c.parMinute === null ? null : TA.nombre(c.parMinute))}
          sousClasse={c.retireeLe ? "text-faint" : "text-muted-ink"}
        >
          {!c.retireeLe && (
            <MenuPlus
              nom={TA.gestesPour(c.logiciel)}
              elements={[{ texte: TA.retirer, rouge: true, faire: () => demander(TA.retirerCleTitre(c.logiciel), TA.retirer, () => void faire(`${client(id)}/cles/${encodeURIComponent(c.id)}`, "DELETE")) }]}
            />
          )}
        </LigneBloc>
      ))}
      {erreur && <p role="alert" className="m-0 text-[13px] font-[500] text-rouge">{erreur}</p>}
      {fenetre}
    </>
  );
}

/** « Créer une clé », en haut du bloc : le logiciel et son débit par minute (vide : celui de l'atelier) ; la clé, montrée une fois. */
export function CreerCle({ id }: { id: string }) {
  const { router } = useGeste();
  const [ouvert, setOuvert] = useState(false);
  const [logiciel, setLogiciel] = useState("");
  const [parMinute, setParMinute] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);

  async function creer(e: React.FormEvent) {
    e.preventDefault();
    setEnvoi(true);
    setErreur(null);
    try {
      const debit = parMinute.trim() === "" ? {} : { par_minute: Number(parMinute) };
      const r = await envoyer<{ cle: string }>(`${client(id)}/cles`, "POST", { logiciel: logiciel.trim(), ...debit });
      setOuvert(false);
      // Relu à la fermeture de la fenêtre de la clé : une relecture en panne remplacerait l'écran, et la clé serait perdue.
      if (r?.cle) setSecret(r.cle);
      else router.refresh();
    } catch (x) {
      setErreur(refusDe(x).erreur);
      router.refresh(); // même après un échec : une réponse perdue a pu suivre une clé créée
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setLogiciel("");
          setParMinute("");
          setErreur(null);
          setOuvert(true);
        }}
        className={PETIT_PLEIN}
      >
        {TA.creerCle}
      </button>
      <Fenetre ouvert={ouvert} onFermer={() => setOuvert(false)} titre={TA.nouvelleCle}>
        <form onSubmit={creer} className="flex flex-col gap-[22px]">
          <label className="flex flex-col gap-1.5">
            <span className="text-[13px] font-[500] text-muted-ink">{TA.logiciel}</span>
            <input value={logiciel} maxLength={20} autoComplete="off" onChange={(e) => setLogiciel(e.target.value)} className={CHAMP} />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-[13px] font-[500] text-muted-ink">{TA.parMinute}</span>
            <input type="number" inputMode="numeric" min={1} max={600} step={1} value={parMinute} onChange={(e) => setParMinute(e.target.value)} className={CHAMP} />
          </label>
          <ErreursChamps erreur={erreur} />
          <Bas onAnnuler={() => setOuvert(false)} bouton={TA.creer} pret={!!logiciel.trim()} envoi={envoi} />
        </form>
      </Fenetre>
      <SecretUnique valeur={secret} onFermer={() => (setSecret(null), router.refresh())} />
    </>
  );
}
