// Les missions confiées à un agent (docs/clones-et-agents.md, levier 4). Les premiers pas écrivent missions.agent
// (onboarding.ts) ; une fois acceptée, la mission arrive dans les consignes de cet agent, et le clone la lit avec le rang de
// l'agent, pour la lui confier. Une mission ne va jamais chez un autre agent ; l'agent supprimé, elle revient au clone.

import { beforeEach, describe, expect, it } from "vitest";
import { MISSIONS_MAX } from "../src/titulaire/lectures";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { appel, dans, inscrire, journal, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

const COMPTABLE = "finance-bookkeeper-controller";
const AU_CLONE = "Trier les mails du matin";
const AU_COMPTABLE = "Relancer les factures en retard";
const A_L_AUTRE = "Préparer la veille du marché";

/** Les consignes parties chez un modèle, dans l'ordre : celles du clone, ou celles d'un autre agent. */
const consignes = async () =>
  (await journal()).flatMap((x) => {
    if (x.chemin === "/v1/messages") return [(JSON.parse(x.corps) as Json).system.map((s: { text: string }) => s.text).join("\n") as string];
    if (x.chemin.endsWith("/chat/completions")) {
      const systeme = String((JSON.parse(x.corps) as Json).messages?.[0]?.content ?? "");
      return systeme.includes("an AI agent working for") || systeme.includes("the personal AI clone of") ? [systeme] : [];
    }
    return [];
  });
const duClone = (l: string[]) => l.filter((s) => s.includes("the personal AI clone of")).at(-1) ?? "";
const dUnAgent = (l: string[]) => l.filter((s) => s.includes("an AI agent working for")).at(-1) ?? "";

/** Une mission écrite comme les premiers pas l'écrivent, dans l'état donné, confiée à `agent` (null : au clone). */
const poser = (titulaire: string, texte: string, agent: number | null, etat = "acceptee") =>
  dans(titulaire, async (x) => {
    const m = x as unknown as VraiMagasin;
    m.sql(
      "INSERT INTO missions (description_c, corvee_c, domaine, etat, autonomie, agent, cree_le) VALUES (?, ?, 'mails', ?, 'proposer', ?, ?)",
      await m.c(texte, "missions:description"),
      await m.c(texte, "missions:corvee"),
      etat,
      agent,
      Date.now(),
    );
  });

beforeEach(viderJournaux);

describe("une mission confiée à un agent", () => {
  it("arrive à cet agent, et à lui seul ; le clone la lit avec le rang de l'agent", async () => {
    const { jeton, titulaire } = await inscrire("missions-agents@exemple.fr");
    const comptable = (await appel("/agents", jeton, { prenom: "Lea", specialite: { catalogue: COMPTABLE } })).corps.id as number;
    const autre = (await appel("/agents", jeton, { prenom: "Tom", specialite: { libre: "Veille de marché" } })).corps.id as number;
    await poser(titulaire, AU_CLONE, null);
    await poser(titulaire, AU_COMPTABLE, comptable);
    await poser(titulaire, A_L_AUTRE, autre);

    // L'agent : sa mission, sous le même titre que celles du clone ; ni celle du clone, ni celle d'un autre agent.
    await appel(`/agents/${comptable}/messages`, jeton, { texte: "Bonjour." });
    const agent = dUnAgent(await consignes());
    expect(agent).toContain("Chores they entrusted to you");
    expect(agent).toContain(`- ${AU_COMPTABLE}`);
    expect(agent).not.toContain(AU_CLONE);
    expect(agent).not.toContain(A_L_AUTRE);
    expect(agent).not.toContain("entrusted to one of their other agents");

    // Le clone : la sienne sous « entrusted to you », celles des autres à part, chacune avec le rang de son agent.
    await viderJournaux();
    await appel("/messages", jeton, { texte: "Bonjour." });
    const clone = duClone(await consignes());
    const [siennes, autres] = clone.split("Chores they entrusted to one of their other agents");
    expect(siennes).toContain(`- ${AU_CLONE}`);
    expect(siennes).not.toContain(AU_COMPTABLE);
    expect(autres).toContain(`- agent ${comptable}: ${AU_COMPTABLE}`);
    expect(autres).toContain(`- agent ${autre}: ${A_L_AUTRE}`);
    expect(autres.split("\n").filter((l) => l.startsWith("- agent ")).length).toBe(2);
    // Le clone garde la main quand il ne peut pas confier (une routine, le tri, après un contenu lu) : la consigne le dit.
    expect(autres).toContain("When you do not have it, or it refuses, the chore is yours to do");
  });

  it("une mission encore proposée n'arrive à personne", async () => {
    const { jeton, titulaire } = await inscrire("missions-agents-proposee@exemple.fr");
    const comptable = (await appel("/agents", jeton, { prenom: "Lea", specialite: { catalogue: COMPTABLE } })).corps.id as number;
    await poser(titulaire, AU_COMPTABLE, comptable, "proposee");
    await appel(`/agents/${comptable}/messages`, jeton, { texte: "Bonjour." });
    await appel("/messages", jeton, { texte: "Bonjour." });
    const lues = await consignes();
    // Les deux ont bien travaillé : sans consignes lues, l'absence ne prouverait rien.
    expect(dUnAgent(lues)).not.toBe("");
    expect(duClone(lues)).not.toBe("");
    for (const s of lues) expect(s).not.toContain(AU_COMPTABLE);
  });

  it("une mission de classe A reste hors des consignes, chez l'agent comme chez le clone", async () => {
    const { jeton, titulaire } = await inscrire("missions-agents-classe-a@exemple.fr");
    const comptable = (await appel("/agents", jeton, { prenom: "Lea", specialite: { catalogue: COMPTABLE } })).corps.id as number;
    await poser(titulaire, "Payer le loyer depuis l'IBAN FR76 3000 6000 0112 3456 7890 189", comptable);
    await poser(titulaire, AU_COMPTABLE, comptable);
    await appel(`/agents/${comptable}/messages`, jeton, { texte: "Bonjour." });
    await appel("/messages", jeton, { texte: "Bonjour." });
    const lues = await consignes();
    expect(dUnAgent(lues)).toContain(`- ${AU_COMPTABLE}`);
    for (const s of lues) expect(s).not.toContain("FR76");
  });

  it("la borne des missions vaut par agent : celles de l'un ne font pas tomber celles d'un autre", async () => {
    const { jeton, titulaire } = await inscrire("missions-agents-borne@exemple.fr");
    const comptable = (await appel("/agents", jeton, { prenom: "Lea", specialite: { catalogue: COMPTABLE } })).corps.id as number;
    const autre = (await appel("/agents", jeton, { prenom: "Tom", specialite: { libre: "Veille de marché" } })).corps.id as number;
    await poser(titulaire, A_L_AUTRE, autre);
    for (let i = 1; i <= MISSIONS_MAX + 1; i++) await poser(titulaire, `Mission comptable ${i} sur ${MISSIONS_MAX + 1}`, comptable);
    await appel(`/agents/${comptable}/messages`, jeton, { texte: "Bonjour." });
    const agent = dUnAgent(await consignes());
    // Les MISSIONS_MAX dernières : la première est tombée, la dernière est là.
    expect(agent).not.toContain(`- Mission comptable 1 sur ${MISSIONS_MAX + 1}`);
    expect(agent).toContain(`- Mission comptable ${MISSIONS_MAX + 1} sur ${MISSIONS_MAX + 1}`);
    await viderJournaux();
    await appel("/messages", jeton, { texte: "Bonjour." });
    const clone = duClone(await consignes());
    expect(clone).toContain(`- agent ${autre}: ${A_L_AUTRE}`);
    expect(clone.split("\n").filter((l) => l.startsWith(`- agent ${comptable}: `)).length).toBe(MISSIONS_MAX);
  });

  it("l'agent supprimé, sa mission revient au clone ; un rang qui n'est celui d'aucun agent aussi", async () => {
    const { jeton, titulaire } = await inscrire("missions-agents-supprime@exemple.fr");
    const comptable = (await appel("/agents", jeton, { prenom: "Lea", specialite: { catalogue: COMPTABLE } })).corps.id as number;
    await poser(titulaire, AU_COMPTABLE, comptable);
    expect((await appel(`/agents/${comptable}`, jeton, undefined, "DELETE")).statut).toBe(200);
    // La suppression rend la mission au clone (agents.ts) ; une ligne restée avec un rang sans agent ne se perd pas non plus.
    await poser(titulaire, A_L_AUTRE, 987);
    await appel("/messages", jeton, { texte: "Bonjour." });
    const clone = duClone(await consignes());
    expect(clone).toContain(`- ${AU_COMPTABLE}`);
    expect(clone).toContain(`- ${A_L_AUTRE}`);
    expect(clone).not.toContain("entrusted to one of their other agents");
  });
});
