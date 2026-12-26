import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ApercuFixe } from "@/app/clone/(logiciel)/a-valider/ecran";
import { ligneDePiece } from "@/lib/clone-pieces";
import { type Apercu, type ApercuMail, carte, type Carte, type CarteLue } from "@/lib/clone-validation";
import { TC } from "@/lib/textes-clone";

// Les pièces jointes d'un mail à valider : À valider et le journal disent ce qu'il emporte, chaque pièce par son nom entier, son
// genre et sa taille. Une pièce ne se tait jamais, même illisible, même supprimée depuis.

vi.mock("next/navigation", () => ({ usePathname: () => "/clone/a-valider", useRouter: () => ({ refresh: () => {} }) }));

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const MAIL: ApercuMail = { outil: "envoyer_mail", a: { adresse: "julie@exemple.fr", nom: "Julie" }, sujet: "Le devis", corps: "Bonjour", reponseA: null };
const rendre = (apercu: ApercuMail) => renderToStaticMarkup(createElement(ApercuFixe, { apercu }));

describe("la ligne d'une pièce", () => {
  it("son nom entier, son genre, sa taille", () => {
    expect(ligneDePiece({ nom: "Devis mars.pdf", type: "application/pdf", taille: 184_320 })).toBe("Devis mars.pdf (PDF, 180 Ko)");
    expect(ligneDePiece({ nom: "Contrat.docx", type: DOCX, taille: 2_621_440 })).toBe("Contrat.docx (DOCX, 2,5 Mo)");
    expect(ligneDePiece({ nom: "note.txt", type: "text/plain", taille: 0 })).toBe("note.txt (TXT, 0 o)");
    expect(ligneDePiece({ nom: "ventes.csv", type: "text/csv", taille: 34 })).toBe("ventes.csv (CSV, 34 o)");
    expect(ligneDePiece({ nom: "ventes.csv", type: "", taille: 34 })).toBe("ventes.csv (CSV, 34 o)");
  });

  it("le genre vient du type gardé par le moteur, pas du nom", () => {
    expect(ligneDePiece({ nom: "photo.png", type: "application/pdf", taille: 1024 })).toBe("photo.png (PDF, 1 Ko)");
    expect(ligneDePiece({ nom: "photo.png", type: "autre/chose", taille: 1024 })).toBe("photo.png (PNG, 1 Ko)");
  });

  it("une pièce illisible se dit, au lieu de se taire", () => {
    expect(ligneDePiece({ nom: "", type: "application/pdf", taille: 1024 })).toBe(`${TC.pieces.sansNom} (PDF, 1 Ko)`);
    expect(ligneDePiece({ nom: "a.pdf", type: "application/pdf", taille: "gros" })).toBe(`a.pdf (PDF, ${TC.pieces.tailleInconnue})`);
    for (const p of [null, undefined, 3, {}]) expect(ligneDePiece(p)).toBe(`${TC.pieces.sansNom} (${TC.pieces.tailleInconnue})`);
  });

  it("un nom ne renverse pas la lecture et ne fait pas de seconde ligne", () => {
    expect(ligneDePiece({ nom: "facture\u202Efdp.exe\nObjet : autre.pdf", type: "application/pdf", taille: 1024 })).not.toMatch(/[\u202E\n]/);
  });
});

describe("l'aperçu d'un mail", () => {
  it("toutes ses pièces, une par ligne, sous l'objet", () => {
    const h = rendre({ ...MAIL, pieces: [{ nom: "Devis.pdf", type: "application/pdf", taille: 2048 }, { nom: "", type: DOCX, taille: 1024 }, { nom: "Plan.png", type: "image/png", taille: 4096 }] });
    expect(h.match(/data-testid="piece-du-mail"/g)).toHaveLength(3);
    expect(h).toContain("Devis.pdf (PDF, 2 Ko)");
    expect(h).toContain(`${TC.pieces.sansNom} (DOCX, 1 Ko)`);
    expect(h).toContain("Plan.png (PNG, 4 Ko)");
    expect(h.indexOf("Le devis")).toBeLessThan(h.indexOf("Devis.pdf"));
    expect(h).toContain(TC.pieces.duMail(3));
  });

  it("sans pièce, aucune rangée", () => {
    for (const m of [MAIL, { ...MAIL, pieces: [] }]) expect(rendre(m)).not.toContain(TC.pieces.duMail(1));
  });

  it("la carte lue à la porte les garde", () => {
    const pieces = [{ nom: "Devis.pdf", type: "application/pdf", taille: 2048 }];
    expect(carte({ id: 1, domaine: "mails", genre: "envoyer", outil: "envoyer_mail", apercu: { ...MAIL, pieces }, cause: null, motif: "reglage", lot: false, cree: "c", expire: "e" } as Carte).apercu).toEqual({ ...MAIL, pieces });
  });
});

describe("une pièce supprimée depuis", () => {
  const DEVIS = { nom: "Devis.pdf", type: "application/pdf", taille: 2048 };
  const lue = (demandees: unknown, montrees?: (typeof DEVIS)[], apercu: Apercu = { ...MAIL, ...(montrees ? { pieces: montrees } : {}) }): CarteLue =>
    ({ id: 1, domaine: "mails", genre: "envoyer", outil: "envoyer_mail", apercu, cause: null, motif: "reglage", lot: false, cree: "c", expire: "e", entree: { a: "julie@exemple.fr", pieces: demandees } }) as CarteLue;
  const montrer = (c: Carte) => renderToStaticMarkup(createElement(ApercuFixe, { apercu: c.apercu, disparues: c.piecesDisparues })).replaceAll("&#x27;", "'");

  it("la carte dit combien de pièces demandées ne sont plus là, sans donner l'action brute au navigateur", () => {
    for (const [demandees, montrees, attendu] of [
      [[1, 2], [DEVIS], 1],
      [[1, 2, 3], undefined, 3],
      [[1], [DEVIS], undefined],
      [undefined, undefined, undefined],
      ["x", undefined, undefined],
      // Plus de pièces montrées que demandées : rien n'a disparu.
      [[1], [DEVIS, DEVIS], undefined],
    ] as const) {
      const c = carte(lue(demandees, montrees as (typeof DEVIS)[] | undefined));
      expect(c.piecesDisparues, JSON.stringify(demandees)).toBe(attendu);
      expect(c).not.toHaveProperty("entree");
    }
    // Une autre action que l'envoi d'un mail n'a pas de pièces.
    expect(carte(lue([1], undefined, { outil: "archiver_mail", mail: null } as unknown as Apercu)).piecesDisparues).toBeUndefined();
  });

  it("l'aperçu la compte et le dit, avec celles qui restent", () => {
    const h = montrer(carte(lue([1, 2], [DEVIS])));
    expect(h).toContain("Devis.pdf (PDF, 2 Ko)");
    expect(h).toContain("Une pièce jointe de ce mail n'existe plus. Écartez-le, puis redemandez-le.");
    expect(h).toContain(TC.pieces.duMail(2));
  });

  it("toutes disparues : la rangée reste, et le dit", () => {
    const h = montrer(carte(lue([1, 2, 3])));
    expect(h).toContain("3 pièces jointes de ce mail n'existent plus. Écartez-le, puis redemandez-le.");
    expect(h).not.toContain('data-testid="piece-du-mail"');
    expect(montrer(carte(lue([1], [DEVIS])))).not.toContain('data-testid="pieces-disparues"');
  });
});
