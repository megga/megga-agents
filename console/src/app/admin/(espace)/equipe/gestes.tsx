"use client";

import { Menu } from "@base-ui/react/menu";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useState } from "react";
import { useDemande } from "@/components/admin/demande";
import { envoyer, refusDe } from "@/components/admin/envoyer";
import { ErreursChamps } from "@/components/admin/erreurs";
import { MenuCompte, type GestesSurCompte } from "@/components/admin/gestes-compte";
import { perimetreDe, tousPossible } from "@/components/admin/formulaire";
import { Bas, CHAMP, Case, ETIQUETTE, Fenetre, Pilules, useGeste } from "@/components/admin/gestes-dossier";
import { Icone } from "@/components/admin/icones";
import { useNote } from "@/components/admin/note";
import { BOUTON, BOUTON2 } from "@/components/admin/pieces";
import { SecretUnique } from "@/components/admin/secret";
import { DROITS_EXTERNE, SUPERADMIN, type Droit } from "@/lib/admin/droits";
import { TA } from "@/lib/admin/textes";
import { TQ } from "@/lib/admin/textes-equipe";

// Les gestes de l'Équipe (toile Console MEGGA, Equipe.dc.html). Chacun passe par sa route, que la garde et la bibliothèque
// bornent (non-escalade) : l'écran ne propose que ce qu'elles laisseront passer. Changer un rôle se fait sans question et le
// toast garde « Annuler » six secondes ; retirer un membre ou une invitation et supprimer un rôle se confirment ; cocher un
// droit s'applique au clic. Renvoyer une invitation lui donne un lien neuf, montré une seule fois comme à la création : aucun
// e-mail ne part. Un refus se dit dans le toast. Les mêmes gestes servent au tableau (menu « … ») et à la fiche.

/** L'adresse de l'Équipe, la vue et la recherche gardées (sans ?changer, qui n'ouvre la liste des rôles qu'une fois). */
export function useSuiteEquipe() {
  const sp = useSearchParams();
  const q = new URLSearchParams(sp.toString());
  q.delete("changer");
  const s = q.toString();
  return (chemin = "/admin/equipe") => chemin + (s ? "?" + s : "");
}

