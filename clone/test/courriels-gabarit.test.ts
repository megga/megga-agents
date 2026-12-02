// Le gabarit des e-mails (commun/courriels.ts) contre la maquette validée (version 55) : chaque e-mail rendu avec les
// données de la maquette doit montrer ses textes au mot près, dans les deux thèmes, sans position absolue, avec la
// mascotte là où la maquette la met et nulle part ailleurs ; le titre du téléphone tient dans sa largeur.
import { describe, expect, it } from "vitest";
import {
  ADRESSE_IMAGES,
  CARTE_TELEPHONE,
  type DonneesCourriel,
  couperTitre,
  dateFr,
  echapper,
  francais,
  heureFr,
  largeurTitre,
  largeurTitreTelephone,
  rendreCourriel,
  titreTelephone,
} from "../commun/courriels";
import { EXEMPLES } from "./courriels-exemples";
import MAQUETTE from "./courriels-maquette-v55.json";

interface Entree {
  id: string;
  sujet: string;
  apercu: string;
  titre: string;
  intro?: string;
  corps?: string[];
  details?: [string, string][];
  jauge?: [number, string];
  code?: string;
  note?: string;
  parrain_code?: [string, string];
  lien?: string;
  bouton?: string;
  agent?: [string, string, string];
  bulle?: string;
  demande?: [string, [string, string][]];
  scene?: { largeur: number; gauche?: number; titre_min?: number; titre_max?: number };
  /** Les lignes du titre dans mails.html, colonne d'iPhone de 390 px (carte de 350 px), relevées dans Chromium. */
  titre_telephone?: string[];
}
const maquette = MAQUETTE as Entree[];
const T = (s: string) => echapper(francais(s));
const THEMES = ["clair", "sombre"] as const;

