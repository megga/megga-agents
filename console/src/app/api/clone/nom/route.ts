import { origineAdmise } from "@/lib/admin/garde";
import { pret } from "@/lib/base";
import { changerPrenomALaPorte, cloneDe, garderPrenomAPart, prenomAPart, RefusPorte } from "@/lib/clone";
import { contexteDe, noterActivite } from "@/lib/clone-activite";
import { sessionDuClone } from "@/lib/clone-session";
import { jsonBorne } from "@/lib/corps-borne";
import type { Base } from "@/lib/donnees/base";
import { recente } from "@/lib/preuve";
import { T } from "@/lib/textes";
import { TC } from "@/lib/textes-clone";
import { unParUn } from "@/lib/un-par-un";

// Le prénom d'un clone (docs/clone-agent/24, étape 1) : celui du compte et celui que le clone emploie. Après la preuve
// d'identité de moins de 10 minutes (403 avec preuve: true sinon), la porte d'abord (l'instance), puis le compte ; si le
// compte refuse, la porte reprend l'ancien. Un prénom gardé à part (clone_compte.prenom, un compte qui sert aussi dans une
// entreprise) change là seulement : le nom du compte, celui de l'entreprise, reste. Où écrire se relit au moment d'écrire, dans
// une transaction (l'entreprise a pu changer le nom entre-temps, lib/admin/compte-clone.ts), et les changements d'un même compte
// passent l'un après l'autre (lib/un-par-un.ts) : la porte et la console finissent avec le même prénom. L'activité le note, et un courriel prévient (lib/clone-activite.ts).

const PRENOM = /^[\p{L}][\p{L}' -]{0,39}$/u;

const repondre = (statut: number, corps?: unknown) =>
  corps === undefined ? new Response(null, { status: statut, headers: { "cache-control": "no-store" } }) : Response.json(corps, { status: statut, headers: { "cache-control": "no-store" } });
const refus = (statut: number, erreur: string) => repondre(statut, { erreur });

type Session = { user: { id: string }; session: { preuveLe?: unknown; forteLe?: unknown } };

export async function POST(requete: Request): Promise<Response> {
  if (!origineAdmise(requete)) return refus(403, TC.erreurGenerale);
  const s = (await sessionDuClone(requete)) as Session | null;
  const b = await pret();
  if (!s || !(await cloneDe(b, s.user.id))) return refus(401, TC.erreurGenerale);
  const c = (await jsonBorne(requete)) as { prenom?: unknown } | null;
  const prenom = typeof c?.prenom === "string" ? c.prenom.trim().replace(/\s+/g, " ") : "";
  if (!PRENOM.test(prenom)) return refus(400, TC.nomInvalide);
  if (!recente(s.session.preuveLe) && !recente(s.session.forteLe)) return repondre(403, { erreur: T.preuveAttendue, preuve: true });
  return unParUn(s.user.id, () => changer(b, s.user.id, prenom, requete.headers));
}

/** Le prénom que le clone emploie : celui gardé à part, sinon le nom du compte. */
async function prenomDuClone(b: Base, utilisateur: string): Promise<string | undefined> {
  return (await prenomAPart(b, utilisateur)) ?? (await b.un<{ name: string }>('SELECT name FROM "user" WHERE id = ?', utilisateur))?.name;
}

/** Le prénom, là où il vit au moment d'écrire : gardé à part, il ne touche jamais au nom du compte. */
function ecrirePrenom(b: Base, utilisateur: string, prenom: string, maintenant = new Date()): Promise<void> {
  return b.transaction(async (tx) => {
    if ((await prenomAPart(tx, utilisateur)) !== null) return garderPrenomAPart(tx, utilisateur, prenom);
    await tx.ecrire('UPDATE "user" SET name = ?, "updatedAt" = ? WHERE id = ?', prenom, maintenant.toISOString(), utilisateur);
  });
}

/** La porte reprend l'ancien prénom. Si elle ne répond pas, le journal le dit. */
const reprendre = (titulaire: string, ancien: string) =>
  changerPrenomALaPorte(titulaire, ancien).catch(() => console.error("prénom à reprendre à la porte :", titulaire));

async function changer(b: Base, utilisateur: string, prenom: string, entetes: Headers): Promise<Response> {
  // Relus une fois son tour venu : le changement d'avant est fini, à la porte comme ici.
  const lien = await cloneDe(b, utilisateur);
  const ancien = await prenomDuClone(b, utilisateur);
  if (!lien || ancien === undefined) return refus(401, TC.erreurGenerale);
  if (prenom === ancien) return repondre(204);
  try {
    await changerPrenomALaPorte(lien.titulaire, prenom);
  } catch (e) {
    console.error("prénom à la porte :", e instanceof Error ? e.message : "panne");
    // Sans refus net, la porte a pu le prendre avant de se taire : l'ancien lui est redit.
    if (!(e instanceof RefusPorte) || e.statut >= 500) await reprendre(lien.titulaire, ancien);
    return refus(503, TC.erreurGenerale);
  }
  try {
    await ecrirePrenom(b, utilisateur, prenom);
  } catch {
    await reprendre(lien.titulaire, ancien); // le compte refuse
    return refus(503, TC.erreurGenerale);
  }
  await noterActivite(b, utilisateur, "nom", contexteDe(entetes));
  return repondre(204);
}
