// La liste fermée du relais (relais/src/liste.ts), lue par le Worker et par outils/liste-relais.mjs avant d'être posée.
import { expect, it } from "vitest";
import { lireListe } from "../relais/src/liste";
import { LISTE_ESSAI } from "./relais-entreprises-reglages";

const [UNE, AUTRE] = LISTE_ESSAI;
const lire = (v: unknown) => lireListe(typeof v === "string" ? v : JSON.stringify(v));
const seule = (x: object) => lire([{ ...UNE, ...x }]);

it("une liste juste se lit, vide ou en pleine rotation, sur une ligne ou plusieurs", () => {
  expect(lire(LISTE_ESSAI)).toEqual({ entreprises: LISTE_ESSAI });
  expect(lire(JSON.stringify(LISTE_ESSAI, null, 2))).toEqual({ entreprises: LISTE_ESSAI });
  expect(lire([])).toEqual({ entreprises: [] });
});

it("une liste illisible, ou qui n'a pas exactement sa forme, est en faute", () => {
  const { instagram: _, ...sans } = UNE;
  for (const v of ["", "{", "null", "{}", [null], [[]], [sans], [{ ...UNE, plus: 1 }], [{ ...UNE, whatsapp: "100000000000042" }]]) expect(lire(v), JSON.stringify(v)).toHaveProperty("faute");
  // Un champ écrit deux fois : JSON.parse ne garde que le second, sans rien dire.
  expect(lire(JSON.stringify([UNE]).replace('"adresse":', '"adresse":"https://ailleurs.exemple.test/mcp","adresse":'))).toHaveProperty("faute");
});

it("une ou deux empreintes par entreprise, jamais celle d'une autre", () => {
  const [a, b] = UNE.empreintes;
  for (const empreintes of [[], [a, a], [a, b, "c".repeat(64)], [a.toUpperCase()], [a.slice(1)], ["cabinet-1"], [1], a]) expect(seule({ empreintes }), JSON.stringify(empreintes)).toHaveProperty("faute");
  expect(lire([UNE, { ...AUTRE, empreintes: [b] }])).toEqual({ faute: "entreprise 2 : une empreinte est déjà dans la liste" });
});

it("deux entreprises n'ont ni la même adresse, ni le même compte, même d'un canal à l'autre", () => {
  expect(lire([UNE, { ...AUTRE, adresse: UNE.adresse }])).toEqual({ faute: "entreprise 2 : son adresse est déjà dans la liste" });
  expect(lire([UNE, { ...AUTRE, whatsapp: UNE.whatsapp }])).toEqual({ faute: "entreprise 2 : un compte est déjà dans la liste" });
  expect(lire([UNE, { ...AUTRE, instagram: UNE.whatsapp }])).toEqual({ faute: "entreprise 2 : un compte est déjà dans la liste" });
  // La route des signaux de l'une n'est pas l'adresse de l'autre, dans un ordre comme dans l'autre.
  const chez = { ...AUTRE, adresse: `${UNE.adresse}/signaux` };
  expect(lire([UNE, chez])).toHaveProperty("faute");
  expect(lire([chez, UNE])).toHaveProperty("faute");
  // Le même domaine sous un autre chemin est une autre adresse.
  expect(lire([UNE, { ...AUTRE, adresse: "https://gestes.exemple.test/mcp-2" }])).toHaveProperty("entreprises");
});

it("un compte est une suite de chiffres", () => {
  for (const c of ["me", "", "12", "100000000000042/x", "0100000000000042", 100000000000042]) expect(seule({ whatsapp: [c] }), String(c)).toHaveProperty("faute");
});

it("l'adresse : une seule écriture, jamais locale, jamais de MEGGA", () => {
  for (const adresse of [
    "http://gestes.exemple.test/mcp", "https://gestes.exemple.test", "https://gestes.exemple.test/", "https://gestes.exemple.test/mcp/", "https://gestes.exemple.test//mcp",
    "https://gestes.exemple.test/mcp?a=1", "https://gestes.exemple.test/mcp?", "https://gestes.exemple.test/mcp#a", "https://gestes.exemple.test/mcp#", "https://u:p@gestes.exemple.test/mcp",
    "https://gestes.exemple.test:443/mcp", "https://gestes.exemple.test:8443/mcp", "https://Gestes.exemple.test/mcp", "https://gestes.exemple.test./mcp", " https://gestes.exemple.test/mcp",
    "https://gestes.exemple.test/a/../mcp", "https://gestes.exemple.test/%6dcp", "https://gestes.exemple.test\\mcp",
    "https://localhost/mcp", "https://127.0.0.1/mcp", "https://[::1]/mcp", "https://2130706433/mcp", "https://serveur.local/mcp", "https://serveur.internal/mcp", "https://serveur/mcp",
    "https://megga.ai/mcp", "https://clone.megga.ai/mcp", "https://megga.ch/mcp", "https://a.b.megga.ch/mcp", "https://megga.dev/mcp", "https://megga.sh/mcp", "https://un-worker.api-963.workers.dev/mcp", "https://api-963.workers.dev/mcp",
    `https://gestes.exemple.test/${"a".repeat(500)}`, 3, null,
  ])
    expect(seule({ adresse }), String(adresse)).toEqual({ faute: "entreprise 1 : son adresse est refusée" });
  for (const adresse of ["https://megga.ai.exemple.test/mcp", "https://autremegga.ch/mcp", "https://un-worker.autre-compte.workers.dev/mcp"]) expect(seule({ adresse }), adresse).toHaveProperty("entreprises");
});

it("une faute ne répète ni adresse, ni compte, ni empreinte", () => {
  const l = [UNE, { ...AUTRE, adresse: "http://gestes.exemple.test/mcp", whatsapp: ["100000000000042x"] }];
  const r = lire(l) as { faute: string };
  for (const v of ["exemple", "1000", AUTRE.empreintes[0].slice(0, 8)]) expect(r.faute).not.toContain(v);
});
