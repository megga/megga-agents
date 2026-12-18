// Le code ISO de chaque nom de langue de la liste (la toile, Outils) : l'attribut `lang` de son option, pour que le
// navigateur et les lecteurs d'écran lisent chaque nom dans sa propre langue.
export const CODES_LANGUES: Record<string, string> = {
  Deutsch: "de", English: "en", "العربية": "ar", "বাংলা": "bn", "Български": "bg", "Català": "ca", "简体中文": "zh-Hans",
  "繁體中文": "zh-Hant", "한국어": "ko", Hrvatski: "hr", Dansk: "da", "Español": "es", Eesti: "et", Suomi: "fi",
  "Français": "fr", "Ελληνικά": "el", "עברית": "he", "हिन्दी": "hi", Magyar: "hu", "Bahasa Indonesia": "id", Gaeilge: "ga",
  "Íslenska": "is", Italiano: "it", "日本語": "ja", "Latviešu": "lv", "Lietuvių": "lt", "Bahasa Melayu": "ms",
  Nederlands: "nl", Norsk: "no", "اردو": "ur", "فارسی": "fa", Polski: "pl", "Português (Brasil)": "pt-BR",
  "Português (Portugal)": "pt-PT", "Română": "ro", Rumantsch: "rm", "Русский": "ru", "Српски": "sr", "Slovenčina": "sk",
  "Slovenščina": "sl", Svenska: "sv", Kiswahili: "sw", Filipino: "fil", "தமிழ்": "ta", "Čeština": "cs", "ไทย": "th",
  "Türkçe": "tr", "Українська": "uk", "Tiếng Việt": "vi",
};

/** Le cookie qui retient la langue choisie (Julien, 17.12.2026) : lu par le script de démarrage du layout racine. */
export const COOKIE_LANGUE = "langue";
/** La langue quand le cookie manque ou ne vaut aucun code de la liste. */
export const LANGUE_PAR_DEFAUT = "fr";

const CODES = new Set(Object.values(CODES_LANGUES));

/** Un code de la liste, ou le repli `fr` : jamais une valeur venue du cookie sans passer par ici. */
export function codeLangue(v: string | null | undefined): string {
  return v && CODES.has(v) ? v : LANGUE_PAR_DEFAUT;
}

/** La ligne Set-Cookie du choix : un an, tout le site, Lax, Secure sur https. */
export function cookieLangue(code: string, https: boolean): string {
  return `${COOKIE_LANGUE}=${codeLangue(code)}; Path=/; Max-Age=31536000; SameSite=Lax${https ? "; Secure" : ""}`;
}

/**
 * Le morceau du script de démarrage (layout racine) qui pose `<html lang>` depuis le cookie avant le premier affichage, validé
 * contre la même liste. Le layout ne lit pas cookies() : avec cacheComponents, il rendrait dynamique tout le site.
 */
/** JSON sûr dans un <script> : les signes qui pourraient fermer la balise ou casser le code sont échappés. */
const SURS: Record<string, string> = { "<": "\\u003C", ">": "\\u003E", "/": "\\u002F", "\u2028": "\\u2028", "\u2029": "\\u2029" };
function jsonSur(v: unknown): string {
  return JSON.stringify(v).replace(/[<>/\u2028\u2029]/g, (c) => SURS[c]);
}

export const DEMARRAGE_LANGUE = `(function(){var L=${jsonSur([...CODES])},m=document.cookie.match(/(?:^|; )${COOKIE_LANGUE}=([^;]*)/),v=m&&decodeURIComponent(m[1]);document.documentElement.lang=L.indexOf(v)>=0?v:${jsonSur(LANGUE_PAR_DEFAUT)}})();`;

/** Dans le navigateur : retient la langue dans le cookie et la pose sur `<html lang>` ; rend le code gardé. */
export function retenirLangue(code: string): string {
  const c = codeLangue(code);
  document.cookie = cookieLangue(c, location.protocol === "https:");
  document.documentElement.lang = c;
  return c;
}
