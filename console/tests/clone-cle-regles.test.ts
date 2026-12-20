import { describe, expect, it } from "vitest";
import { adresseSure, type ChampCle, champValide, valeurEnvoyee } from "@/lib/clone-cle";
import {
  adresseSure as adresseDuMoteur,
  type ApplicationCle,
  APPLICATIONS_CLE,
  type ChampCle as ChampDuMoteur,
  cleNormalisee,
  cleValide,
} from "../../clone/commun/applications";

// Les règles des applications à clé (sous-lot 26.8) copiées dans la console (lib/clone-cle.ts) pour refuser une faute de
// frappe avant l'aller-retour : comparées ici à celles du moteur (clone/commun/applications.ts : adresseSure, les formes des
// éditeurs, l'identifiant, par cleValide après cleNormalisee), sur un même jeu d'exemples. Une règle changée d'un côté
// seulement fait échouer l'essai.

const HEX = "0123456789abcdef0123456789abcdef01234567";

/** Des adresses, bonnes et mauvaises. */
const ADRESSES = [
  "https://monsite.ch",
  "https://Monsite.CH/",
  "https://monsite.ch/blog/",
  "https://monsite.ch/blog/fr",
  "https://www.boutique.co.uk",
  "https://invoicing.co",
  "monsite.ch",
  " monsite.ch ",
  "monsite.ch/blog/",
  "http://monsite.ch",
  "ftp://monsite.ch",
  "https://localhost",
  "https://site.local",
  "https://intranet.corp",
  "https://192.168.1.10",
  "https://10.0.0.1/wp",
  "https://site.megga.ai",
  "https://x.workers.dev",
  "https://xn--bcher-kva.ch",
  "https://monsite.ch:8443",
  "https://u:p@monsite.ch",
  "https://monsite.ch/?q=1",
  "https://monsite.ch/#x",
  "https://monsite.ch/../admin",
  "https://monsite.ch/./x",
  "https://monsite",
  "https://-monsite.ch",
  "https://monsite.c",
  `https://${"a".repeat(64)}.ch`,
  `https://monsite.ch/${"a".repeat(290)}`,
  "",
];

/** Des valeurs de clés et d'identifiants, bonnes et mauvaises, pour toutes les formes connues. */
const VALEURS = [
  "",
  " ",
  "court",
  "abcdefgh",
  " abcdefgh ",
  "abcd efgh",
  "abcdefgh\n",
  "abc\"defgh",
  "abc\\defgh",
  "abcdefgh:ijkl",
  "abcd.efgh.ijkl",
  "abcd.efgh.ijkl.mnop",
  `rk_test_${"a1".repeat(10)}`,
  `rk_live_${"B2".repeat(10)}`,
  "rk_test_",
  `sk_test_${"a1".repeat(10)}`,
  `pk_${"A1".repeat(5)}`,
  "pk_abc",
  "api_abc.def",
  "api_abcdef",
  "0123abcd-0123-abcd-0123-0123456789ab",
  "0123abcd-0123-abcd-0123-0123456789ab:fx",
  "0123abcd-0123-abcd-0123-0123456789ab:FX",
  "0123abcd-0123-abcd-0123-0123456789a",
  `ck_${HEX}`,
  `cs_${HEX}`,
  ` ck_${HEX} `,
  `ck_${HEX}0`,
  `ck_${HEX.toUpperCase()}`,
  // A7 : l'identifiant de la clé d'administration de Ghost, 24 hexadécimaux en minuscules.
  HEX.slice(0, 24),
  "abcd EFGH 1234 ijkl MNOP 5678",
  " abcd EFGH 1234 ijkl MNOP 5678 ",
  "abcdEFGH1234ijklMNOP5678",
  "abcd-EFGH-1234-ijkl-MNOP-5678",
  "abcd EFGH 1234 ijkl MNOP 567",
  "camille@exemple.ch",
  "camille",
  "admin",
  "camille dupont",
  "Jean Dupont",
  " Jean Dupont ",
  "Jean  Dupont",
  "Jean:Dupont",
  "Jean\tDupont",
  "Jean\u0085Dupont",
  "Jean-Paul Dupont",
  "x+y@sous.domaine.ch",
  "camille@exemple",
  "a@b.c",
  "é@exemple.ch",
  "camille@@exemple.ch",
  // 254 caractères, puis 255 : la borne de l'identifiant.
  `${"a".repeat(249)}@b.ch`,
  `${"a".repeat(250)}@b.ch`,
  "ma_base",
  "base.prod",
  "-base",
  "a".repeat(63),
  "a".repeat(64),
  "a".repeat(500),
  "a".repeat(501),
  "a".repeat(2001),
  "free",
  "paid",
];

/** Le champ tel que le clone le montre à la console (GET /outils) : la déclaration de sa forme (lot S2e), jamais un champ déduit. */
function vu(x: ChampDuMoteur): ChampCle {
  return {
    nom: x.nom,
    secret: x.sorte ? false : x.secret,
    ...(x.sorte ? { sorte: x.sorte } : {}),
    ...(x.sansEspaces ? { sansEspaces: true as const } : {}),
    // L'identifiant à espaces (celui de WordPress), lu tel que le moteur le pose.
    ...((x as { espaces?: unknown }).espaces === true ? { espaces: true as const } : {}),
    ...(x.defaut ? { defaut: x.defaut } : {}),
    ...(x.declaration ? { forme: x.declaration } : {}),
  };
}

/** La règle du moteur pour ce champ seul : cleValide sur l'application réduite à lui, après cleNormalisee. */
function moteurAccepte(a: ApplicationCle, x: ChampDuMoteur, v: string): boolean {
  const seul: ApplicationCle = { ...a, champs: [x] };
  return cleValide(seul, cleNormalisee(seul, { [x.nom]: v }));
}

describe("les règles copiées du moteur", () => {
  it("adresseSure : la même réponse, au caractère près", () => {
    for (const v of ADRESSES) expect([v, adresseSure(v)]).toEqual([v, adresseDuMoteur(v)]);
  });

  it("chaque champ de chaque application à clé : la console accepte ce que le moteur accepte, rien de plus, rien de moins", () => {
    let compares = 0;
    for (const a of APPLICATIONS_CLE)
      for (const x of a.champs) {
        // Un champ déduit n'est jamais demandé (le plan DeepL) ; la fenêtre ne le connaît pas.
        if (x.deduit) continue;
        const c = vu(x);
        const exemples = x.sorte === "adresse" ? [...ADRESSES, ...(x.defaut ? [x.defaut] : [])] : VALEURS;
        for (const v of exemples) {
          // La console envoie la valeur telle qu'elle l'écrit (valeurEnvoyee) : le moteur en juge.
          expect([a.id, x.nom, v, champValide(a.id, c, v)]).toEqual([a.id, x.nom, v, moteurAccepte(a, x, valeurEnvoyee(a.id, c, v))]);
          compares += 1;
        }
      }
    expect(compares).toBeGreaterThan(500);
  });

  it("chaque forme d'éditeur accepte au moins un exemple : le jeu les met vraiment à l'épreuve", () => {
    const champs = APPLICATIONS_CLE.flatMap((a) => a.champs.filter((x) => !x.deduit && !x.sorte).map((x) => ({ a, x })));
    // Chaque forme d'éditeur trouve au moins un exemple qu'elle accepte.
    for (const { a, x } of champs) expect([a.id, x.nom, VALEURS.some((v) => moteurAccepte(a, x, v))]).toEqual([a.id, x.nom, true]);
  });
});
