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

import { codeLangue, cookieLangue } from "@/components/clone/premiers-pas/langues";

describe("le cookie de la langue", () => {
  it("ne garde qu'un code de la liste, sinon fr", () => {
    expect(codeLangue("de")).toBe("de");
    expect(codeLangue("pt-BR")).toBe("pt-BR");
    for (const v of [undefined, null, "", "xx", "DE", "fr;x=1", "<script>"]) expect(codeLangue(v)).toBe("fr");
  });
  it("pose un an, tout le site, Lax, Secure sur https seulement", () => {
    expect(cookieLangue("it", true)).toBe("langue=it; Path=/; Max-Age=31536000; SameSite=Lax; Secure");
    expect(cookieLangue("zz", false)).toBe("langue=fr; Path=/; Max-Age=31536000; SameSite=Lax");
  });
});
