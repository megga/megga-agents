// Les fonctions communes du gabarit des e-mails (commun/courriels.ts) : typographie, dates, état et geste, échappement,
// adresses et couleurs refusées, sujet sur une ligne, table des largeurs. La mise en page des 40 e-mails est essayée dans
// courriels-nouvelle-da.test.ts.
import { describe, expect, it } from "vitest";
import { type DonneesCourriel, SIGNES, dateFr, echapper, francais, heureFr, heureLiee, largeur, lier, rendreCourriel } from "../commun/courriels";
import { EXEMPLES } from "./courriels-exemples";
import LARGEURS_POPPINS from "./poppins-largeurs.json";

const TL = (s: string) => echapper(lier(francais(s)));
const TR = (s: string) => echapper(heureLiee(francais(s)));
/** Le HTML tel qu'on le lit : « e-mail » sans sa span insécable. */
const net = (h: string) => h.replace(/<span style="white-space:nowrap;">e-mail<\/span>/g, "e-mail");
/** Le texte visible, lu caractère par caractère (pas de retrait de balises par expression régulière). */
const visible = (h: string) => {
  let sortie = "";
  let i = 0;
  while (i < h.length) {
    if (h[i] === "<") {
      const fin = h.indexOf(">", i + 1);
      i = fin === -1 ? h.length : fin + 1;
    } else sortie += h[i++];
  }
  return sortie;
};
const exemple = <I extends DonneesCourriel["id"]>(id: I) => EXEMPLES.find((e) => e.id === id) as Extract<DonneesCourriel, { id: I }>;

