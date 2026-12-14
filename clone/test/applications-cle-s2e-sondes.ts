// Les sondes de l'essai figé du lot S2e (test/applications-cle-s2e.test.ts), dans un module sans import : l'essai jumeau de
// la console (console/tests/clone-cle-s2e.test.ts) les lit aussi, pour juger champValide sur le même jeu. Toujours dans le
// même ordre : le rang d'une sonde est ce que les attendus retiennent.

/** Les longueurs de corps essayées, aux bornes des formes d'aujourd'hui. */
const plage = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
export const LONGUEURS = [...plage(0, 10), ...plage(23, 25), ...plage(39, 41), ...plage(62, 64), ...plage(255, 257), ...plage(491, 501), ...plage(1999, 2001)];

/** Les alphabets des corps : lettres, chiffres, hexadécimal des deux casses, « g » hors de l'hexadécimal, signes de SURE, et hors de SURE. */
export const ALPHABETS = ["a", "A", "0", "aZ9", "0123456789abcdef", "0123456789ABCDEF", "g", "G", "_", "-", ".", ":", " ", "é"];

/** Les débuts devant un corps : les préfixes des formes d'aujourd'hui, leurs voisins, et rien. */
export const PREFIXES = [
  "", "rk_test_", "rk_live_", "rk_", "rk_test", "rk_Test_", "rk_prod_", "rk_test_live_", "sk_test_", "sk_live_", "pk_", "pk", "PK_", "pk-",
  "api_", "API_", "api", "ck_", "CK_", "ck", "cs_", "CS_", "cs", "cx_", "k_", "_", "-", ".",
];

const UUID = "123e4567-e89b-12d3-a456-426614174000";
const HEX40 = "0123456789abcdef0123456789abcdef01234567";