/** Le lien complet d'une invitation : celui d'un client est déjà complet, celui d'un membre relatif à l'admin. */
const lienComplet = (lien: string) => (/^https?:\/\//.test(lien) ? lien : window.location.origin + lien);

export type RoleLigne = { id: string; nom: string; membres: number; retirable: boolean };

/** Les gestes du tableau et des fiches : chacun envoie, relit la page et le dit dans le toast. fenetres : à poser une fois. */
export function useGestesEquipe() {
  const router = useRouter();
  const dire = useNote();
  const suite = useSuiteEquipe();
  const pathname = usePathname();
  const { demander, fenetre } = useDemande();
  const [lien, setLien] = useState<string | null>(null);

  /** Après un retrait : la fiche de ce qu'on vient de retirer se ferme. */
  const quitter = useCallback(
    (chemin: string) => {
      if (pathname === chemin) router.push(suite());
      router.refresh();
    },
    [pathname, router, suite],
  );

  async function tenter<T>(url: string, methode: "POST" | "PATCH" | "DELETE", corps?: unknown): Promise<{ ok: true; r: T | null } | { ok: false }> {
    try {
      return { ok: true, r: await envoyer<T>(url, methode, corps) };
    } catch (e) {
      dire(refusDe(e).erreur);
      return { ok: false };
    }
  }

  const urlMembre = (id: string) => `/api/admin/equipe/membres/${encodeURIComponent(id)}`;
  const urlInvitation = (id: string) => `/api/admin/equipe/invitations/${encodeURIComponent(id)}`;
  const urlRole = (id: string) => `/api/admin/equipe/roles/${encodeURIComponent(id)}`;

  /** Retirer (un membre, une invitation, un rôle) une fois confirmé : le toast le dit, la fiche de ce qui part se ferme. */
  async function retirer(url: string, fiche: string, fait: string) {
    if ((await tenter(url, "DELETE")).ok) {
      dire(fait);
      quitter(fiche);
    }
  }

  return {
    retirerMembre: (id: string, nom: string) =>
      demander(TA.retirerQuestion(nom), TA.retirer, () => void retirer(urlMembre(id), `/admin/equipe/membres/${encodeURIComponent(id)}`, TQ.plusAcces(nom))),
    retirerInvitation: (id: string, courriel: string) =>
      demander(TA.retirerInvitationQuestion(courriel), TA.retirer, () => void retirer(urlInvitation(id), `/admin/equipe/invitations/${encodeURIComponent(id)}`, TQ.invitationRetiree)),
    supprimerRole: (r: RoleLigne) => {
      // Un rôle porté, ou nommé par une invitation encore valable, reste : la bibliothèque le refuserait.
      if (!r.retirable) return dire(TA.rolePorte);
      demander(TA.supprimerRoleQuestion(r.nom), TA.supprimer, () => void retirer(urlRole(r.id), `/admin/equipe/roles/${encodeURIComponent(r.id)}`, TQ.roleSupprime));
    },
    renvoyer: async (id: string) => {
      const x = await tenter<{ lien: string }>(urlInvitation(id), "POST");
      if (x.ok && x.r) {
        setLien(lienComplet(x.r.lien));
        router.refresh();
      }
    },
    /** Sans question : le toast dit le nouveau rôle et garde « Annuler » six secondes, qui remet l'ancien. */
    changerRole: async (membre: string, nom: string, de: { id: string; nom: string }, vers: { id: string; nom: string }) => {
      if (de.id === vers.id) return;
      if (!(await tenter(urlMembre(membre), "PATCH", { role: vers.id })).ok) return;
      router.refresh();
      const remettre = async () => {
        if ((await tenter(urlMembre(membre), "PATCH", { role: de.id })).ok) router.refresh();
      };
      dire(TQ.estRole(nom, vers.nom), () => void remettre());
    },
    fenetres: (
      <>
        {fenetre}
        <SecretUnique valeur={lien} onFermer={() => setLien(null)} />
      </>
    ),
  };
}

type RoleChoisi = { id: string; nom: string };

/**
 * « Inviter » au-dessus du tableau : l'e-mail, le rôle en pilules (Lecture d'abord) ; le lien n'est montré qu'une fois. Pour un
 * externe, seulement les rôles qui lui ouvrent son espace (la route refuse les autres), le plus étroit d'abord.
 */
export function Inviter({ roles, defaut, pourExterne, defautExterne, tousPermis, externePermis }: {
  roles: RoleChoisi[];
  defaut: string | undefined;
  pourExterne: RoleChoisi[];
  defautExterne: string | undefined;
  tousPermis: boolean;
  externePermis: boolean;
}) {
  const { erreur, setErreur, router } = useGeste();
  const depart = roles.some((r) => r.id === "lecture") ? "lecture" : (defaut ?? roles[0]?.id ?? "");
  const [ouvert, setOuvert] = useState(false);
  const [lien, setLien] = useState<string | null>(null);
  const [courriel, setCourriel] = useState("");
  const [externe, setExterne] = useState(false);
  const [role, setRole] = useState(depart);
  const [mode, setMode] = useState<"tous" | "liste">("tous");
  const [liste, setListe] = useState("");
  const [fin, setFin] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const proposes = externe ? pourExterne : roles;
  const roleChoisi = proposes.some((r) => r.id === role) ? role : ((externe ? defautExterne : depart) ?? proposes[0]?.id ?? "");
  const superadmin = roleChoisi === SUPERADMIN;
  const tous = tousPossible(externe, tousPermis);
  // Ce qui borne l'accès ne paraît que lorsqu'il y a un choix à faire : un externe, ou un membre limité à une liste.
  const bornes = !superadmin && (externe || !tous);
  const pret = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(courriel.trim()) && !!roleChoisi && (!bornes || fin !== "");

  function ouvrir() {
    setCourriel("");
    setExterne(false);
    setRole(depart);
    setMode("tous");
    setListe("");
    setFin(null);
    setErreur(null);
    setOuvert(true);
  }

  async function inviter(e: React.FormEvent) {
    e.preventDefault();
    if (!pret) return;
    setEnvoi(true);
    setErreur(null);
    try {
      const corps = superadmin
        ? { courriel: courriel.trim(), role: roleChoisi, externe: false }
        : { courriel: courriel.trim(), role: roleChoisi, externe, perimetre: bornes ? perimetreDe(tous ? mode : "liste", liste) : "tous", finAcces: bornes ? fin : null };
      const r = await envoyer<{ lien: string }>("/api/admin/equipe/invitations", "POST", corps);
      setOuvert(false);
      setLien(lienComplet(r!.lien));
      router.refresh();
    } catch (err) {
      setErreur(refusDe(err).erreur);
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <>
      <button type="button" onClick={ouvrir} className={BOUTON}>
        <Icone nom="plus" className="size-[15px]" />
        {TA.inviter}
      </button>
      <Fenetre ouvert={ouvert} onFermer={() => setOuvert(false)} titre={TA.inviter}>
        <form onSubmit={inviter} className="flex flex-col gap-5">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="kq-mail" className={ETIQUETTE}>{TA.courriel}</label>
            <input id="kq-mail" type="email" autoComplete="off" value={courriel} onChange={(e) => setCourriel(e.target.value)} className={CHAMP} />
          </div>
          <div className="flex flex-col gap-1.5">
            <span className={ETIQUETTE}>{TA.role}</span>
            {proposes.length > 0 ? (
              <Pilules nom={TA.role} valeurs={proposes.map((r) => ({ id: r.id, nom: r.nom }))} valeur={roleChoisi} onChoix={setRole} />
            ) : (
              <p className="m-0 text-[13.5px] text-muted-ink">{TA.aucunRoleExterne}</p>
            )}
          </div>
          {externePermis && (
            <Case coche={externe} onChange={setExterne}>
              {TA.externeCase}
            </Case>
          )}
          {externe && proposes.length > 0 && (
            <p className="m-0 text-[13.5px] text-muted-ink">
              {TA.externeGarde} {DROITS_EXTERNE.map((d) => TA.nomsDroits[d]).join(", ")}
            </p>
          )}
          {bornes && (
            <>
              <div className="flex flex-col gap-2.5">
                <Pilules nom={TA.perimetre} valeurs={[{ id: "tous", nom: TA.tousLesClients, eteint: !tous }, { id: "liste", nom: TA.uneListe }]} valeur={tous ? mode : "liste"} onChoix={setMode} />
                {(!tous || mode === "liste") && <input aria-label={TA.uneListe} value={liste} onChange={(e) => setListe(e.target.value)} className={CHAMP} />}
              </div>
              <div className="flex flex-col gap-2.5">
                <Pilules nom={TA.finAcces} valeurs={[{ id: "sans", nom: TA.sansFin }, { id: "jour", nom: TA.valableJusqua }]} valeur={fin === null ? "sans" : "jour"} onChoix={(v) => (v === "sans" ? setFin(null) : fin === null && setFin(""))} />
                {fin !== null && <input type="date" aria-label={TA.finAcces} value={fin} onChange={(e) => setFin(e.target.value)} className={CHAMP} />}
              </div>
            </>
          )}
          <ErreursChamps erreur={erreur} />
          <Bas onAnnuler={() => setOuvert(false)} bouton={TA.inviter} pret={pret} envoi={envoi} />
        </form>
      </Fenetre>
      <SecretUnique valeur={lien} onFermer={() => setLien(null)} />
    </>
  );
}

/** Le nom d'un rôle, seul (40 caractères) : pour le créer (role null) ou le renommer. Un refus (un nom pris) se dit dans le toast. */
export function FenetreNomRole({ role, ouvert, onFermer }: { role: { id: string; nom: string } | null; ouvert: boolean; onFermer: () => void }) {
  const router = useRouter();
  const dire = useNote();
  const suite = useSuiteEquipe();
  const [nom, setNom] = useState(role?.nom ?? "");
  const [vu, setVu] = useState(ouvert);
  const [envoi, setEnvoi] = useState(false);
  if (ouvert !== vu) {
    setVu(ouvert);
    if (ouvert) setNom(role?.nom ?? "");
  }
  async function enregistrer(e: React.FormEvent) {
    e.preventDefault();
    const n = nom.trim();
    if (!n) return;
    setEnvoi(true);
    try {
      if (role) {
        await envoyer(`/api/admin/equipe/roles/${encodeURIComponent(role.id)}`, "PATCH", { nom: n });
        onFermer();
        dire(TQ.roleRenomme);
        router.refresh();
      } else {
        const r = await envoyer<{ role: { id: string } }>("/api/admin/equipe/roles", "POST", { nom: n, droits: [] });
        onFermer();
        dire(TQ.roleCree);
        router.push(suite(`/admin/equipe/roles/${encodeURIComponent(r!.role.id)}`));
        router.refresh(); // le tableau (la mise en page) ne se relit pas de lui-même : le nouveau rôle y entre
      }
    } catch (err) {
      dire(refusDe(err).erreur);
    } finally {
      setEnvoi(false);
    }
  }
  return (
    <Fenetre ouvert={ouvert} onFermer={onFermer} titre={role ? TA.renommer : TA.nouveauRole}>
      <form onSubmit={enregistrer} className="flex flex-col gap-5">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="kq-role" className={ETIQUETTE}>{TA.nomDuRole}</label>
          <input id="kq-role" type="text" autoComplete="off" maxLength={40} value={nom} onChange={(e) => setNom(e.target.value.slice(0, 40))} className={CHAMP} />
        </div>
        <Bas onAnnuler={onFermer} bouton={role ? TA.renommer : TA.creer} pret={!!nom.trim()} envoi={envoi} />
      </form>
    </Fenetre>
  );
}

/** « Nouveau rôle » au-dessus du tableau des rôles. */
export function NouveauRole() {
  const [ouvert, setOuvert] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOuvert(true)} className={BOUTON}>
        <Icone nom="plus" className="size-[15px]" />
        {TA.nouveauRole}
      </button>
      <FenetreNomRole role={null} ouvert={ouvert} onFermer={() => setOuvert(false)} />
    </>
  );
}

