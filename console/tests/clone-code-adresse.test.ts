import { describe, expect, it } from "vitest";
import { cleAdresseIp } from "@/lib/clone-code";

// La part d'une adresse dans les limites de la console est celle que la porte du clone compte aussi (cleAdresseDictee).

describe("la part d'une adresse IP", () => {
  it("une IPv4 entière, même portée par une IPv6 ; une adresse inconnue, telle quelle", () => {
    expect(cleAdresseIp("192.0.2.1")).toBe("192.0.2.1");
    expect(cleAdresseIp("::ffff:192.0.2.1")).toBe("192.0.2.1");
    expect(cleAdresseIp("inconnue")).toBe("inconnue");
  });

  it("une IPv6 réduite à son /56, quelle que soit la façon de l'écrire", () => {
    for (const a of ["2001:db8:1:ab00::1", "2001:0DB8:0001:abff:1:2:3:4", "2001:db8:1:ab12::"]) expect(cleAdresseIp(a)).toBe("2001:db8:1:ab00/56");
    expect(cleAdresseIp("2001:db8:1:ac00::1")).toBe("2001:db8:1:ac00/56");
    expect(cleAdresseIp("2001:db8::1")).toBe("2001:db8:0:0/56");
  });
});