describe("typographie, dates, valeurs", () => {
  it("typographie de la maquette (_fr), les mois en entier", () => {
    expect(francais("Besoin d'aide ?")).toBe("Besoin d'aide\u00a0?");
    expect(francais("12 minutes de retard, 21 h 40 UTC")).toBe("12\u00a0minutes de retard, 21\u00a0h\u00a040\u00a0UTC");
    expect(francais("Il reste 1 200 crédits jusqu'au 1er janvier")).toBe("Il reste 1\u00a0200\u00a0crédits jusqu'au\u00a01er\u00a0janvier");
    expect(francais("le 16 septembre 2027")).toBe("le\u00a016\u00a0septembre\u00a02027");
    expect(francais("« Ce n'était pas moi »")).toBe("«\u00a0Ce n'était pas moi\u00a0»");
    expect(francais("9 900 CHF")).toBe("9\u00a0900\u00a0CHF");
    expect(francais("dans 3 jours")).toBe("dans 3\u00a0jours");
    expect(francais("dans 1 mois")).toBe("dans 1\u00a0mois");
    expect(francais("depuis 11 mois.")).toBe("depuis 11\u00a0mois.");
    expect(francais("Il vous reste 20 % de vos crédits")).toBe("Il vous reste 20\u00a0% de vos crédits");
    expect(francais("Le plafond revient le 1er janvier.")).toBe("Le plafond revient le\u00a01er\u00a0janvier.");
    expect(francais("se met en pause le 15 décembre.")).toBe("se met en pause le\u00a015\u00a0décembre.");
    expect(francais("depuis « Mot de passe oublié »")).toBe("depuis «\u00a0Mot\u00a0de\u00a0passe oublié\u00a0»");
    expect(francais("Visa •••• 4242")).toBe("Visa\u00a0••••\u00a04242");
  });

  it("dates et heures écrites comme la toile, dans le fuseau du titulaire", () => {
    const d = new Date("2026-12-01T21:41:00Z");
    expect(dateFr(d, "Europe/Zurich")).toBe("1er décembre 2026");
    expect(dateFr(d, "Europe/Zurich", false)).toBe("1er décembre");
    expect(heureFr(d, "Europe/Zurich")).toBe("22:41");
    expect(dateFr(new Date("2027-01-01T08:00:00Z"), "UTC", false)).toBe("1er janvier");
    expect(dateFr(new Date("2027-08-16T08:00:00Z"), "UTC", false)).toBe("16 août");
  });

  it("« Compte modifié » prend le geste ; une alerte de règle met son état dans la pastille et la règle en titre", () => {
    const r = rendreCourriel({ ...exemple("s-modif"), geste: "Clé d'accès ajoutée" });
    expect(r.sujet).toBe("Clé d'accès ajoutée sur votre compte MEGGA");
    expect(r.html).toContain(`>${TL("Clé d'accès ajoutée")}</span></h1>`);
    const retabli = rendreCourriel({ ...exemple("i-regle"), etat: "Rétabli" });
    expect(retabli.sujet).toBe(francais("Rétabli : Coût du jour, Atelier Morel"));
    expect(retabli.html).toMatch(/class="c-etat" bgcolor="#0F7A63"[^>]*>Rétabli<\/td>/);
    expect(retabli.html).toContain(`>${TL("Coût du jour")}</span></h1>`);
    expect(retabli.texte.split("\n")[0]).toBe(francais("Rétabli : Coût du jour"));
  });

  it("un code s'affiche d'un seul tenant, lu chiffre par chiffre ; l'aperçu et le texte le gardent tel quel", () => {
    const r = rendreCourriel({ id: "c-oubli", code: "731058" });
    expect(r.html).toContain('<span role="text" aria-label="7 3 1 0 5 8">731058</span>');
    expect(r.html).not.toContain("731\u00a0058");
    expect(r.apercu).toBe("731058");
    expect(r.texte).toContain("731058");
  });

  it("une adresse longue se coupe plutôt que de déborder", () => {
    const h = rendreCourriel({ id: "s-adresse", adresse: "julie.marchand-dupont@exemple.ch", date: "1er décembre 2026", heure: "22:41" }).html;
    expect(h).toMatch(/overflow-wrap:anywhere;word-break:break-word;">julie\.marchand-dupont@exemple\.ch<\/span><\/div>/);
  });

  it("le rendu reste linéaire : 160 000 signes dans une adresse en moins de 200 ms", () => {
    for (const a of ["a.".repeat(80_000) + "@x.ch", "@" + "a.".repeat(80_000), "a@".repeat(80_000)]) {
      const d: DonneesCourriel = { id: "s-adresse", adresse: a, date: "1er décembre 2026", heure: "22:41" };
      rendreCourriel(d);
      let meilleur = Infinity;
      for (let k = 0; k < 5; k++) {
        const debut = performance.now();
        rendreCourriel(d);
        meilleur = Math.min(meilleur, performance.now() - debut);
      }
      expect(meilleur, a.slice(0, 6)).toBeLessThan(200);
    }
  });

  it("la largeur approchée n'est jamais sous la vraie, sur tout Latin-1, et chaque signe n'a qu'une largeur", () => {
    const signes = SIGNES.flatMap(([g]) => [...g]);
    expect(new Set(signes).size).toBe(signes.length);
    const vraies = LARGEURS_POPPINS as Record<string, number>;
    for (let k = 0x20; k <= 0xff; k++) {
      if (k >= 0x7f && k <= 0x9f) continue;
      const cle = `U+${k.toString(16).toUpperCase().padStart(4, "0")}`;
      expect(vraies[cle], cle).toBeTypeOf("number");
    }
    for (const [cle, l] of Object.entries(vraies)) {
      const c = String.fromCodePoint(parseInt(cle.slice(2), 16));
      expect(largeur(c), `${cle} ${c}`).toBeGreaterThanOrEqual(l);
    }
    const plusLarge = Math.max(...Object.values(vraies));
    expect(largeur("ł")).toBe(largeur("æ"));
    expect(largeur("ł")).toBeGreaterThanOrEqual(plusLarge);
    expect(largeur("漢")).toBeGreaterThanOrEqual(14.79);
    expect(largeur("😀")).toBeGreaterThanOrEqual(18);
  });

  it("« compte MEGGA » reste d'un tenant : « MEGGA. » ne finit jamais seul une phrase", () => {
    for (const id of ["s-adresse", "s-nouvelle", "c-nouvelle", "c-oubli"] as const) {
      const h = rendreCourriel(EXEMPLES.find((e) => e.id === id)!).html;
      expect(h, id).toContain("compte\u00a0MEGGA");
      expect(visible(h.slice(h.indexOf("<body"))), id).not.toMatch(/compte MEGGA/);
    }
    expect(lier("votre compte MEGGA.")).toBe("votre\u00a0compte\u00a0MEGGA.");
    expect(lier("Compte MEGGA supprimé")).toBe("Compte\u00a0MEGGA supprimé");
  });

  it("« moyen de paiement » et « Visa •••• 4242 » ne se coupent pas", () => {
    for (const id of ["n-achat", "n-remboursement"] as const) {
      const h = net(rendreCourriel(exemple(id)).html);
      expect(h, id).toContain(">Moyen\u00a0de\u00a0paiement<");
      expect(h, id).toContain(">Visa\u00a0••••\u00a04242<");
    }
    expect(lier("Moyen de paiement")).toBe("Moyen\u00a0de\u00a0paiement");
    expect(francais("moyen de paiement")).toBe("moyen de paiement");
  });

  it("la bulle garde le texte de l'agent : seul le petit mot devant une heure se lie", () => {
    const reponse = exemple("reponse");
    const bulle = (message: string) => rendreCourriel({ ...reponse, message }).html.match(/border-radius:18px 18px 18px 6px;[^>]*>(.*?)<\/td>/)![1];
    const b = bulle(reponse.message);
    expect(b).toBe(TR(reponse.message));
    expect(b).toContain("mardi à\u00a010\u00a0h");
    expect(b).toContain("jeudi à\u00a09\u00a0h");
    expect(b).not.toContain("<");
    expect(b).toContain("pour le rendez-vous avec");
    expect(visible(b).replace(/&#39;/g, "'").replace(/\u00a0/g, " ")).toBe(francais(reponse.message).replace(/\u00a0/g, " "));
    const piege = bulle('Voir <b>ceci</b> & "cela" à 10 h');
    expect(piege).not.toContain("<b>");
    expect(piege).toContain("&lt;b&gt;ceci&lt;/b&gt; &amp; &quot;cela&quot; à\u00a010\u00a0h");
    expect(heureLiee(francais("de à de à vers 9 h"))).toBe("de à de à vers\u00a09\u00a0h");
    expect(heureLiee(francais("Si vous ne les avez pas encore reçus, je peux vous les renvoyer."))).toBe(
      francais("Si vous ne les avez pas encore reçus, je peux vous les renvoyer."),
    );
    expect(heureLiee("à 10\u00a0heures")).toBe("à 10\u00a0heures");
  });

  it("la bulle se traite en temps borné, même sur un long texte sans espace", () => {
    for (const t of ["x".repeat(50_000), "à ".repeat(25_000), "de ".repeat(16_000) + "9 h", "a-".repeat(25_000)]) {
      echapper(heureLiee(francais(t)));
      let meilleur = Infinity;
      for (let k = 0; k < 5; k++) {
        const debut = performance.now();
        echapper(heureLiee(francais(t)));
        meilleur = Math.min(meilleur, performance.now() - debut);
      }
      expect(meilleur, t.slice(0, 6)).toBeLessThan(5);
    }
  });

  it("échappe les valeurs, refuse les adresses et couleurs douteuses", () => {
    const r = rendreCourriel({ id: "s-connexion", appareil: '<script>"x"</script>', ville: "A & B", date: "1er décembre 2026", heure: "22:41", lien: "https://app.megga.ai/?a=1&b=2" });
    expect(r.html).not.toContain("<script>");
    expect(r.html).toContain("&lt;script&gt;&quot;x&quot;&lt;/script&gt;");
    expect(r.html).toMatch(/A[ \u00a0]&amp;[ \u00a0]B/);
    expect(r.html).toContain('href="https://app.megga.ai/?a=1&amp;b=2"');
    expect(() => rendreCourriel({ id: "s-nouvelle", date: "1er décembre 2026", heure: "22:41", lien: "javascript:alert(1)" })).toThrow();
    const reponse = exemple("reponse");
    expect(() => rendreCourriel({ ...reponse, agent: { ...reponse.agent, couleur: "red;background:url(x)" } })).toThrow();
  });

  it("le bouton du support écrit à support@megga.ai ; les images peuvent venir d'ailleurs pour un aperçu", () => {
    const r = rendreCourriel({ id: "s-mdp", date: "1er décembre 2026", heure: "22:41" }, { images: "file:///tmp/courriels/" });
    expect(r.html).toContain('href="mailto:support@megga.ai"');
    expect(r.html).toContain('src="file:///tmp/courriels/logo-bandeau.png"');
    expect(r.html).toContain('src="file:///tmp/courriels/bandeau-cadenas.png"');
    expect(r.texte).toContain("Contacter le support\u00a0: support@megga.ai");
  });

  it("adresses : https et mailto ; http seulement vers la machine locale", () => {
    const essai = (lien: string) => () => rendreCourriel({ id: "s-nouvelle", date: "1er décembre 2026", heure: "22:41", lien });
    for (const ok of ["https://app.megga.ai/clone", "mailto:support@megga.ai", "http://localhost:3311/clone", "http://app.localhost:3311/clone", "http://127.0.0.1:8788/x", "http://localhost", "http://localhost:80/x", "http://127.0.0.1:8788?a=1"]) expect(essai(ok), ok).not.toThrow();
    for (const ko of ["http://app.megga.ai", "http://localhost.exemple.ch/", "http://127.0.0.1.exemple.ch", "javascript:alert(1)", "data:text/html,x", "//exemple.ch", "https:///exemple.ch", " https://app.megga.ai", "http://localhost:80@evil.example/x", "http://127.0.0.1:@evil.example", "http://localhost:@evil.example", "http://127.0.0.1:123456/x", "http://localhost@evil.example"])
      expect(essai(ko), ko).toThrow();
  });

  it("le sujet et l'aperçu tiennent sur une ligne : aucun caractère de contrôle ni séparateur de ligne", () => {
    const r = rendreCourriel({ id: "c-oubli", code: "73\r\n1\u2028058\u0000" });
    expect(r.apercu).not.toMatch(/[\x00-\x1f\x7f\u2028\u2029]/);
    const a = rendreCourriel({ id: "a-pause", agent: { prenom: "Ni\nlo" }, montant: "199 CHF", date: "1er décembre", lien: "https://app.megga.ai" });
    expect(a.sujet).toBe("Ni lo est en pause");
    expect(a.html).toContain("<title>Ni lo est en pause</title>");
    const piege = "A\u0085B\u009fC\u202aD\u202eE\u2066F\u2069G\u200bH\u200fI\ufeffJ";
    const c = rendreCourriel({ id: "a-pause", agent: { prenom: piege }, montant: "199 CHF", date: "1er décembre", lien: "https://app.megga.ai" });
    expect(c.sujet).toBe("A B C D E F G H I J est en pause");
    expect(c.html).toContain("<title>A B C D E F G H I J est en pause</title>");
  });
});