/**
 * Le rôle d'un membre dans sa fiche (toile, .ko-choix) : « Changer », puis notre liste des rôles, le tenu coché. Le choix
 * s'applique aussitôt (Annuler dans le toast). ?changer=1 (le « Changer le rôle » du menu d'une ligne) l'ouvre d'office.
 */
export function ChoixRole({ membre, nom, actuel, roles }: { membre: string; nom: string; actuel: { id: string; nom: string }; roles: { id: string; nom: string }[] }) {
  const g = useGestesEquipe();
  const ouvrir = useSearchParams().get("changer") === "1";
  return (
    <>
      <Menu.Root defaultOpen={ouvrir}>
        <Menu.Trigger className="kq-choix" aria-label={TA.changerRole}>
          {TA.changer}
          <Icone nom="droite" className="size-[14px]" />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner className="z-[60] outline-none" align="end" sideOffset={6}>
            <Menu.Popup className="ko-menu" aria-label={TA.changerRole}>
              {roles.map((r) => (
                <Menu.Item key={r.id} className={"ko-menu-geste" + (r.id === actuel.id ? " kq-tenu" : "")} onClick={() => void g.changerRole(membre, nom, actuel, r)}>
                  {r.nom}
                  {r.id === actuel.id && <Icone nom="ok" className="kq-coche size-[14px]" />}
                </Menu.Item>
              ))}
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
      {g.fenetres}
    </>
  );
}

