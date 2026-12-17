import { describe, expect, it } from "vitest";
import { CODES_LANGUES } from "@/components/clone/premiers-pas/langues";
import { TC } from "@/lib/textes-clone";

describe("la liste des langues de l'onboarding", () => {
  it("donne un code ISO à chaque nom, sans doublon", () => {
    const codes = TC.premiersPas.langues.map((n) => CODES_LANGUES[n]);
    expect(codes.every((c) => typeof c === "string" && /^[a-z]{2,3}(-[A-Za-z]+)?$/.test(c))).toBe(true);
    expect(new Set(codes).size).toBe(TC.premiersPas.langues.length);
    expect(Object.keys(CODES_LANGUES).length).toBe(TC.premiersPas.langues.length);
  });
});
