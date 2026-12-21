import { describe, expect, it, vi } from "vitest";
import { POST as apple } from "@/app/api/clone/apple/route";
import { CORPS_ANONYME_MAX, lireJsonBorne, lireTexteBorne } from "@/lib/corps";

// Le corps d'une requête ne se lit jamais au-delà de sa borne (lib/corps.ts) : sur le poids annoncé d'abord, puis en comptant
// ce qui passe, pour un poids qui ment ou qui manque.

vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => { throw new Error("la base n'est pas lue pour un corps refusé"); } }));

/** Un corps en flux, sans poids annoncé : `morceaux` morceaux de `taille` octets, et le nombre de morceaux réellement lus. */
function flux(morceaux: number, taille: number) {
  const etat = { lus: 0 };
  const corps = new ReadableStream<Uint8Array>({
    pull(c) {
      if (etat.lus >= morceaux) return c.close();
      etat.lus++;
      c.enqueue(new Uint8Array(taille).fill(120));
    },
  });
  const requete = new Request("http://localhost/x", { method: "POST", body: corps, duplex: "half" } as RequestInit);
  return { requete, etat };
}

describe("le corps borné", () => {
  it("rend le JSON sous la borne, null s'il est illisible", async () => {
    const poster = (body: string) => new Request("http://localhost/x", { method: "POST", body });
    expect(await lireJsonBorne(poster('{"a":"é"}'), 100)).toEqual({ corps: { a: "é" }, tropGrand: false });
    expect(await lireJsonBorne(poster("pas du json"), 100)).toEqual({ corps: null, tropGrand: false });
    expect(await lireJsonBorne(new Request("http://localhost/x", { method: "POST" }), 100)).toEqual({ corps: null, tropGrand: false });
    expect(await lireTexteBorne(poster("x".repeat(100)), 100)).toBe("x".repeat(100));
    expect(await lireTexteBorne(poster("x".repeat(101)), 100)).toBeNull();
  });

  it("refuse sur le poids annoncé sans rien lire, même illisible", async () => {
    for (const annonce of ["101", "-1", "1e3", "beaucoup"]) {
      const { requete, etat } = flux(3, 10);
      requete.headers.set("content-length", annonce);
      expect(await lireJsonBorne(requete, 100)).toEqual({ corps: null, tropGrand: true });
      expect(etat.lus).toBeLessThanOrEqual(1); // un flux prépare son premier morceau dès sa création : rien de plus n'est tiré
    }
  });

  it("s'arrête de lire dès que le flux dépasse, sans poids annoncé ou avec un poids qui ment", async () => {
    const sans = flux(1000, 1024);
    expect(await lireJsonBorne(sans.requete, 4096)).toEqual({ corps: null, tropGrand: true });
    expect(sans.etat.lus).toBeLessThan(10);
    const menteur = flux(1000, 1024);
    menteur.requete.headers.set("content-length", "10");
    expect(await lireJsonBorne(menteur.requete, 4096)).toEqual({ corps: null, tropGrand: true });
    expect(menteur.etat.lus).toBeLessThan(10);
  });

  it("la notification d'Apple, sans session ni origine : 413 au-delà de 64 Kio, avant toute lecture de la base", async () => {
    const { requete, etat } = flux(10_000, 1024);
    expect((await apple(requete)).status).toBe(413);
    expect(etat.lus * 1024).toBeLessThan(CORPS_ANONYME_MAX + 8 * 1024);
  });
});