/** Le « … » de la tête d'une fiche : un seul geste, en rouge (retirer, supprimer). */
function PlusDeGestes({ texte, icone, faire }: { texte: string; icone: "sortir" | "fermer" | "corbeille"; faire: () => void }) {
  return (
    <Menu.Root>
      <Menu.Trigger className="ko-rond" aria-label={TA.plusDeGestes}>
        <Icone nom="plusDe" className="size-[18px]" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner className="z-[60] outline-none" align="end" sideOffset={6}>
          <Menu.Popup className="ko-menu">
            <Menu.Item className="ko-menu-geste rouge" onClick={faire}>
              <Icone nom={icone} className="size-[18px]" />
              {texte}
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

/** Fermer la fiche (×, sur un grand cadre) et y revenir (« Équipe », au téléphone) : l'adresse du tableau, vue et recherche gardées. */
export function FermerFiche() {
  const suite = useSuiteEquipe();
  return (
    <Link href={suite()} scroll={false} className="ko-rond kq-fermer" aria-label={TA.fermerDossier}>
      <Icone nom="fermer" className="size-[16px]" />
    </Link>
  );
}

export function RetourFiche() {
  const suite = useSuiteEquipe();
  return (
    <Link href={suite()} scroll={false} className="kq-retour">
      <Icone nom="gauche" />
      {TA.retourEquipe}
    </Link>
  );
}

/**
 * Le « … » de la fiche d'un membre : Retirer de l'équipe (toile) ; quand on a la main sur son compte, les gestes du compte
 * (gestes-compte.tsx) dans le même menu, au-dessus : un seul « … » dans la tête.
 */
export function GestesFicheMembre({ id, nom, retirable, compte }: { id: string; nom: string; retirable: boolean; compte: GestesSurCompte | null }) {
  const g = useGestesEquipe();
  const retirer = { texte: TA.retirerDeLEquipe, icone: "sortir" as const, rouge: true, faire: () => g.retirerMembre(id, nom) };
  return (
    <>
      {compte ? <MenuCompte c={compte} apres={retirable ? [retirer] : []} /> : retirable && <PlusDeGestes texte={retirer.texte} icone="sortir" faire={retirer.faire} />}
      {g.fenetres}
    </>
  );
}

export function GestesFicheInvitation({ id, courriel }: { id: string; courriel: string }) {
  const g = useGestesEquipe();
  return (
    <>
      <button type="button" className={BOUTON2} onClick={() => void g.renvoyer(id)}>
        {TQ.renvoyer}
      </button>
      <PlusDeGestes texte={TA.retirerLInvitation} icone="fermer" faire={() => g.retirerInvitation(id, courriel)} />
      {g.fenetres}
    </>
  );
}

export function GestesFicheRole({ role }: { role: RoleLigne }) {
  const g = useGestesEquipe();
  const [renommer, setRenommer] = useState(false);
  return (
    <>
      <button type="button" className={BOUTON2} onClick={() => setRenommer(true)}>
        {TA.renommer}
      </button>
      <PlusDeGestes texte={TA.supprimer} icone="corbeille" faire={() => g.supprimerRole(role)} />
      <FenetreNomRole role={role} ouvert={renommer} onFermer={() => setRenommer(false)} />
      {g.fenetres}
    </>
  );
}

/** Les droits par groupe, dans l'ordre de la toile ; un droit sans groupe ici n'existe pas dans l'admin. */
const GROUPES: readonly { titre: string; droits: readonly Droit[] }[] = [
  { titre: TA.groupeClients, droits: ["clients.voir", "clients.creer"] },
  { titre: TA.groupeVersions, droits: ["versions.preparer", "clients.piloter", "acces.gerer", "installations.gerer"] },
  { titre: TA.groupeCouts, droits: ["couts.voir", "tarifs.regler"] },
  { titre: TA.groupeComptes, droits: ["comptes.voir", "comptes.gerer"] },
  { titre: TA.groupeClones, droits: ["clones.voir", "clones.gerer"] },
  { titre: TA.groupeEquipe, droits: ["equipe.gerer", "journal.voir", "alertes.regler"] },
];

/**
 * Les droits d'un rôle, par groupe, en cases (toile, .kq-droit) : un clic coche ou décoche et part aussitôt (un choix de
 * réglage, sans question). libres : les droits que le membre peut cocher (ceux qu'il a, sur un rôle qu'il peut écrire) ; les
 * autres restent figés.
 */
export function DroitsDuRole({ role, droits: depart, libres }: { role: string; droits: Droit[]; libres: Droit[] }) {
  const dire = useNote();
  const router = useRouter();
  const [droits, setDroits] = useState(depart);
  const [envoi, setEnvoi] = useState(false);
  async function basculer(d: Droit) {
    const avant = droits;
    const apres = droits.includes(d) ? droits.filter((x) => x !== d) : [...droits, d];
    setDroits(apres);
    setEnvoi(true);
    try {
      await envoyer(`/api/admin/equipe/roles/${encodeURIComponent(role)}`, "PATCH", { droits: apres });
      router.refresh();
    } catch (e) {
      setDroits(avant);
      dire(refusDe(e).erreur);
    } finally {
      setEnvoi(false);
    }
  }
  return (
    <div className="kjq-panneau kq-droits">
      {GROUPES.map((g) => (
        <div key={g.titre} role="group" aria-label={g.titre} className="kq-groupe-droits">
          <span className="kq-groupe">{g.titre}</span>
          {g.droits.map((d) => {
            const libre = libres.includes(d);
            const coche = droits.includes(d);
            return (
              <button
                key={d}
                type="button"
                role="checkbox"
                aria-checked={coche}
                aria-disabled={!libre || envoi}
                onClick={() => libre && !envoi && basculer(d)}
                className={"kq-droit" + (libre ? "" : " fixe")}
              >
                <span aria-hidden className="kq-case">
                  <Icone nom="ok" className="size-3" />
                </span>
                {TQ.nomsDroits[d]}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/**
 * Le périmètre ou la fin d'accès d'un membre (gardés du socle : la toile ne les change pas, écart listé pour Julien) : une
 * petite fenêtre, puis la question, parce qu'un périmètre réduit coupe un accès.
 */
export function ChangerAcces({ membre, nom, quoi, externe, tousPermis, perimetre, fin: finDepart }: {
  membre: string;
  nom: string;
  quoi: "perimetre" | "fin";
  externe: boolean;
  tousPermis: boolean;
  /** Le périmètre tel que le membre le voit : la liste ne reprend que les clients qu'il partage. */
  perimetre: "tous" | string[];
  fin: string | null;
}) {
  const { erreur, setErreur, faire } = useGeste();
  const { avant, fenetre } = useDemande();
  const [ouvert, setOuvert] = useState(false);
  const [mode, setMode] = useState<"tous" | "liste">(perimetre === "tous" ? "tous" : "liste");
  const [liste, setListe] = useState(perimetre === "tous" ? "" : perimetre.join(", "));
  const [fin, setFin] = useState<string | null>(finDepart);
  const tous = tousPossible(externe, tousPermis);
  const url = `/api/admin/equipe/membres/${encodeURIComponent(membre)}`;
  const corps = () => (quoi === "perimetre" ? { perimetre: perimetreDe(tous ? mode : "liste", liste) } : { finAcces: fin });
  return (
    <>
      <button
        type="button"
        className="kq-choix"
        aria-label={quoi === "perimetre" ? TA.changerPerimetre : TA.changerFinAcces}
        onClick={() => {
          setMode(perimetre === "tous" ? "tous" : "liste");
          setListe(perimetre === "tous" ? "" : perimetre.join(", "));
          setFin(finDepart);
          setErreur(null);
          setOuvert(true);
        }}
      >
        {TA.changer}
        <Icone nom="droite" className="size-[14px]" />
      </button>
      <Fenetre ouvert={ouvert} onFermer={() => setOuvert(false)} titre={quoi === "perimetre" ? TA.perimetre : TA.finAcces}>
        <form onSubmit={avant(quoi === "perimetre" ? TA.perimetreQuestion(nom) : TA.finAccesQuestion(nom), TA.confirmer, () => void faire(url, "PATCH", corps(), () => setOuvert(false)))} className="flex flex-col gap-5">
          {quoi === "perimetre" ? (
            <div className="flex flex-col gap-2.5">
              <Pilules nom={TA.perimetre} valeurs={[{ id: "tous", nom: TA.tousLesClients, eteint: !tous }, { id: "liste", nom: TA.uneListe }]} valeur={tous ? mode : "liste"} onChoix={setMode} />
              {(!tous || mode === "liste") && <input aria-label={TA.uneListe} value={liste} onChange={(e) => setListe(e.target.value)} className={CHAMP} />}
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              <Pilules nom={TA.finAcces} valeurs={[{ id: "sans", nom: TA.sansFin }, { id: "jour", nom: TA.valableJusqua }]} valeur={fin === null ? "sans" : "jour"} onChoix={(v) => (v === "sans" ? setFin(null) : fin === null && setFin(""))} />
              {fin !== null && <input type="date" aria-label={TA.finAcces} value={fin} onChange={(e) => setFin(e.target.value)} className={CHAMP} />}
            </div>
          )}
          <ErreursChamps erreur={erreur} />
          <Bas onAnnuler={() => setOuvert(false)} bouton={TA.enregistrer} pret={fin !== ""} />
        </form>
      </Fenetre>
      {fenetre}
    </>
  );
}
