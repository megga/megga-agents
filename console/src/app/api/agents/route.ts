import { T } from "@/lib/textes";
import { creer, lister, Refus, retirer } from "@/lib/agents";
import { sessionDe } from "@/lib/auth";
import { pret } from "@/lib/base";
import { estClone } from "@/lib/clone";
import { jsonBorne } from "@/lib/corps-borne";
import { inscrire, nonBranches, serveurAgents } from "@/lib/serveur-agents";
import { connection } from "next/server";

export async function GET(requete: Request) {
  await connection(); // à la requête seulement, jamais pré-rendue à la construction
  if (!serveurAgents()) return nonBranches();
  const s = await sessionDe(requete);
  if (!s || (await estClone(await pret(), s.user.id))) return Response.json({ erreur: T.connectezVous }, { status: 401 });
  return Response.json({ agents: await lister(await pret(), s.user.id) });
}

export async function POST(requete: Request) {
  if (!serveurAgents()) return nonBranches();
  const s = await sessionDe(requete);
  if (!s || (await estClone(await pret(), s.user.id))) return Response.json({ erreur: T.connectezVous }, { status: 401 });
  let agent;
  try {
    agent = await creer(await pret(), s.user.id, await jsonBorne(requete));
  } catch (e) {
    if (e instanceof Refus) return Response.json({ erreur: e.message }, { status: e.statut });
    throw e;
  }
  try {
    await inscrire(agent.id, { prenom: agent.prenom, metier: agent.metier, entreprise: s.user.name || "Votre entreprise" });
  } catch (e) {
    await retirer(await pret(), s.user.id, agent.id);
    console.error("création d'agent :", e);
    return Response.json({ erreur: T.serviceIndisponible }, { status: 502 });
  }
  return Response.json({ agent }, { status: 201 });
}
