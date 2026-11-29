// La parité de la configuration avec le noyau Python (noyau/config_clone.py) : les mêmes cas donnent le même
// verdict des deux côtés, et les listes du moteur sont celles du schéma exporté.

import { describe, expect, it } from "vitest";
import { ConfigInvalide, configDeDepart, lireConfig } from "../commun/config";
import cas from "../commun/config.cas.json";
import schema from "../commun/config.schema.json";
import { autonomieDeDepart, DOMAINES, GENRES, NIVEAUX } from "../src/titulaire/autonomie";

const defs = (schema as any).$defs;

describe("la configuration, comme le noyau la lit", () => {
  for (const c of cas as { nom: string; valide: boolean; config: unknown }[]) {
    it(c.nom, () => {
      if (c.valide) expect(() => lireConfig(c.config)).not.toThrow();
      else expect(() => lireConfig(c.config)).toThrow(ConfigInvalide);
    });
  }

  it("les domaines, les genres et les niveaux sont ceux du schéma", () => {
    expect([...DOMAINES].sort()).toEqual(Object.keys(defs.Autonomie.properties).sort());
    expect([...GENRES].sort()).toEqual(Object.keys(defs.AutonomieDomaine.properties).sort());
    for (const g of GENRES) expect([...NIVEAUX].sort()).toEqual([...defs.AutonomieDomaine.properties[g].enum].sort());
  });

  it("le départ prudent est le même des deux côtés", () => {
    const c = configDeDepart({ titulaire: "t_5E1F", zone: "europe" });
    expect(c.clone.autonomie).toEqual(autonomieDeDepart());
    expect(c).toMatchObject({ id: "t-5e1f", version: 2, metier: "clone", nom_agent: "Clone", clone: { point_du_jour: "07:30", niveau: "standard" } });
    expect(lireConfig(JSON.parse(JSON.stringify(c)))).toEqual(c);
  });
});