/** Des valeurs de chaque forme, bonnes et voisines, que les sondes reprennent aussi abîmées. */
export const VALEURS = [
  // Les UUID de DeepL, avec et sans tirets, et leurs suffixes.
  UUID, UUID.toUpperCase(), UUID.replaceAll("-", ""), `${UUID}:fx`, `${UUID}:FX`, `${UUID}:fy`, `${UUID}:fx:fx`, `${UUID}:`, `${UUID}fx`, `{${UUID}}`,
  UUID.replace("e", "g"), UUID.slice(0, -1), `${UUID}0`, "00000000-0000-0000-0000-000000000000:fx", "ffffffff-ffff-ffff-ffff-ffffffffffff",
  `${UUID.replaceAll("-", "")}:fx`, UUID.replaceAll("-", "_"),
  // Des morceaux séparés par des points, de 0 à 4 points.
  "", "a", "a.b", "a.b.c", "a.b.c.d", "a.b.c.d.e", "aaaaaaaa", "aaaaaaaa.bbbbbbbb", "aaaaaaaa.bbbbbbbb.cccccccc", "aaaaaaaa.bbbbbbbb.cccccccc.dddddddd",
  "aaaaaaaa.bbbbbbbb.cccccccc.dddddddd.eeeeeeee", "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl", "a..b", ".a", "a.", "..", ".", "_-_-_-_-.a-_",
  // Close, Stripe, Klaviyo, WooCommerce.
  "api_abc123.def456", "api_abc.def", "api_.def", "api_abc.", "api_abc.def.ghi", "api_abc_def.ghi", "api_ABC123.DEF456", "api_abc-1.def",
  "rk_test_51HxAbCdEf", "rk_live_51HxAbCdEf", "rk_test_a-b", "rk_test_a_b", "rk_test_", "rk_test_a", "sk_test_51HxAbCdEf", "rk_test_" + "a".repeat(492),
  "rk_test_" + "a".repeat(493), "pk_abcde", "pk_abcd", "pk_" + "a".repeat(497), "pk_" + "a".repeat(498), "pk_ab-cd", "pk_ab_cd",
  `ck_${HEX40}`, `cs_${HEX40}`, `ck_${HEX40.toUpperCase()}`, `cs_${HEX40.toUpperCase()}`, `ck_${HEX40.slice(1)}`, `ck_${HEX40}0`, `ck_${"g".repeat(40)}`,
  `cs_${HEX40.slice(0, -1)}g`, `cs_${HEX40}`.replace("cs_", "ck_"),
  // WordPress : le mot de passe d'application, en un bloc et en six groupes.
  "abcd1234efgh5678ijkl9012", "abcd 1234 efgh 5678 ijkl 9012", "abcd  1234 efgh 5678 ijkl 9012", "abcd\t1234 efgh 5678 ijkl 9012", "abcd-1234-efgh-5678-ijkl-9012",
  "abcd1234efgh5678ijkl901", "abcd1234efgh5678ijkl90123", "abcd 1234 efgh 5678 ijkl 901", "abcd\u00a01234\u00a0efgh\u00a05678\u00a0ijkl\u00a09012",
  // Les noms de base Odoo.
  "db", "ma_base", "ma.base", "ma-base", "MaBase1", ".db", "-db", "_db", "1db", "a/b", "a b", "a:b", "é", "A", "a".repeat(63), "a".repeat(64), "0".repeat(63),
  // Les identifiants de connexion.
  "admin", "jean@exemple.ch", "jean.dupont+x@mail.exemple.ch", "Jean Dupont", "Jean  Dupont", "Jean Dupont@exemple.ch", "a@b", "a@b.c", "a@@b.ch", "a@b..ch",
  "@b.ch", "a@-b.ch", "a@b-.ch", "a@b.ch.", "a'b", 'a"b', "a\\b", "é@b.ch", "a@b_c.ch", "a".repeat(254), "a".repeat(255), `${"a".repeat(243)}@exemple.ch`,
  `${"a".repeat(244)}@exemple.ch`, "Jean Dupont Martin", "a b c", "a\tb", "a\u00a0b", "a\u3000b",
  // Les adresses d'un service.
  "https://boutique.ch", "https://boutique.ch/", "https://www.boutique.ch", "https://www.boutique.ch/", "https://Boutique.CH", "https://boutique.ch/wp",
  "https://boutique.ch/wp/", "https://boutique.ch/a/b", "https://boutique.ch//a", "https://boutique.ch/a/./b", "https://boutique.ch/a/../b", "https://boutique.ch/.",
  "https://boutique.ch/..", "https://boutique.ch/~a_b.c-d", "https://boutique.ch/a%20b", "https://boutique.ch?x=1", "https://boutique.ch/#x",
  "https://boutique.ch:443", "https://boutique.ch:8443", "https://u:p@boutique.ch", "https://u@boutique.ch", "http://boutique.ch", "HTTPS://boutique.ch",
  "ftp://boutique.ch", "//boutique.ch", "boutique.ch", "www.boutique.ch", "boutique.ch/wp", "https://boutique", "https://localhost", "https://a.localhost",
  "https://a.local", "https://a.internal", "https://a.test", "https://a.example", "https://example.com", "https://a.megga.ai", "https://megga.ai",
  "https://megga.dev", "https://megga.sh", "https://x.workers.dev", "https://amegga.ai", "https://a.onion", "https://a.arpa", "https://a.home", "https://a.lan",
  "https://xn--bcher-kva.ch", "https://a.xn--p1ai", "https://bücher.ch", "https://127.0.0.1", "https://[::1]", "https://0x7f.0.0.1", "https://2130706433",
  "https://1.2.3.4.nip.io", "https://-a.ch", "https://a-.ch", "https://a..ch", "https://.a.ch", "https://a.ch.", "https://a.c", "https://a.c1",
  `https://${"a".repeat(63)}.ch`, `https://${"a".repeat(64)}.ch`, "https://invoicing.co", "https://invoicing.co/", "https://www.www.boutique.ch",
  "https://bou tique.ch", `https://boutique.ch/${"a".repeat(280)}`, `https://boutique.ch/${"a".repeat(281)}`, "https://boutique.ch/wp-json", "https://a.b.c.boutique.ch",
  // Des valeurs de choix, et du reste.
  "free", "paid", "Free", "PAID", "gratuit", " ", ":", "/", "\u200b", "\ufeff", "\u2028", "😀", "ｍａｂａｓｅ", "null", "undefined", "__proto__", "constructor",
  "abcdefgh", "abcdefg", "abcdefgh12345678", "ABCDEFGH12345678", "xkeysib-abcdef0123456789", "ntn_abcdefgh12345678",
];

/** Les abîmes de chaque valeur : blancs autour, fins de ligne, casse, un signe de moins, un invisible, sans tirets, « :fx ». */
const abimes = (v: string) => [
  v, ` ${v}`, `${v} `, `\n${v}`, `${v}\n`, `\t${v}`, `${v}\r\n`, `  ${v}  `, v.toUpperCase(), v.toLowerCase(), v.slice(1), v.slice(0, -1), `${v}\u200b`,
  `\u00a0${v}`, v.replaceAll("-", ""), `${v}:fx`, v.replaceAll(" ", ""),
];

/** Les sondes, toujours dans le même ordre : chaque début devant chaque corps, puis chaque valeur et ses abîmes. */
export function sondesS2e(): string[] {
  const s: string[] = [];
  for (const p of PREFIXES) for (const a of ALPHABETS) for (const n of LONGUEURS) s.push(p + Array.from({ length: n }, (_, i) => [...a][i % [...a].length]).join(""));
  for (const v of VALEURS) s.push(...abimes(v));
  return s;
}

/** Des rangs croissants écrits en plages : [début, fin] pour une suite, le rang seul sinon. */
export function plages(r: number[]): (number | [number, number])[] {
  const p: (number | [number, number])[] = [];
  for (let i = 0; i < r.length; ) {
    let j = i;
    while (j + 1 < r.length && r[j + 1] === r[j] + 1) j++;
    p.push(j > i ? [r[i], r[j]] : r[i]);
    i = j + 1;
  }
  return p;
}
