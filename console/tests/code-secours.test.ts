import { describe, expect, it } from "vitest";
import { codeSecours } from "@/lib/preuve";

// Un code de secours tel que Better Auth le compare (dix signes : cinq, un tiret, cinq), quelle que soit la façon de le taper :
// dans la fenêtre de la preuve comme à la connexion du clone et de l'équipe.

describe("le code de secours tapé", () => {
  it("le tiret remis s'il manque ; les espaces ôtés", () => {
    expect(codeSecours("aB3dE7fG9h")).toBe("aB3dE-7fG9h");
    expect(codeSecours(" aB3dE 7fG9h ")).toBe("aB3dE-7fG9h");
    expect(codeSecours("aB3dE-7fG9h")).toBe("aB3dE-7fG9h");
    expect(codeSecours("aB3dE - 7fG9h")).toBe("aB3dE-7fG9h");
  });

  it("les majuscules et minuscules gardées (Better Auth les distingue) ; un code d'une autre forme, tel quel sans espaces", () => {
    expect(codeSecours("ABCDEfghij")).toBe("ABCDE-fghij");
    expect(codeSecours("abc")).toBe("abc");
    expect(codeSecours("aB3dE-7fG9")).toBe("aB3dE-7fG9");
    expect(codeSecours("aB3dE_7fG9h")).toBe("aB3dE_7fG9h");
  });
});