describe("gabarit des e-mails, maquette v55", () => {
  it("couvre les 37 e-mails de la maquette, un exemple chacun", () => {
    expect(maquette).toHaveLength(37);
    expect(EXEMPLES.map((e) => e.id).sort()).toEqual(maquette.map((m) => m.id).sort());
  });

  for (const m of maquette) {
    const d = EXEMPLES.find((e) => e.id === m.id) as DonneesCourriel;
    for (const theme of THEMES) {
      it(`${m.id}, ${theme} : textes, structure, mascotte`, () => {
        const r = rendreCourriel(d, { theme, annee: 2026 });
        expect(r.sujet).toBe(francais(m.sujet));
        expect(r.apercu).toBe(francais(m.apercu));
        const h = r.html;
        // Le texte caché ouvre le corps.
        expect(h).toMatch(new RegExp(`<body[^>]*>\\s*<div style="display:none;[^"]*">${T(m.apercu).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
        // Le titre (ordinateur) en entier, sans coupure forcée.
        expect(h).toContain(`>${T(m.titre)}</h1>`);
        const textes = [m.intro, ...(m.corps ?? []), m.note, m.bouton, m.lien, m.bulle, ...(m.details ?? []).flat(), m.jauge?.[1], ...(m.parrain_code ?? [])];
        if (m.demande) textes.push(m.demande[0], ...m.demande[1].flat());
        for (const t of textes) if (t) expect(h, t).toContain(`>${T(t)}<`);
        if (m.code) expect(h).toContain(`>${echapper(m.code)}</td>`);
        // L'accroche n'est là que si la maquette en a une ; la ligne d'aide, sauf alertes internes et bouton du support.
        expect(h.includes("max-width:56%")).toBe(!!m.intro);
        expect(h.includes(T("Besoin d'aide ?"))).toBe(!m.id.startsWith("i-") && m.bouton !== "Contacter le support");
        // HTML d'e-mail : tableaux et styles en ligne.
        expect(h).not.toMatch(/position\s*:/);
        expect(h).not.toMatch(/display\s*:\s*(flex|grid)/);
        expect(h).toContain('<html lang="fr"');
        expect(h).toContain(`<meta name="color-scheme" content="${theme === "clair" ? "light" : "dark"} only">`);
        // Toute image a sa taille et un texte de remplacement ; elles viennent toutes de megga.ai/courriels.
        for (const img of h.match(/<img [^>]*>/g) ?? []) {
          expect(img).toMatch(/ width="\d+" height="\d+"/);
          expect(img).toMatch(/ alt="[^"]*"/);
          expect(img).toContain(`src="${ADRESSE_IMAGES}/`);
        }
        // Mascotte en coin : là où la maquette la met, à sa largeur, au thème de l'e-mail ; jamais ailleurs.
        const coin = h.match(/class="m-coin-img" src="([^"]+)" width="(\d+)"/);
        if (m.scene) {
          expect(coin).not.toBeNull();
          expect(coin![1]).toMatch(new RegExp(`-${theme}\\.png$`));
          expect(Number(coin![2])).toBe(m.scene.largeur);
          expect(h).toContain(`padding:10px 0 0 ${m.scene.gauche ?? 6}px`);
        } else {
          expect(coin).toBeNull();
          expect(h).not.toContain("m-t-tel");
        }
        // Le visage rond de l'agent, à côté du titre, pour « Un agent a répondu » et « À valider ».
        expect(h.includes(`${ADRESSE_IMAGES}/visage-`)).toBe(!!m.agent);
        if (m.bulle) expect(h).toContain(`background-color:${m.agent![2]}`);
        // Le récapitulatif : deux colonnes au plus, une information seule sur toute la largeur.
        const seules = (h.match(/colspan="2"/g) ?? []).length;
        expect(seules).toBe((m.details?.length ?? 0) % 2);
        // La version texte reprend le titre et le bouton.
        expect(r.texte).toContain(francais(m.titre));
        if (m.bouton) expect(r.texte).toContain(francais(m.bouton));
      });
    }
  }

  it("aucune mascotte sur les codes, la sécurité, les alertes internes ni la suppression du compte", () => {
    for (const d of EXEMPLES.filter((e) => /^(c-|s-|i-|n-suppression)/.test(e.id))) {
      for (const theme of THEMES) {
        const h = rendreCourriel(d, { theme }).html;
        const images = (h.match(/src="[^"]+"/g) ?? []).filter((s) => !s.includes("/logo-"));
        expect(images, d.id).toEqual([]);
      }
    }
  });

  it("titre du téléphone : coupé à la main comme la maquette à 390 px, chaque ligne dans sa largeur, repliable", () => {
    expect(CARTE_TELEPHONE).toBe(350);
    for (const m of maquette.filter((x) => x.scene)) {
      const d = EXEMPLES.find((e) => e.id === m.id)!;
      const lignes = titreTelephone(d)!;
      const largeur = largeurTitreTelephone(d.id)!;
      expect(lignes.join(" "), m.id).toBe(francais(m.titre));
      expect(lignes, m.id).toEqual(m.titre_telephone!.map(francais));
      for (const l of lignes) if (l.includes(" ")) expect(largeurTitre(l), `${m.id} : ${l}`).toBeLessThanOrEqual(largeur);
      const h = rendreCourriel(d).html;
      // Les retours à la ligne sont écrits ; sans nowrap, le titre se replie sur un écran plus étroit que 390 px.
      const tel = h.match(/class="m-t-lignes" style="([^"]*)">(.*?)<\/td>/)!;
      expect(tel[1]).not.toContain("nowrap");
      expect(tel[2].replace(/\u00a0/g, " ")).toBe(lignes.map(echapper).join("<br>").replace(/\u00a0/g, " "));
      // L'ordinateur n'a aucune coupure forcée.
      expect(h).toContain(`>${T(m.titre)}</h1>`);
    }
  });

  it("le lien discret ne se coupe jamais ; c'est le bouton qui se resserre", () => {
    for (const d of EXEMPLES) {
      const h = rendreCourriel(d).html;
      const lien = h.match(/<td align="left" valign="middle" style="([^"]*)">(<a [^>]*>)?/)!;
      if (!lien) continue;
      expect(lien[1], d.id).toContain("white-space:nowrap");
      if (lien[2]) expect(lien[2], d.id).toContain("white-space:nowrap");
      const bouton = h.match(/<a href="[^"]*" style="display:inline-block;[^"]*"/)!;
      expect(bouton[0], d.id).not.toContain("nowrap");
    }
  });

  it("couper un titre équilibre les lignes sans en ajouter", () => {
    expect(couperTitre("Votre essai se termine dans 3 jours", 150)).toEqual(["Votre essai", "se termine", "dans 3 jours"].map(francais));
    expect(couperTitre("Crédits épuisés", 1000)).toEqual(["Crédits épuisés"]);
    // Un mot trop long reste seul sur sa ligne.
    expect(couperTitre("Anticonstitutionnellement long", 100)).toEqual(["Anticonstitutionnellement", "long"]);
  });

  it("typographie de la maquette (_fr)", () => {
    expect(francais("Besoin d'aide ?")).toBe("Besoin d'aide\u00a0?");
    // Comme la maquette : « 12 min » compte comme une unité, même au début de « minutes ».
    expect(francais("12 minutes de retard, 21 h 40 UTC")).toBe("12\u00a0minutes de retard, 21\u00a0h\u00a040 UTC");
    expect(francais("Il reste 1 200 crédits jusqu'au 1 janv.")).toBe("Il reste 1\u00a0200\u00a0crédits jusqu'au 1\u00a0janv.");
    expect(francais("« Ce n'était pas moi »")).toBe("«\u00a0Ce n'était pas moi\u00a0»");
    expect(francais("9 900 CHF")).toBe("9\u00a0900\u00a0CHF");
  });

  it("dates et heures écrites comme la maquette, dans le fuseau du titulaire", () => {
    const d = new Date("2026-12-01T21:41:00Z");
    expect(dateFr(d, "Europe/Zurich")).toBe("1 déc. 2026");
    expect(dateFr(d, "Europe/Zurich", false)).toBe("1 déc.");
    expect(heureFr(d, "Europe/Zurich")).toBe("22:41");
    expect(dateFr(new Date("2027-01-01T08:00:00Z"), "UTC", false)).toBe("1 janv.");
  });

  it("l'agent du client : sa mascotte en scène, ou son image en rond à côté du titre", () => {
    const pause = EXEMPLES.find((e) => e.id === "a-pause") as Extract<DonneesCourriel, { id: "a-pause" }>;
    const brio = rendreCourriel({ ...pause, agent: { prenom: "Brio", mascotte: "brio" } }, { theme: "sombre" });
    expect(brio.sujet).toBe("Brio est en pause");
    expect(brio.html).toContain(`${ADRESSE_IMAGES}/a-pause-brio-sombre.png`);
    expect(brio.html).toContain(">Brio est en pause</h1>");
    const nilo = rendreCourriel(pause);
    expect(nilo.html).toContain(`${ADRESSE_IMAGES}/a-pause-clair.png`);
    const image = rendreCourriel({ ...pause, agent: { prenom: "Iris", image: "https://exemple.ch/iris.png" } });
    expect(image.html).not.toContain("m-coin-img");
    expect(image.html).toContain('src="https://exemple.ch/iris.png" width="44" height="44"');
    const bienvenue = EXEMPLES.find((e) => e.id === "n-bienvenue") as Extract<DonneesCourriel, { id: "n-bienvenue" }>;
    const tilo = rendreCourriel({ ...bienvenue, agent: { prenom: "Tilo", mascotte: "tilo" } });
    expect(tilo.html).toContain(`${ADRESSE_IMAGES}/n-bienvenue-tilo-clair.png`);
    expect(tilo.html).toContain(">Parler à Tilo</a>");
    expect(tilo.apercu).toBe(francais("Votre agent Tilo, essai jusqu'au 15 déc."));
  });

  it("« Compte modifié » prend le geste, les alertes de règle prennent l'état", () => {
    const modif = EXEMPLES.find((e) => e.id === "s-modif") as Extract<DonneesCourriel, { id: "s-modif" }>;
    const r = rendreCourriel({ ...modif, geste: "Clé d'accès ajoutée" });
    expect(r.sujet).toBe("Clé d'accès ajoutée sur votre compte MEGGA");
    expect(r.html).toContain(`>${T("Clé d'accès ajoutée")}</h1>`);
    const regle = EXEMPLES.find((e) => e.id === "i-regle") as Extract<DonneesCourriel, { id: "i-regle" }>;
    const retabli = rendreCourriel({ ...regle, etat: "Rétabli" });
    expect(retabli.sujet).toBe(francais("Rétabli : Coût du jour, Atelier Morel"));
    expect(retabli.html).toContain(`>${T("Rétabli : Coût du jour")}</h1>`);
  });

  it("échappe les valeurs, refuse les adresses et couleurs douteuses", () => {
    const r = rendreCourriel({ id: "s-connexion", appareil: '<script>"x"</script>', ville: "A & B", date: "1 déc. 2026", heure: "22:41", lien: "https://app.megga.ai/?a=1&b=2" });
    expect(r.html).not.toContain("<script>");
    expect(r.html).toContain("&lt;script&gt;&quot;x&quot;&lt;/script&gt;");
    expect(r.html).toContain("Près de A &amp; B");
    expect(r.html).toContain('href="https://app.megga.ai/?a=1&amp;b=2"');
    expect(() => rendreCourriel({ id: "s-nouvelle", date: "1 déc. 2026", heure: "22:41", lien: "javascript:alert(1)" })).toThrow();
    const reponse = EXEMPLES.find((e) => e.id === "reponse") as Extract<DonneesCourriel, { id: "reponse" }>;
    expect(() => rendreCourriel({ ...reponse, agent: { ...reponse.agent, couleur: "red;background:url(x)" } })).toThrow();
  });

  it("le bouton du support écrit à support@megga.ai ; les images peuvent venir d'ailleurs pour un aperçu", () => {
    const r = rendreCourriel({ id: "s-mdp", date: "1 déc. 2026", heure: "22:41" }, { images: "file:///tmp/courriels/" });
    expect(r.html).toContain('href="mailto:support@megga.ai"');
    expect(r.html).toContain('src="file:///tmp/courriels/logo-clair.png"');
    expect(r.texte).toContain("Contacter le support\u00a0: support@megga.ai");
  });
});

