/**
 * Les localités suisses dont le code postal a la forme d'une année (« 2000 Neuchâtel », « 1950 Sion »). Seul, un tel code peut être une
 * année : le sas ne le lit que derrière une rue. Une liste fermée dit sans contexte que c'est bien une ville. Relevée le 28 décembre 2026
 * dans le répertoire officiel des localités (openplzapi.org), sans les suffixes officiels (« NE », « VS »), et sans les noms qui se
 * lisent aussi comme des mots ou des noms de famille courants en français, en allemand, en italien ou en anglais (relus un à un) :
 * ces tâches restent sur les modèles maison.
 */
const LOCALITES: Record<number, string[]> = {
  1902: ["Evionnaz"],
  1903: ["Collonges"],
  1904: ["Vernayaz"],
  1905: ["Dorénaz"],
  1906: ["Charrat"],
  1908: ["Riddes"],
  1911: ["Ovronnaz"],
  1912: ["Dugny", "Leytron"],
  1913: ["Saillon"],
  1914: ["Auddes-sur-Riddes", "Isérables"],
  1918: ["La Tzoumaz"],
  1920: ["Martigny"],
  1921: ["Martigny-Croix"],
  1922: ["Salvan"],
  1923: ["Le Trétien", "Les Marécottes"],
  1925: ["Finhaut", "Le Châtelard"],
  1928: ["Ravoire"],
  1929: ["Trient"],
  1932: ["Bovernier", "Les Valettes"],
  1933: ["Chamoille", "Sembrancher"],
  1934: ["Bruson", "Le Châble"],
  1936: ["Verbier"],
  1937: ["Orsières"],
  1938: ["Champex-Lac"],
  1941: ["Vollèges"],
  1942: ["Levron"],
  1943: ["Praz-de-Fort"],
  1944: ["La Fouly"],
  1945: ["Chandonne", "Fornex", "Liddes", "Palasuit", "Petit Vichères", "Vichères"],
  1946: ["Bourg-St-Pierre"],
  1947: ["Champsec", "Versegères"],
  1948: ["Fionnay", "Lourtier", "Sarreyer"],
  1950: ["Sion"],
  1955: ["Chamoson", "Grugnay", "Les Vérines", "Mayens-de-Chamoson", "Némiaz", "St-Pierre-de-Clages"],
  1957: ["Ardon"],
  1958: ["St-Léonard", "Uvrier"],
  1961: ["Vernamiège"],
  1962: ["Pont-de-la-Morge"],
  1963: ["Vétroz"],
  1964: ["Conthey"],
  1965: ["Savièse"],
  1966: ["Argnou", "Blignou", "Botyre", "Fortunau", "Signèse", "St-Romain"],
  1967: ["Bramois"],
  1969: ["Eison", "St-Martin", "Suen"],
  1971: ["Champlan", "Grimisuat"],
  1972: ["Anzère"],
  1973: ["Nax"],
  1974: ["Arbaz"],
  1975: ["St-Séverin"],
  1976: ["Daillon"],
  1977: ["Icogne"],
  1982: ["Euseigne"],
  1983: ["Evolène", "Lanna"],
  1984: ["Les Haudères"],
  1985: ["La Forclaz"],
  1986: ["Arolla"],
  1987: ["Hérémence"],
  1988: ["Thyon"],
  1991: ["Arvillard", "Misériez", "Pravidondaz"],
  1992: ["La Vernaz", "Les Agettes", "Les Mayens-de-Sion"],
  1993: ["Clèbes", "Veysonnaz"],
  1994: ["Aproz"],
  1996: ["Basse-Nendaz", "Beuson", "Bieudron", "Brignon", "Condémines", "Saclentse"],
  1997: ["Haute-Nendaz", "Siviez", "Sornard"],
  2000: ["Neuchâtel"],
  2012: ["Auvernier"],
  2014: ["Bôle"],
  2015: ["Areuse"],
  2016: ["Cortaillod"],
  2017: ["Boudry"],
  2019: ["Chambrelien"],
  2022: ["Bevaix"],
  2023: ["Gorgier"],
  2024: ["St-Aubin-Sauges"],
  2025: ["Chez-le-Bart"],
  2027: ["Fresens", "Montalchez"],
  2028: ["Vaumarcus"],
  2034: ["Peseux"],
  2035: ["Corcelles"],
  2036: ["Cormondrèche"],
  2037: ["Montezillon", "Montmollin"],
  2042: ["Valangin"],
  2043: ["Boudevilliers"],
  2052: ["Fontainemelon", "La Vue-des-Alpes"],
  2053: ["Cernier"],
  2054: ["Chézard-St-Martin", "Les Vieux-Prés"],
  2056: ["Dombresson"],
  2058: ["Le Pâquier"],
  2063: ["Engollon", "Fenin", "Vilars"],
  2065: ["Savagnier"],
  2068: ["Hauterive"],
  2072: ["St-Blaise"],
  2074: ["Marin-Epagnier"],
  2075: ["Thielle", "Wavre"],
  2087: ["Cornaux"],
  2088: ["Cressier"],
};

/** « Saint-Blaise », « St Blaise » et « St-Blaise » sont la même ville. */
const enUneForme = (t: string) => t.normalize("NFC").toLowerCase().replace(/\s+/g, " ").replace(/(?:saint|st)[ -]/g, "st-");
const CONNUES = new Set(Object.entries(LOCALITES).flatMap(([code, noms]) => noms.map((nom) => enUneForme(`${code} ${nom}`))));

/** `valeur` est-elle une de ces localités, avec son code, et rien d'autre ? */
export const estLocaliteEnAnnee = (valeur: string): boolean => CONNUES.has(enUneForme(valeur.trim().replace(/^CH-/i, "")));

/** Toutes les écritures d'une de ces localités (« Saint- », « St- », avec un blanc, avec ou sans « CH- »), la sienne d'abord ; rien pour une autre valeur. */
export function ecrituresDeLocalite(valeur: string): string[] {
  if (!estLocaliteEnAnnee(valeur)) return [];
  const nue = valeur.trim().replace(/^CH-/i, "");
  const saint = /(?:saint|st)[ -]/i;
  return [...new Set([valeur, nue, ...(saint.test(nue) ? ["Saint-", "St-", "Saint ", "St "].map((x) => nue.replace(saint, x)) : [])])];
}
