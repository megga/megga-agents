import "server-only";
import { notFound } from "next/navigation";
import { Icone } from "@/components/admin/icones";
import { PerimetreVu } from "@/components/admin/formulaire";
import { peut, type Acces } from "@/lib/admin/acces";
import { compteVu } from "@/lib/admin/comptes";
import { SUPERADMIN } from "@/lib/admin/droits";
import { TA } from "@/lib/admin/textes";
import { TQ } from "@/lib/admin/textes-equipe";
import { pret } from "@/lib/base";
import { lireEquipe } from "./donnees";
import { ChangerAcces, ChoixRole, DroitsDuRole, FermerFiche, GestesFicheInvitation, GestesFicheMembre, GestesFicheRole, RetourFiche } from "./gestes";

// Les fiches de l'Équipe (toile Console MEGGA, Equipe.dc.html), dans le panneau glissé à droite du tableau : un membre, une
// invitation, un rôle. Chacune relit l'équipe telle que le membre la voit (donnees.ts) ; inconnue, elle donne la page
// introuvable. Le titre est un h2 : le h1 reste celui de l'écran.

/** La tête d'une fiche (toile, .ko-dtete) : le retour (téléphone), le rond ou la tuile, le nom et sa précision, les gestes, ×. */
function Tete({ visuel, nom, sous, actions }: { visuel: React.ReactNode; nom: string; sous: string; actions?: React.ReactNode }) {
  return (
    <>
      <RetourFiche />
      <header className="kjq-dtete kq-dtete">
        {visuel}
        <div className="kjq-dtxt">
          <h2>{nom}</h2>
          {sous && <span>{sous}</span>}
        </div>
        {actions && <div className="kq-actions">{actions}</div>}
        <FermerFiche />
      </header>
    </>
  );
}

const Tuile = ({ icone }: { icone: "envoyer" | "role" }) => (
  <span className="kq-tuile">
    <Icone nom={icone} className="size-5" />
  </span>
);

/** Une ligne « nom, valeur » qui se change (toile, .ko-l) : le nom au-dessus de la valeur, « Changer » à droite. */
function Ligne({ cle, valeur, geste }: { cle: string; valeur: React.ReactNode; geste?: React.ReactNode }) {
  return (
    <div className="kq-l">
      <span className="kq-ltxt">
        <span>{cle}</span>
        <b>{valeur}</b>
      </span>
      {geste}
    </div>
  );
}

function Corps({ children }: { children: React.ReactNode }) {
  return (
    <div className="kjq-dcorps">
      <div className="kjq-pile ko-entre">{children}</div>
    </div>
  );
}

