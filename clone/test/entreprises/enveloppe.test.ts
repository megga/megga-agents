import { describe, expect, it } from "vitest";
import cas from "../../commun/enveloppe.cas.json";
import { FENETRE_MS, lireEnveloppe, signer, verifierEnveloppe } from "../../commun/enveloppe";

const octets = (t: string) => new TextEncoder().encode(t);
const secrets = new Map(Object.entries(cas.secrets).map(([v, s]) => [Number(v), s]));

describe("L'enveloppe : les cas partagés avec le système d'une entreprise", () => {
  it.each(cas.cas)("$nom : $attendu", async (c) => {
    const r = await verifierEnveloppe({ enveloppe: c.enveloppe, signature: c.signature, corps: octets(c.corps), ...c.recu, secrets });
    expect("refus" in r ? r.refus : "ok").toBe(c.attendu);
  });

  it("se signe à l'identique : même enveloppe, mêmes octets", async () => {
    expect(FENETRE_MS).toBe(cas.fenetre_ms);
    for (const c of cas.cas.filter((x) => x.attendu === "ok")) {
      const e = lireEnveloppe(c.enveloppe)!;
      expect(await signer(e, octets(c.corps), secrets.get(e.cle)!)).toEqual({ enveloppe: c.enveloppe, signature: c.signature });
    }
  });

  it("refuse un champ en trop, un champ absent et une personne sans canal", () => {
    const e = lireEnveloppe(cas.cas[0].enveloppe)!;
    const b = (v: unknown) => btoa(JSON.stringify(v)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    expect(lireEnveloppe(b(e))).toEqual(e);
    const { portee: _, ...sans } = e;
    for (const v of [{ ...e, plus: 1 }, sans, { ...e, canal: "" }, { ...e, personne: "" }, { ...e, id: "court" }, { ...e, chemin: "mcp" }, { ...e, personne: "a\nb" }, [], null])
      expect(lireEnveloppe(b(v))).toBeNull();
  });
});
