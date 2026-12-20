import { describe, expect, it } from "vitest";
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