describe("le code, la police et le visage", () => {
  it("un code à six chiffres s'affiche en deux groupes dans la carte et l'aperçu ; le texte le garde d'un tenant", () => {
    const r = rendreCourriel({ id: "c-oubli", code: "731058" });
    expect(r.html).toContain("731 058");
    expect(r.apercu).toBe("731 058");
    expect(r.texte).toContain("731058");
    expect(r.texte).not.toContain("731 058");
  });

  it("Figtree vient de megga.ai/courriels/, à côté des images", () => {
    const r = rendreCourriel({ id: "c-oubli", code: "731058" });
    expect(r.html).toContain(`src:url(${ADRESSE_IMAGES}/figtree-latin.woff2)`);
  });

  it("le titre court à côté du visage ne se coupe pas ; un titre long garde sa coupure", () => {
    const court = rendreCourriel(EXEMPLES.find((d) => d.id === "reponse")!).html;
    expect(court).toMatch(/<h1 style="[^"]*white-space:nowrap;[^"]*">Nilo vous a répondu<\/h1>/);
    const long = rendreCourriel(EXEMPLES.find((d) => d.id === "valider")!).html;
    expect(long).not.toMatch(/<h1 style="[^"]*white-space:nowrap;[^"]*">Brio attend/);
  });
});