export async function FicheMembre({ a, id }: { a: Acces; id: string }) {
  const db = await pret();
  const e = await lireEquipe(db, a);
  const m = e.membres.find((x) => x.utilisateur === id);
  if (!m) notFound();
  const nom = m.nom || m.courriel;
  const superadmin = m.role === SUPERADMIN;
  // Le périmètre se change en entier : seulement quand le membre le voit en entier (sans clients hors de son propre périmètre).
  const perimetre: "tous" | string[] = m.perimetre === "tous" ? "tous" : m.perimetre.clients;
  const perimetreEntier = m.perimetre === "tous" || m.perimetre.autres === 0;
  const roles = m.externe ? e.pourExterne : e.donnables;
  // Les gestes sur son compte (l'écran Comptes fondu dans l'Équipe) : pour un membre de l'équipe ; ceux d'un externe sont dans
  // l'onglet Accès de son client.
  const c = !m.externe && peut(a, "comptes.gerer") ? await compteVu(db, a, { ...m, derniereConnexion: null }) : null;
  const compte = c && (c.main || c.deuxFacteurs) ? c : null;
  const gestes = compte || m.modifiable ? <GestesFicheMembre id={m.utilisateur} nom={nom} retirable={m.modifiable} compte={compte} /> : undefined;
  const acces = { membre: m.utilisateur, nom, externe: m.externe, tousPermis: e.tousPermis, perimetre, fin: m.finAcces };
  return (
    <article className="kq-fiche">
      <Tete
        visuel={<span className="kjq-ini kjq-ini-grand">{nom.charAt(0).toLocaleUpperCase("fr")}</span>}
        nom={nom}
        sous={m.soi ? TA.vous : m.roleNom}
        actions={gestes}
      />
      <Corps key={m.utilisateur}>
        <div className="kjq-panneau">
          <Ligne cle={TA.role} valeur={m.roleNom} geste={m.modifiable && roles.length > 0 ? <ChoixRole membre={m.utilisateur} nom={nom} actuel={{ id: m.role, nom: m.roleNom }} roles={roles} /> : undefined} />
          {m.sansEspace && <p className="m-0 text-[13.5px] text-muted-ink">{TA.externeRoleFerme}</p>}
          <div className="kjq-kv">
            <span>{TA.statut}</span>
            <b>{m.externe ? TA.externe : TA.interne}</b>
            {!(m.modifiable && !superadmin && perimetreEntier) && (
              <>
                <span>{TA.perimetre}</span>
                <b>
                  <PerimetreVu p={m.perimetre} />
                </b>
              </>
            )}
            {!(m.modifiable && !superadmin) && (
              <>
                <span>{TA.finAcces}</span>
                <b>{m.finAccesLisible}</b>
              </>
            )}
          </div>
          {m.modifiable && !superadmin && perimetreEntier && <Ligne cle={TA.perimetre} valeur={<PerimetreVu p={m.perimetre} />} geste={<ChangerAcces {...acces} quoi="perimetre" />} />}
          {m.modifiable && !superadmin && <Ligne cle={TA.finAcces} valeur={m.finAccesLisible} geste={<ChangerAcces {...acces} quoi="fin" />} />}
        </div>
        <div className="kjq-panneau">
          <div className="kjq-kv">
            <span>{TA.derniereConnexion}</span>
            <b>{m.derniereConnexion}</b>
            <span>{TA.doubleAuthentification}</span>
            <b>{TQ.doubles[m.double]}</b>
          </div>
        </div>
      </Corps>
    </article>
  );
}

export async function FicheInvitation({ a, id }: { a: Acces; id: string }) {
  const e = await lireEquipe(await pret(), a);
  const i = e.invitations.find((x) => x.id === id);
  if (!i) notFound();
  return (
    <article className="kq-fiche">
      <Tete
        visuel={<Tuile icone="envoyer" />}
        nom={i.courriel}
        sous={i.expiree ? TQ.invitationExpiree : TA.invitationEnAttente}
        actions={i.retirable ? <GestesFicheInvitation id={i.id} courriel={i.courriel} /> : undefined}
      />
      <Corps key={i.id}>
        <div className="kjq-panneau">
          <div className="kjq-kv">
            <span>{TA.role}</span>
            <b>{i.roleNom}</b>
            <span>{TA.envoyee}</span>
            <b>{i.envoyee}</b>
            <span>{TA.valableJusqua}</span>
            <b>{i.valableJour}</b>
          </div>
        </div>
      </Corps>
    </article>
  );
}

export async function FicheRole({ a, id }: { a: Acces; id: string }) {
  const e = await lireEquipe(await pret(), a);
  const r = e.roles.find((x) => x.id === id);
  if (!r) notFound();
  return (
    <article className="kq-fiche">
      <Tete
        visuel={<Tuile icone="role" />}
        nom={r.nom}
        sous={r.description}
        actions={r.modifiable ? <GestesFicheRole role={{ id: r.id, nom: r.nom, membres: r.membres, retirable: r.retirable }} /> : undefined}
      />
      <Corps key={r.id}>
        {/* key : de nouveaux droits venus du serveur (un autre onglet, un refus) repartent de lui. */}
        <DroitsDuRole key={r.droits.join(",")} role={r.id} droits={r.droits} libres={r.modifiable ? e.permis : []} />
      </Corps>
    </article>
  );
}
