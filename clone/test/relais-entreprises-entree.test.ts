// L'entrée des entreprises, jointe par de vraies liaisons (plan 26.E, E3) : avec la marque, sans elle, et l'entrée des titulaires.
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { signer } from "../commun/enveloppe";
import type { RelaisEntreprisesRpc } from "../commun/relais";
import { LISTE_ESSAI } from "./relais-entreprises-reglages";

type Liaison = Service & RelaisEntreprisesRpc;
const { RELAIS_ENTREPRISES, RELAIS_SANS_MARQUE, RELAIS_AUTRE_MARQUE, RELAIS, FAUX } = env as unknown as Record<"RELAIS_ENTREPRISES" | "RELAIS_SANS_MARQUE" | "RELAIS_AUTRE_MARQUE" | "RELAIS", Liaison> & { FAUX: Fetcher };

const [UNE] = LISTE_ESSAI;
const entreprise = UNE.empreintes[0];
const corps = new TextEncoder().encode('{"jsonrpc":"2.0",  "id":1,"method":"tools/call","params":{"name":"lire_dossier","arguments":{"numero":"é"}}}');

async function appels() {
  const s = await signer({ v: 1, methode: "POST", chemin: "/mcp", cle: 1, destinataire: UNE.adresse, id: "appel-0000000001", heure: 1_900_000_000_000, portee: "visiteur", canal: "site", personne: "p-42" }, corps, "secret");
  const a = { entreprise, cle: "mge_cle-d-entree-de-l-entreprise-des-essais0123", ...s, corps };
  return {
    destination: (l: Liaison) => l.destination({ entreprise }),
    listerGestes: (l: Liaison) => l.listerGestes(a),
    appelerGeste: (l: Liaison) => l.appelerGeste(a),
    remettreSignal: (l: Liaison) => l.remettreSignal(a),
    envoyerMeta: (l: Liaison) => l.envoyerMeta({ entreprise, canal: "whatsapp", compte: UNE.whatsapp[0], jeton: "jetonDeCanalDesEssais0123456789", corps: new TextEncoder().encode("{}") }),
  } satisfies Record<keyof RelaisEntreprisesRpc, (l: Liaison) => unknown>;
}
const sorties = async () => (await (await FAUX.fetch("https://x/__journal")).json()) as { methode: string; hote: string; chemin: string; corps: string }[];
const vider = () => FAUX.fetch("https://x/__journal", { method: "DELETE" });

describe("L'entrée des entreprises du relais", () => {
  it("avec la marque : le corps signé arrive tel quel à l'adresse de la liste", async () => {
    await vider();
    const a = await appels();
    expect(await a.destination(RELAIS_ENTREPRISES)).toEqual({ adresse: UNE.adresse });
    // Personne ne sert cette adresse dans les essais : 404.
    expect(await a.appelerGeste(RELAIS_ENTREPRISES)).toEqual({ refus: "statut" });
    expect(await a.envoyerMeta(RELAIS_ENTREPRISES)).toMatchObject({ statut: 404 });
    expect((await sorties()).map(({ methode, hote, chemin, corps: c }) => ({ methode, hote, chemin, corps: c }))).toEqual([
      { methode: "POST", hote: "gestes.exemple.test", chemin: "/mcp", corps: new TextDecoder().decode(corps) },
      { methode: "POST", hote: "graph.facebook.com", chemin: `/v26.0/${UNE.whatsapp[0]}/messages`, corps: "{}" },
    ]);
  });

  it("sans la marque, ou avec une autre, les cinq méthodes refusent et rien ne sort", async () => {
    await vider();
    for (const l of [RELAIS_SANS_MARQUE, RELAIS_AUTRE_MARQUE]) for (const [nom, f] of Object.entries(await appels())) expect(await f(l), nom).toEqual({ refus: "liste" });
    expect(await sorties()).toEqual([]);
  });

  it("l'entrée des titulaires n'expose aucune des cinq méthodes, et l'entrée des entreprises aucune des siennes", async () => {
    for (const [nom, f] of Object.entries(await appels())) await expect((async () => f(RELAIS))(), nom).rejects.toThrow(/does not implement/);
    const l = RELAIS_ENTREPRISES as unknown as { listerOutilsTiers(d: { url: string }): Promise<unknown> };
    await expect((async () => l.listerOutilsTiers({ url: "https://outils.example/mcp" }))()).rejects.toThrow(/does not implement/);
  });
});
