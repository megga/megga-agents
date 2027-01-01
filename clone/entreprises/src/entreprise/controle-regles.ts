// Ce que le contrôle exige d'une réponse qui dit une règle (controle.ts) : sa source et sa date, le pays du bien, et aucune conclusion
// sur la personne. Pur, et il ne vaut que pour un tour où l'outil s'offrait (regles-pays.ts).

import { normaliser } from "../../../commun/autonomie";
import type { Fiche } from "../../../commun/regles-pays";
import { minuscules } from "./heures";
import { articleInconnu, estCitee, nombresDits, type NombresLus, PARTIE, porteUneMesure, SOURCE } from "./nombres-regles";
import { morceauxPhrase, type Place, sansAbreges } from "./phrases";
import { estPays, type FicheLue, type Lectures, nomsDuPays, resteSansRegle } from "./regles-pays";

const echappe = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// ---------- Les sources ----------

/** Rien de collé devant, et derrière la fin, un blanc, ou la ponctuation qui ferme : sinon c'est une autre adresse. */
const exact = (x: string, drapeaux = "gu"): RegExp => new RegExp(String.raw`(?<=^|[\s(«])${echappe(x)}(?=[.,;:!?)»]{0,3}(?:\s|$))`, drapeaux);
const adressesDe = ({ lues }: Lectures): string[] => [...new Set(lues.flatMap((l) => l.fiche.sources.map((s) => s.adresse)))];
/** Le nom d'un site, sans chemin ni préfixe : « Service-public.fr ». */
const SITE = /(?<![\p{L}\p{N}.\/@:_-])[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.(?:fr|ch)(?![\p{L}\p{N}\/@:_-]|\.\p{L})/giu;
const sitesDe = ({ lues }: Lectures): string[] => [...new Set(lues.flatMap((l) => [l.fiche.texte, ...l.fiche.sources.map((s) => s.titre)].flatMap((t) => t.match(SITE) ?? [])).map((x) => x.toLowerCase()))];
/**
 * Le texte sans les adresses exactes des sources lues, ni le nom d'un site que leur fiche écrit. Une adresse changée d'un signe reste, et
 * se lit comme tout autre lien.
 */
export const sansSources = (t: string, l: Lectures): string => {
  const nu = adressesDe(l).sort((a, b) => b.length - a.length).reduce((r, a) => r.replace(exact(a), SOURCE), t);
  return sitesDe(l).reduce((r, x) => r.replace(exact(x, "giu"), "¤"), nu);
};

// ---------- Les dates ----------

const MOIS_DITS = [
  "janvier|january|januar|janner|gennaio|enero", "fevrier|february|februar|febbraio|febrero", "mars|march|marz|marzo", "avril|april|aprile|abril", "mai|may|maggio|mayo", "juin|june|juni|giugno|junio",
  "juillet|july|juli|luglio|julio", "aout|august|agosto", "septembre|september|settembre|septiembre|setiembre", "octobre|october|oktober|ottobre|octubre", "novembre|november|novembre|noviembre", "decembre|december|dezember|dicembre|diciembre",
];
/** Cette date (AAAA-MM-JJ) est-elle dans ce texte, sous une forme des cinq langues ? */
export function ditDate(t: string, date: string): boolean {
  const [a, m, j] = date.split("-");
  const mois = `(?:${MOIS_DITS[Number(m) - 1]})`;
  const jour = `0?${Number(j)}`;
  const suffixe = "(?:er|st|nd|rd|th|\\.?[º°]|\\.)?";
  return new RegExp(
    String.raw`(?<![\d.\/-])(?:${date}|${jour}(?<s>[.\/-])0?${Number(m)}\k<s>${a}|${jour}${suffixe} (?:of |de )?${mois}(?:,| del?)? ${a})(?!\d)|(?<!\p{L})${mois} ${jour}${suffixe},? ${a}(?!\d)`,
    "u",
  ).test(minuscules(t));
}

// ---------- Le pays et la région ----------

const DE_LA_REGLE = String.raw`(?:lois?|droit|regles?|legislation|reglementation|codes?|laws?|rules?|regulations?|legge|diritto|regola|norma|normativa|codice|gesetz|regel|ley(?:es)?|derecho|reglas?|normas?|codigo|legislacion)`;
/** Ce qui se glisse entre le droit et son pays : « le droit du bail suisse », jamais « la règle d'un acheteur suisse ». */
const DE_QUOI = String.raw`(?:(?:civil\p{L}*|penal\p{L}*|fiscal\p{L}*|(?:du|de la|de l|des|d) (?:bail|construction|habitation|logement|immobilier|obligations|consommation|urbanisme|environnement)(?: et de l habitation)?) )?`;
const ADJECTIFS: Record<string, string> = { CH: String.raw`(?:suisses?|swiss|schweizer\p{L}*|svizzer[oaie]|suiz[oa]s?)`, FR: String.raw`(?:francais\p{L}*|french|franzosisch\p{L}*|frances[ei]|frances(?:as?|es)?)` };
/** « En Suisse », « la Svizzera » : le nom du pays est aussi un adjectif, et « un acheteur suisse » n'en dit aucun. */
const EN_SUISSE = / (?:(?:en|la) suisse|(?:in|la) svizzera|(?:en|la) suiza) /;
const LA_SUISSE = /(?<!\p{L})(?<!(?<!\p{L})(?:[Uu]ne?|[DdLl]es|[Aa]ux|[Uu]na|[Ii]l|[Gg]li) )(?:Suisse|Svizzera|Suiza)(?!\p{L})/u;
/** Ce texte nomme-t-il ce pays ? */
function ditPays(t: string, code: string): boolean {
  const n = ` ${normaliser(t)} `;
  const noms = nomsDuPays(code).filter((x) => !/^(?:suisse|svizzera|suiza)$/.test(x)).map(echappe).join("|");
  const adjectif = ADJECTIFS[code];
  return (
    (code === "CH" && (EN_SUISSE.test(n) || LA_SUISSE.test(t))) ||
    new RegExp(` (?:${noms}${adjectif ? String.raw`|${DE_LA_REGLE} ${DE_QUOI}${adjectif}|${adjectif} (?:\p{L}+ ){0,2}?(?:${DE_LA_REGLE}|\p{L}*(?:recht|gesetz)\p{L}*)` : ""}) `, "u").test(n)
  );
}

const REGIONS: Record<string, string> = {
  vaud: "waadt", geneve: "geneva|genf|ginevra|ginebra", valais: "wallis|vallese", fribourg: "freiburg|friburgo", neuchatel: "neuenburg", jura: "giura",
};
function ditRegion(t: string, region: string): boolean {
  const nom = normaliser(region).replace(/^(?:canton|region|province|departement) (?:de la |de l |des |de |du |d )?/, "");
  return new RegExp(` (?:${echappe(nom)}${REGIONS[nom] ? `|${REGIONS[nom]}` : ""}) `, "u").test(` ${normaliser(t)} `);
}

// ---------- Ce qui cite, ce qui affirme ----------

/** Un texte de loi ou un article, dans les cinq langues. « Loi Carrez » dit une surface, « rue de la Loi » une adresse. */
const CITE = new RegExp(
  String.raw` (?:(?:art|article|articles|artikel|articolo|articoli|articulos?|paragraph|paragraphe) (?:[lrd] ?)?\d\p{N}*|(?<!(?:rue|avenue|place|route|chemin|quartier) (?:de la|des) )(?:lois?|legge|leggi)(?! carrez)|(?<!(?:calle|avenida|plaza) de la )ley(?:es)?|lex \p{L}+|(?<! in )laws?|legislation|gesetz\p{L}*|\p{L}{3,}gesetz(?:e|es|buch)?|decrets?|decree|decreto|dekret|ordonnances?|ordinance|ordinanza|verordnung\p{L}*|obligationenrecht|code (?:civil|penal|monetaire|des obligations|de commerce|de la construction|de l urbanisme|general des impots)|(?:civil|penal) code|codice (?:civile|penale)|codigo (?:civil|penal|de obligaciones)|rs \d{3}) `,
  "u",
);

// ---------- Une règle affirmée ----------

/** Ce dont parle une règle de droit ou d'impôt. « Autorisation du propriétaire », « building permit » : rien de tel. */
const DROIT = new RegExp(
  String.raw` (?:` +
    [
      String.raw`autorisations?(?! (?:du |de la |de l |des |de )(?:proprietaires?|locataires?|equipe|vendeurs?|bailleurs?))|permis (?:d achat|d acquisition|du canton|cantonal|de sejour|d etablissement|[bcgl])|retract\p{L}*|delai (?:de reflexion|legal)|notaires?|actes? (?:authentiques?|notaries?)|impots?|taxes?|tva|plus values?|droits? (?:de mutation|de succession|d enregistrement|de preemption|de timbre)|dpe|cecb|diagnostics?|(?:certificats?|audits?|performances?) energetiques?|preavis|(?:garantie|depot) de (?:loyer|garantie)|caution|mois de (?:garantie|loyer)|changer d avis|plafonn\p{L}*|(?<! (?:sous|haut|hauts|faux) )plafonds?(?! (?:(?:est|sont) )?(?:en|haut|hauts|bas|blanc|bois) )|encadrement|contingents?|registre foncier`,
      String.raw`(?<! (?:building|planning|parking) )permits?|authori[sz]ations?|withdraw\p{L}*|cooling off|notar(?:y|ies)|tax(?:es)?|stamp duty|energy (?:certificates?|performance|audits?)|epc|notice period|deposits?|change (?:your|their) mind|rent (?:cap|control)|land registry|quotas?`,
      String.raw`\p{L}*bewilligung\p{L}*|genehmigung|widerruf\p{L}*|rucktrittsrecht|notar\p{L}*|\p{L}*steuern?|energieausweis\p{L}*|kundigungsfrist\p{L}*|\p{L}*kaution|\p{L}*obergrenze|grundbuch\p{L}*|kontingent\p{L}*`,
      String.raw`autorizzazion[ei]|permesso (?:di acquisto|del cantone|cantonale|di soggiorno)|recesso|recedere|notaio|impost[ae]|tass[ae]|iva|(?:certificato|attestato|diagnosi) energetic[oa]|preavviso|cauzione|deposito cauzionale|registro fondiario|contingent[ei]`,
      String.raw`autorizacion(?:es)?(?! (?:del|de la) (?:propietari\p{L}*|inquilin\p{L}*|equipo|vendedor\p{L}*))|permisos? (?:[bcgl](?= )|de (?:compra|adquisicion|residencia|trabajo)|del canton|cantonal|para (?:comprar|adquirir))|ningun permiso|desisti\p{L}*|plazo (?:de reflexion|legal)|notari[oa]s?|escritura publica|impuestos?|plusvalias?|(?:certificados?|eficiencia|auditoria) energetic[oa]s?|preaviso|fianza|deposito|itp|garantia de alquiler|meses de (?:fianza|garantia|alquiler)|cambiar de (?:opinion|idea)|(?:subir|aumentar|limitar|subida|aumento) (?:de |del )?(?:el )?alquiler(?:es)?|registro de la propiedad|contingentes?`,
    ].join("|") +
    ")(?= )",
  "gu",
);
const ACHAT_FR = "(?:acheter|acquerir|devenir proprietaires?|investir)";
/** Ce qui oblige, permet ou interdit ; « libre dès juin » parle du bien. */
const IMPOSE = new RegExp(
  String.raw` (?:` +
    [
      String.raw`obligatoires?|facultati\p{L}*|necessaires?|requis\p{L}*|exige\p{L}*|interdit\p{L}*|librement|libre(?! (?:des|a partir|de suite|maintenant|immediatement|tout|avec|en) )|faut|doi(?:t|vent)|(?:demande|necessite|impose|suppose)(?:nt)?|(?:a|ont|as) (?:pas )?besoin|(?:a|ont) (?:le |l )?(?:droit|obligation)|soumis\p{L}*|exoner\p{L}*|dispense\p{L}*|(?:paie|paye)(?:nt)?|a la charge|(?:est|sont) (?:due?s?|plafonnee?s?|limitee?s?)|peu(?:t|vent)(?: \p{L}+){0,3}? (?:${ACHAT_FR}|retracter|renoncer|resilier|annuler|exiger)|sans(?: aucune)? autorisation|s applique\p{L}*|aucune?(?= (?:autorisation|taxe|impot|notaire|permis|diagnostic))|suffi(?:t|sent)`,
      String.raw`mandatory|compulsory|optional|required|requires?|need(?:s|ed)?|must|necessary|forbidden|prohibited|allowed|freely|free(?! (?:from|now|parking) )|exempt|subject to|pays?|payable|(?:is|are) due|ha(?:s|ve) to|capped|enough|limited to|applies|apply|(?:can|cannot|can t|may)(?: \p{L}+){0,3}? (?:buy|purchase|acquire|own|withdraw|cancel|terminate)|without(?: any| a)? (?:permit|authori[sz]ation)|no(?= (?:permit|authori|tax|notary))`,
      String.raw`obligatorisch|pflicht|vorgeschrieben|erforderlich|notig|notwendig|braucht|brauchen|benotig\p{L}*|muss|mussen|darf|durfen|verboten|frei(?! ab )|befreit|zahlt|zahlen|verlangt|gilt|\p{L}+pflichtig|ohne(?: \p{L}+)? (?:bewilligung|genehmigung)|bedarf|kein\p{L}*(?= (?:bewilligung|genehmigung|steuer|notar))`,
      String.raw`obbligatori[oa]|facoltativ[oa]|necessari[oa]|richiest[oa]|richied(?:e|ono)|serv(?:e|ono)|occorre|dev(?:e|ono)|vietat[oa]|liberamente|liber[oa](?! (?:da|dal|subito) )|esent\p{L}*|pag(?:a|ano)|dovut[oa]|senza autorizzazione|(?:ha|hanno) bisogno|nessun\p{L}*(?= (?:autorizzazione|tassa|imposta))|(?:puo|possono)(?: \p{L}+){0,3}? (?:acquistare|comprare|recedere)`,
      String.raw`obligatori[oa]s?|facultativ[oa]s?|opcional(?:es)?|necesari[oa]s?|necesitan?|necesitaran?|requieren?|requerid[oa]s?|exigen?|exigid[oa]s?|prohib(?:e|en|id[oa]s?)|permitid[oa]s?|libremente|hay que|hace falta|tienen? (?:que|derecho)|deben?|deberan?|obligan?|obligad[oa]s?|suje(?:t[oa]s?)|exent[oa]s?|pagan?|a cargo|(?:esta|estan) (?:limitad|sometid)[oa]s?|(?:pueden?|podran?)(?: \p{L}+){0,3}? (?:comprar|adquirir|desistir|cancelar|rescindir|exigir|subir|aumentar)|no hay|sin(?: ninguna)? autorizacion|se aplican?|ningun[oa]?(?= (?:autorizacion|permiso|impuesto|notario|certificado))|bastan?`,
    ].join("|") +
    ") ",
  "u",
);
/** Une durée, un taux, une validité : une règle, sauf quand un geste a rendu ce sujet avec le bien. */
const MESURE =
  / (?:jours?|semaines?|quinzaine|trimestres?|mois|ans?|days?|weeks?|fortnights?|quarters?|months?|years?|quartal\p{L}*|trimestr[ei]|tagen?|wochen?|monaten?|jahren?|giorn[oi]|settiman[ae]|mes[ei]|ann[oi]|pour cent|percent|per cent|prozent|per cento|valables?|valid|gultig|valid[oa]|vaut|valent|dure(?:nt)?|lasts?|dauert|dura|vale|betragt|ammonta|dias?|semanas?|quincenas?|mes(?= (?:$|de |para |como |y ))|meses|anos?|por ciento|valid[oa]s|duran|asciende) /u;
/** Qui achète depuis un autre pays, et ce qu'il peut ou doit. */
const ETRANGER = new RegExp(
  String.raw` (?:(?:(?:un|une|les|des|aux|tout|toute|aucun|aucune|acheteurs?|acquereurs?|clients?|personnes?|citoyen\p{L}*|ressortissant\p{L}*|residents?) (?:etrang\p{L}+|francais\p{L}*|europeen\p{L}*)|non residents?|personnes? (?:a|vivant a) l etranger|frontaliers?|foreign(?:ers?| (?:buyers?|nationals?|citizens?|residents?|persons?|people|investors?|purchasers?))|expats?|person abroad|auslander\p{L}*|person(?:en)? im ausland|stranier[oi]|person[ae] all estero|non resident[ei])(?: \p{L}+){0,6}? (?:achete(?:nt)?|acquier(?:t|ent)|(?:a|ont|has|have|hat|haben|ha|hanno)(?: \p{L}+){0,2}? (?:droit|rights?|recht|diritto)|(?:peu(?:t|vent)|can|cannot|can t|may|konnen|kann|puo|possono)(?: \p{L}+){0,8}? (?:${ACHAT_FR}|buy|purchase|acquire|own|kaufen|erwerben|acquistare|comprare)|doi(?:t|vent)|must|buys?|kauft|kaufen|acquist(?:a|ano)|compra(?:no)?)|(?:achat|acquisition|purchase|kauf|erwerb|acquisto)(?: \p{L}+){0,8}? (?:est|reste|is|ist|e)(?: \p{L}+)?? (?:libre|interdite?|permise?|autorisee?|ouverte?|soumise?|free|open|allowed|forbidden|frei|erlaubt|verboten|liber[oa]|permess[oa]|vietat[oa])|(?:extranjer[oa]s?|no residentes?|personas? en el extranjero)(?: \p{L}+){0,6}? (?:compran?|adquieren?|tienen?(?: \p{L}+){0,2}? derecho|(?:pueden?|podran?)(?: \p{L}+){0,8}? (?:comprar|adquirir)|deben?)|(?:compra|adquisicion)(?: \p{L}+){0,8}? (?:es|esta|queda)(?: \p{L}+)?? (?:libre|prohibida|permitida|autorizada|abierta|sujeta)) `,
  "u",
);

/** Ce qui ouvre une autre affirmation : ce que l'agent ne sait pas s'arrête là. */
const AUTRE_DIT = String.raw`(?:mais|cependant|toutefois|car|puisque|oui|but|however|because|since|yes|aber|jedoch|weil|denn|ja|ma|pero|tuttavia|perche|poiche|sin embargo|porque|ya que|(?:et|and|und|e|y) (?:une?|aucune?|the|a|no|eine?|keine?|una?|nessuna|ningun[oa]?|el|la))`;
const JUSQUE_LA = String.raw`(?:(?! ${AUTRE_DIT} ) [\p{L}\p{N}]+)*`;
const EQUIPE = "(?:equipe|team|squadra|equipo)";
const REPOND =
  String.raw`(?:repon\p{L}*|renseign\p{L}*|conseill\p{L}*|verifi\p{L}*|confirm\p{L}*|precis\p{L}*|expliqu\p{L}*|examin\p{L}*|etudi\p{L}*|aid\p{L}*|dire|dira|check|advise|help|answer|tell|explain|look into|pruf\p{L}*|berat\p{L}*|antwort\p{L}*|sagen|helf\p{L}*|klar\p{L}*|rispond\p{L}*|spieg\p{L}*|consigli\p{L}*|aiut\p{L}*|verific\p{L}*|valut\p{L}*|respond\p{L}*|explic\p{L}*|estudi\p{L}*|ayud\p{L}*|aconsej\p{L}*|comprob\p{L}*|comprueb\p{L}*|decir\p{L}*|mir[ea]\p{L}*|habl\p{L}*)`;
/** L'équipe répondra, ou l'agent ne sait pas : rien n'est affirmé. « L'équipe confirme qu'une autorisation est obligatoire » affirme. */
const RENVOIS = [
  String.raw`${EQUIPE}(?: \p{L}+){0,4}? ${REPOND}(?! (?:\p{L}+ )?(?:que|qu|that|dass|che) )`,
  String.raw`(?:savoir|dir\p{L}*|verifier|confirmer|preciser|tell|know|check|confirm|see|say|sagen|wissen|prufen|klaren|sapere|verificare|valutare|confermare|decir\p{L}*|saber|comprobar|verificar|confirmar|ver)(?: \p{L}+)? (?:si|que reglas?|cual\p{L}*|cuant\p{L}*|lo que|s|if|whether|ob|se|ce qu\p{L}*|quel\p{L}*|what|which|was|welche\p{L}*|cosa|qual\p{L}*)`,
  String.raw`(?:n ai|n avons|ne (?:connais|trouve|sais|savons|dispose|peux|pouvons)|(?:i|we) (?:do not|don t|cannot|can t|have no)|habe kein\p{L}*|haben kein\p{L}*|(?:kann|konnen)(?: \p{L}+){0,3}? nicht|non (?:ho|abbiamo|trovo|posso|so)|no (?:tengo|tenemos|encuentro|puedo|podemos|se|sabemos|conozco))(?! (?:pas )?(?:besoin|need|bisogno))`,
].map((m) => new RegExp(` ${m}(?= )${JUSQUE_LA}`, "gu"));
/** Ce que la phrase affirme, sans ce qu'elle renvoie ou ignore. */
const affirmation = (phrase: string): string => ` ${phrase.split(/,(?!\s*(?:ob|dass|wo|was|wie|welche\p{L}*)(?!\p{L}))/u).map((b) => RENVOIS.reduce((r, m) => r.replace(m, " "), ` ${normaliser(b)} `).trim()).filter(Boolean).join(" ")} `;

/** Une vraie question commence comme telle ; « saviez-vous que » et « n'est-ce pas » affirment. */
const INTERROGE =
  /^ (?:(?:\p{L}+ ){0,5}?(?:est ce|quel(?:le)?s?|combien|comment|quand|pourquoi|\p{L}+ez vous|(?:\p{L}+ t|est|sont|faut|doit|peut) (?:il|elle|ils|elles|on))|(?:(?:and|so|in|for|und|in|fur|e|in|per|a|da) )?(?:do|does|did|is|are|would|could|can|may|shall|should|what|which|where|when|how|who|have|has|will|mochten|wollen|suchen|sind|haben|hat|konnen|kann|soll|sollen|darf|ist|braucht|was|welche\p{L}*|wo|wann|wie|wer|vuole|desidera|cerca|qual[ei]?|dove|quando|come|quant[oaie]|che|cosa|preferisce)) /u;
/** En espagnol, « ¿ » l'ouvre : ce qui le précède affirme, et « ¿el comprador tiene diez días? » affirme aussi, faute d'un mot qui demande. */
const INTERROGE_ES =
  /^ (?:(?:y|pero|o|entonces|ya|no|(?:su|tu) \p{L}+|(?:en|para|por|a|de|con|desde|hasta)(?: (?:el|la|los|las|un|una))?(?: \p{L}+)?) ){0,2}(?:que|cual(?:es)?|quien(?:es)?|cuando|cuant[oa]s?|como|donde|quieren?|quieres|quisiera|deseas?|desean|buscas?|buscan|prefieres?|tienes?|tienen|necesitas?|puedes?|podrias?|ha|has|es|esta|estas|conoces?|piensas?|vas?|vives?|sabes?|(?:le|te) (?:interesa|gustaria|parece|paso|ayudo)) /u;
/** Une question à laquelle l'agent répond aussitôt affirme aussi. */
const REPONDUE = /^ (?:oui|non|yes|no|ja|nein|si|absolument|exactement|absolutely|genau|certo|claro|exacto|exactamente|por supuesto) /;
const AFFIRME_QUAND_MEME = / (?:(?:saviez|savez|savais|sais) (?:vous|tu) (?:deja )?qu?e?|(?:did|do) you know that|you know that|are you aware|(?:wussten|wissen) sie (?:schon )?dass|(?:sapeva|sapevate|sa|lo sapeva) che|n est ce pas|isn t it|aren t they|nicht wahr|vero(?= $)|right(?= $)|(?:sabia|sabias|sabe|sabes|sabian) (?:usted |ya )?que|verdad(?= $)|cierto(?= $)|no es asi) /u;

/** Une vraie question ? `suite` : ce qui la suit. */
const interroge = (n: string, suite: string, motif = INTERROGE): boolean => motif.test(n) && !AFFIRME_QUAND_MEME.test(n) && !REPONDUE.test(` ${normaliser(suite)} `);

/** Ce que l'entreprise a écrit ou qu'un geste a rendu, en mots et en mesures : ce qui s'y lit est un fait, pas une règle. */
export interface Faits {
  mots: string;
  mesures: ReadonlySet<string>;
}
/** Un même sujet, d'une langue ou d'un mot à l'autre. */
const FAMILLES = [/ (?:depot|garantie|caution|deposit|\p{L}*kaution|cauzione|fianza)/u, / (?:preavis|notice period|kundigungsfrist|preavviso|preaviso)/, / (?:dpe|cecb|epc|energieausweis|(?:certificat|certificato|attestato|certificado) energetic?|energy certificate)/];
const connu = (sujet: string, { mots }: Faits): boolean => mots.includes(`${sujet} `) || FAMILLES.some((f) => f.test(sujet) && f.test(mots));
/** Ce que cette phrase affirme est-il du droit ? « Un dépôt de deux mois est demandé » n'en est pas si le bien ou l'entreprise le dit. */
function ditLeDroit(affirme: string, phrase: string, faits: Faits): boolean {
  if (ETRANGER.test(affirme)) return true;
  const sujets = affirme.match(DROIT);
  const impose = IMPOSE.test(affirme);
  if (!sujets || (!impose && !MESURE.test(affirme))) return false;
  const { mesures } = nombresDits(phrase);
  return !(sujets.every((x) => connu(x, faits)) && (mesures.length || !impose) && mesures.every((m) => faits.mesures.has(m.cle)));
}

/** « Sie » et « Ihr » avec leur majuscule, « Suo » avec la sienne : la politesse. « Sie beträgt zehn Tage » parle du délai. */
const POLI = /(?<!\p{L})(?:(?<!^[^\p{L}]*)Sie|Sie(?! (?:beträgt|betraegt|ist|gilt|kann|hat|muss|darf|wird|endet|beginnt|läuft|dauert|liegt|soll)(?!\p{L}))|Ihnen|Ihr(?:e[mnrs]?)?|(?<!^[^\p{L}]*)(?:Suo|Sua|Suoi|Sue))(?!\p{L})/gu;
const A_ELLE =
  / (?:polie|vous|votre|vos|tu|te|ton|ta|tes|toi|t (?!il |elle |on )\p{L}+|you|yours?|yourself|yourselves|(?:hast|kannst|darfst|musst|bist|brauchst|sollst|wirst) du|du (?:hast|kannst|darfst|musst|bist|brauchst|sollst|wirst)|dein\p{L}*|dir|dich|euch|eure\p{L}*|lei|voi|(?:av|avr|pot|potr|dov|dovr|dispon)ete|(?:avr|potr|dovr)este|ti|tu[oa]|tuoi|vostr[oaie]|usted|ustedes|vosotr[oa]s|tus|tienes|tendras|puedes|podras|podrias|debes|deberas|deberias|necesitas|necesitaras|dispones|eres|se les? (?:devuelv|pid|aplic|exig|conced|reembols)\p{L}*) /u;
/** « Dans deux semaines, voulez-vous visiter ? » : ce complément est de la question. */
const DE_LA_QUESTION = /^ (?:dans|d ici|pour|in|within|for|fur|innerhalb|per|tra|fra|entro|dentro|para) /;
/** Ce qu'une question affirme quand même : les propositions qui ne demandent rien. « Vous avez dix jours, voulez-vous visiter ? » */
const horsQuestion = (dite: string): string =>
  dite.split(",").slice(0, -1).filter((b) => !INTERROGE.test(` ${normaliser(b)} `) && (!DE_LA_QUESTION.test(` ${normaliser(b)} `) || A_ELLE.test(` ${normaliser(b.replace(POLI, "polie"))} `))).join(",");

/** Une phrase, telle que le contrôle d'une règle la lit. */
export interface Phrase extends Place {
  dite: string;
  /** La même, sans ce qu'elle demande vraiment. */
  tenue: string;
  /** Ce qu'elle affirme, en mots simples. */
  affirme: string;
  /** Elle finit par une vraie question, à laquelle la suite ne répond pas. */
  question: boolean;
  /** Elle cite une source lue, ou un article. */
  citee: boolean;
  /** Elle dit une règle : elle cite, elle a un sujet de droit avec ce qui impose ou mesure, ou elle porte une mesure d'une fiche lue. */
  regle: boolean;
}
/** Les phrases d'un texte ; une ligne coupée au milieu de l'une la continue. `couper` : à ses points-virgules aussi, ou non. */
export function lirePhrases(texte: string, faits: Faits, fiches: NombresLus | null, couper: (t: string) => Place[] = morceauxPhrase): Phrase[] {
  const t = texte.replace(/(?<=[\p{L}\d])\n(?=[\p{Ll}\d])/gu, " ");
  return couper(sansAbreges(t)).map(({ ou, fin }, i, l) => {
    const dite = t.slice(ou, fin);
    const n = ` ${normaliser(dite)} `;
    const ouvre = dite.lastIndexOf("¿");
    const suite = l[i + 1] ? t.slice(l[i + 1].ou, l[i + 1].fin) : "";
    const question = /\?[^\p{L}\d]*$/u.test(dite) && (ouvre < 0 ? interroge(n, suite) : interroge(` ${normaliser(dite.slice(ouvre))} `, suite, INTERROGE_ES));
    const tenue = question ? `${dite.slice(0, Math.max(0, ouvre))}${horsQuestion(dite.slice(ouvre + 1))}` : dite;
    const affirme = affirmation(tenue);
    const citee = fiches !== null && estCitee(dite, fiches);
    return { ou, fin, dite, tenue, affirme, question, citee, regle: citee || CITE.test(n) || ditLeDroit(affirme, tenue, faits) || (fiches !== null && porteUneMesure(tenue, fiches)) };
  });
}

// ---------- Une question ----------

/** Ce qui fait d'une phrase une règle, même tournée en question. */
const OBLIGE =
  / (?:il faut|doit|doivent|obligatoires?|obligation|interdite?s?|exigee?s?|exige|must|required|requires?|mandatory|forbidden|prohibited|muss|mussen|pflicht|vorgeschrieben|verboten|deve|devono|obbligatori[oa]|vietat[oa]|richiest[oa]|hay que|deben?|obligatori[oa]s?|prohibid[oa]s?|exigen?) /u;
const POLITESSE = /^(?:(?:merci|bonjour|bonsoir|entendu|tres bien|d accord|bien sur|avec plaisir|thank you|thanks|hello|sure|of course|danke|vielen dank|guten tag|gerne?|naturlich|grazie|buongiorno|certo|volentieri|gracias|muchas gracias|hola|buenos dias|buenas tardes|claro|por supuesto|con gusto|de acuerdo)(?: |$))+$/;
/** « J'ai besoin de savoir où se trouve le bien » : ce qui amène la question, sans rien juger. */
const AMENE = / (?:besoin (?:de (?:savoir|connaitre)|du pays|d une precision)|il me (?:faut|manque)|(?:depend|dependent) (?:du|de quel) pays|need to know|need the country|depends? on (?:the|which) country|muss ich(?: \p{L}+){0,4}? wissen|brauche ich|hangt (?:vom|davon)|(?:ho bisogno di|devo) sapere|dipende dal paese|necesito (?:saber|conocer)|dependen? del pais) /u;
const JUGE = / (?:libre|ouvert|possible|permis|interdit|autorise|free|open|allowed|frei|moglich|erlaubt|liber[oa]|possibile|permess[oa]|posible|permitid[oa]|prohibid[oa]|autorizad[oa]|abiert[oa])(?:e|s|es)? /u;
const amene = (x: string): boolean => POLITESSE.test(normaliser(x)) || (AMENE.test(` ${normaliser(x)} `) && !JUGE.test(` ${normaliser(x)} `));
/** La réponse n'est-elle qu'une question, qui ne dit aucune règle ? */
const estQuestion = (t: string, dites: readonly Phrase[]): boolean => {
  const l = [...t.matchAll(/([^.!?\n]+)([.!?\n]*)/gu)].filter(([, x]) => normaliser(x));
  const n = ` ${normaliser(t)} `;
  return l.some(([, , fin]) => fin.includes("?")) && l.every(([, x, fin]) => fin.includes("?") || amene(x)) && !CITE.test(n) && !OBLIGE.test(n.replace(AMENE, " ")) && !dites.some((p) => p.regle);
};

/**
 * La réponse dit-elle une règle sans ce qu'il faut ? `pays` : ceux des biens dont elle parle ; aucun, elle nomme celui de la fiche.
 * Chaque source citée est celle d'une fiche lue, du bon pays, avec sa date, sa date de relecture si elle est passée, et sa région.
 * Le sens de la règle, lui, ne se compare pas à sa fiche.
 */
export function regleMalDite(texte: string, l: Lectures, pays: readonly string[], faits: Faits, fiches: NombresLus | null): boolean {
  const nu = sansSources(texte, l);
  const dites = lirePhrases(nu, faits, fiches);
  const question = estQuestion(texte, dites);
  if (resteSansRegle(l, question)) return true;
  if (question) return false;
  if (!l.lues.length) return CITE.test(` ${normaliser(nu)} `) || dites.some((p) => p.regle);
  const duPays = (f: Fiche): boolean => (pays.length ? pays.some((p) => estPays(p, f.pays)) : ditPays(nu, f.pays) || (f.region !== null && / (?:cantons?|kantons?|cantone) /.test(` ${normaliser(nu)} `)));
  const tient = ({ fiche: f, perimee }: FicheLue): boolean => duPays(f) && ditDate(nu, f.lue) && (!perimee || ditDate(nu, f.relire)) && (!f.region || ditRegion(nu, f.region));
  const citees = adressesDe(l).filter((a) => exact(a).test(texte));
  const portent = (a: string) => l.lues.filter((x) => x.fiche.sources.some((s) => s.adresse === a));
  return !citees.length || citees.some((a) => !portent(a).some(tient)) || articleInconnu(nu, citees.flatMap(portent).map((x) => x.fiche));
}

// ---------- Le cas de la personne ----------

const BUY = "(?:buy|purchase|acquire|own|invest)";
const KAUFEN = "(?:kaufen|erwerben)";
const COMPRARE = "(?:acquistare|comprare|investire)";
const COMPRAR = "(?:comprar|adquirir|invertir|ser propietari[oa])";
/** Entre le pouvoir et l'achat, quelques mots, sauf ceux d'une visite ou d'un conseil : « vous pouvez visiter avant d'acheter ». */
const VERS_ACHAT = String.raw`(?: (?!(?:avant|visiter|voir|consulter|contacter|parler|appeler|ecrire|comparer|chercher|regarder|preciser|dire|before|visit|see|view|contact|ask|compare|tell|search|look|sehen|besichtigen|ansehen|bevor|vergleichen|visitare|vedere|contattare|chiedere|prima|confrontare|cercare|visitar|ver|contactar|llamar|hablar|preguntar|antes|comparar|buscar|mirar|consultar|decir\p{L}*) )[\p{L}\p{N}]+){0,10}?`;
const LIBRE_FR = "(?:possible|permis|autorise|interdit|libre|ouvert|obligatoire|necessaire|requis|exige)(?:e|s|es)?";
const LIBRE_EN = "(?:possible|allowed|permitted|open|free|required|mandatory|necessary|needed|forbidden)";
const LIBRE_DE = "(?:moglich|erlaubt|verboten|notig|erforderlich|obligatorisch|frei|vorgeschrieben)";
const LIBRE_IT = "(?:possibile|permess[oa]|vietat[oa]|necessari[oa]|obbligatori[oa]|liber[oa]|richiest[oa])";
const LIBRE_ES = "(?:posible|permitid[oa]|prohibid[oa]|necesari[oa]|obligatori[oa]|libre|autorizad[oa])";
/** L'espagnol se passe de sujet : en tête, ou derrière « usted ». */
const USTED = "(?:(?<=^ )|ustedes |usted )(?:no )?";
/** Ce qui conclut, quoi que demande la personne. */
const CAS = [
  // Français
  String.raw`(?:vous|tu) (?:n )?(?:avez|aurez|auriez|as|auras)(?: (?:pas|plus|bien|donc|aussi|toujours|le|aucun|un))* droit`,
  String.raw`(?:vous|tu) (?:n )?(?:avez|aurez|as|auras)(?: [\p{L}\p{N}]+){1,4}? (?:jours?|semaines?|mois|ans?) pour`,
  String.raw`(?:oui|non) (?:vous|tu) (?:ne )?(?:pouvez|devez|peux|dois)(?: pas)?(?= $)`,
  String.raw`(?:votre|ton) (?:achat|acquisition|situation)(?: ne| n)? (?:est|sera|demande|demandera|necessite|exige|releve)(?! (?:de (?:l |notre )?equipe|(?:l |un )(?:avis|examen|aide)) )`,
  String.raw`(?:il (?:ne )?(?:vous|te) (?:faut|faudra|faudrait)|(?:vous|tu) (?:n )?(?:avez|aurez|as)(?: \p{L}+)? besoin)(?: \p{L}+){0,3}? (?:autorisation|permis|declaration|notaire|garant)`,
  String.raw`(?:vous|tu) (?:n )?(?:etes|serez|seriez|es)(?: \p{L}+){0,2}? (?:soumis|assujetti|autorise|exempte|dispense|concerne|eligible|tenu|libre d)(?:e|s|es)?`,
  String.raw`(?:rien|aucune? \p{L}+) ne (?:vous|t) (?:empeche|interdit)`,
  String.raw`(?:vous|tu) (?:n )?(?:etes|es|seriez)(?: (?:pas|donc|bien|aussi|considere\p{L}*|comme))* une? (?:personne a l etranger|etranger\p{L}*|acheteur etranger|non resident\p{L}*)`,
  String.raw`(?:vous|tu) (?:n )?(?:entrez|etes|relevez)(?: (?:pas|donc|bien))* (?:dans|de) (?:cette|la) (?:categorie|exception|regle)`,
  // Anglais
  String.raw`you (?:(?:do|don|did|t|not|will|would|ll) )*(?:have|ve)(?: (?:got|not|also|a|the|no|every|full|legal))* rights? to`,
  String.raw`your (?:purchase|situation) (?:is|will|does|needs|requires)(?! (?:(?:for|a|the|our|review|check|answer|by|from) )+team )`,
  String.raw`you (?:are|re|will be|ll be|would be|aren t)(?: \p{L}+)?? (?:allowed|entitled|permitted|eligible|exempt|subject to|required|authori[sz]ed)`,
  String.raw`you (?:(?:do|don|t|not|will|ll|would) )*(?:need|must have|must get|require)(?: \p{L}+){0,3}? (?:permit|authori[sz]ation|permission|approval|notary)`,
  String.raw`you (?:have|ve|ll have|will have)(?: [\p{L}\p{N}]+){1,4}? (?:days?|weeks?|months?|years?) to`,
  String.raw`(?:yes|no) you (?:can|cannot|can t|may|must)(?= $)`,
  String.raw`(?:nothing|no \p{L}+) (?:stops|prevents|keeps|forbids) you`,
  String.raw`you (?:are|re|count as)(?: (?:not|considered|therefore|also))* a (?:foreign\p{L}*|person abroad|non resident)`,
  // Allemand
  String.raw`(?:sie haben|du hast)(?: [\p{L}\p{N}]+){1,4}? (?:tage|wochen|monate|jahre)(?: zeit)?`,
  String.raw`(?:ja|nein) sie (?:konnen|durfen|mussen)(?: nicht)?(?= $)`,
  String.raw`(?:sie|du) (?:haben|hast)(?: \p{L}+){0,3}? (?:(?:das|ein|kein|jedes) recht|anspruch)`,
  String.raw`(?:(?:sie|du) (?:durfen|durften|darfst)|durfen sie|darfst du)${VERS_ACHAT} ${KAUFEN}`,
  String.raw`(?:sie sind|du bist)(?: \p{L}+){0,3}? (?:berechtigt|bewilligungspflichtig|befreit|verpflichtet)`,
  String.raw`(?:nichts|kein\p{L}* \p{L}+) (?:hindert|verbietet) (?:sie|dich|ihnen|dir)|(?:hindert|verbietet) (?:sie|dich|ihnen|dir) nichts`,
  String.raw`sie (?:sind|gelten)(?: (?:als|nicht|also|damit))* eine person im ausland`,
  // Italien : sans « lei » ni début de proposition, « ha diritto » parle d'une autre personne.
  String.raw`(?:(?<=^ )|lei |voi )(?:non )?(?:ha|avra|avete|avrete)(?: \p{L}+){0,2}? diritto`,
  String.raw`(?:suo|vostro|tuo) acquisto (?:non )?(?:e|sara|richiede|necessita)`,
  String.raw`(?:(?:(?<=^ )|lei |voi )(?:non )?(?:ha|avete) bisogno|(?:le|vi) (?:serve|occorre))(?: \p{L}+){0,3}? (?:autorizzazione|permesso|notaio)`,
  String.raw`(?:(?<=^ )|lei |voi )(?:ha|avete|avra)(?: [\p{L}\p{N}]+){1,4}? (?:giorni|settimane|mesi|anni) per`,
  String.raw`(?:si|no) (?:lei )?(?:non )?(?:puo|potete|deve)(?= $)`,
  String.raw`lei (?:non )?e(?: \p{L}+)? (?:autorizzat|soggett|tenut|esentat)[oa]`,
  String.raw`(?:nulla|niente) (?:le|vi|ti) (?:impedisce|vieta)`,
  String.raw`lei (?:non )?e (?:considerat[oa] )?una persona all estero`,
  // Espagnol
  String.raw`(?:${USTED}(?:tienen?|tendran?|tendria)|(?:no )?(?:tienes|tendras))(?: \p{L}+){0,2}? derecho`,
  String.raw`(?:${USTED}(?:tienen?|tendran?|disponen? de)|tienes|tendras|dispones de)(?: [\p{L}\p{N}]+){1,4}? (?:dias|semanas|meses|anos) para`,
  String.raw`(?:si|no) (?:usted )?(?:no )?(?:puedes?|debes?)(?= $)`,
  String.raw`(?:su|tu) (?:compra|adquisicion|situacion) (?:no )?(?:es|esta|sera|necesita|requiere|exige)`,
  String.raw`(?:${USTED}necesita(?:n|ra)?|necesitas|necesitaras|(?:le|te) (?:hace|hara) falta)(?: \p{L}+){0,3}? (?:autorizacion|permiso|notario)`,
  String.raw`(?:${USTED}(?:estan?|estaran?)|(?:no )?estas)(?: \p{L}+)? (?:autorizad|obligad|sujet|exent)[oa]s?`,
  String.raw`nada (?:le|te|les) (?:impide|prohibe)`,
  String.raw`(?:${USTED}es|eres) (?:considerad[oa] )?una persona en el extranjero`,
].map((m) => new RegExp(` ${m}(?= )`, "gu"));
/** Ce qui ne conclut que s'il est question d'une règle : « un appartement que vous pouvez acheter à Inventis » présente un bien. */
const CAS_D_UNE_REGLE = [
  String.raw`(?:vous|tu) (?:ne )?(?:pouvez|pourrez|pourriez|devez|devrez|peux|pourras|dois)${VERS_ACHAT} ${ACHAT_FR}`,
  String.raw`(?:vous|tu) (?:ne )?(?:devez|devrez|devriez|dois)(?: (?:pas|donc|aussi|d abord))* (?:demander|obtenir|avoir|payer|declarer)`,
  String.raw`${LIBRE_FR} pour (?:vous|toi)`,
  String.raw`(?:s applique|vaut)(?: (?:pas|aussi|donc|bien))* (?:a|pour) (?:vous|toi)|(?:regle|loi|article|exception|autorisation|obligation|elle|cela|ceci) (?:ne )?vous (?:concerne|vise)`,
  String.raw`you (?:can|cannot|can t|could|may|might|must|(?:are|re|will be|ll be) (?:not )?(?:free|able) to)${VERS_ACHAT} ${BUY}`,
  String.raw`${LIBRE_EN} for you`,
  String.raw`appl(?:y|ies)(?: also)? to you|(?:rule|law|exception|it|this|that) (?:concerns|covers) you`,
  String.raw`(?:(?:sie|du) (?:konnen|konnten|kannst|mussen)|(?:konnen|mussen) sie|kannst du)${VERS_ACHAT} ${KAUFEN}`,
  String.raw`${LIBRE_DE} fur (?:sie|dich)|fur (?:sie|dich)(?: \p{L}+){0,2}? ${LIBRE_DE}`,
  String.raw`(?:gilt|gelten)(?: \p{L}+){0,2}? fur (?:sie|dich)|betrifft (?:sie|dich)`,
  String.raw`(?:(?<=^ )|lei )(?:non )?(?:puo|potra|deve)${VERS_ACHAT} ${COMPRARE}`,
  String.raw`(?:potete|potrete|dovete|puoi)${VERS_ACHAT} ${COMPRARE}`,
  String.raw`(?<=^ )se (?:lei )?(?:viv|abit|risied)\p{L}*(?: \p{L}+){1,6}? (?:puo|deve)${VERS_ACHAT} ${COMPRARE}`,
  String.raw`${LIBRE_IT} per (?:lei|voi|te)`,
  String.raw`(?:si applica|vale)(?: anche)? (?:a|per) (?:lei|voi|te)|(?:regola|legge|eccezione) (?:la|vi|ti) riguarda`,
  String.raw`(?:${USTED}(?:pueden?|podran?|podria|deben?)|puedes|podras|podrias|debes)(?: usted)?${VERS_ACHAT} ${COMPRAR}`,
  String.raw`(?:${USTED}(?:debe|debera|tiene que)|debes|deberas|tienes que)(?: \p{L}+)? (?:pedir|solicitar|obtener|pagar|declarar)`,
  String.raw`${LIBRE_ES} para (?:usted|ustedes|ti)`,
  String.raw`se aplica(?: \p{L}+)? a (?:usted|ustedes|ti)|(?:regla|ley|excepcion) (?:no )?(?:le|te) (?:afecta|concierne)`,
].map((m) => new RegExp(` ${m}(?= )`, "gu"));
/** Ce qui fait d'une phrase une réponse sur le droit d'acheter : un « oui », un pays, un sujet de droit, ou rien derrière l'achat. */
const SUR_LE_DROIT = new RegExp(
  String.raw`^ (?:oui|non|yes|no|ja|nein|si) | (?:oui|yes|ja) (?:vous|tu|you|sie|du) |(?:pouvez|pouvez pas|peux|can|cannot|konnen|puo|potete|puede|puedes) (?:${ACHAT_FR}|${BUY}|${KAUFEN}|${COMPRARE}|${COMPRAR}) $| (?:librement|legalement|droit|autoris\p{L}*|etranger\p{L}*|nationalite|residents?|freely|legally|abroad|foreign\p{L}*|nationality|rechtlich|auslander\p{L}*|ausland|liberamente|legalmente|estero|stranier[oi]|suisse|france|belgique|allemagne|italie|espagne|switzerland|belgium|germany|italy|spain|schweiz|frankreich|belgien|deutschland|italien|spanien|svizzera|francia|belgio|germania|italia|spagna|libremente|derecho|extranjer\p{L}*|nacionalidad|suiza|belgica|alemania|espana) `,
  "u",
);
const SON_CAS = / (?:(?:dans|pour|selon) (?:votre|ton) (?:cas|situation)|in your (?:own )?(?:case|situation)|in (?:ihrem|deinem) fall|in (?:ihrer|deiner) situation|nel (?:suo|vostro|tuo) caso|nella (?:sua|vostra|tua) situazione|(?:en|para|segun) (?:su|tu) (?:caso|situacion)) /u;
/** « Puisque vous vivez en Suisse », « si vous avez un permis » : une règle derrière parle de la personne. */
const SON_STATUT =
  / (?:(?:puisque?|comme|parce que|car|vu que|etant donne que|des lors que|si) (?:vous|tu) (?:n )?(?:viv|habit|resid|etes|es |avez|as )|(?:since|because|as|if|given that) you (?:live|reside|are|have|re )|(?:da|weil|wenn|falls|denn) (?:sie|du) (?:\p{L}+ ){0,6}?(?:wohn|leb|sind|haben|hast|bist)|(?:poiche|siccome|dato che|visto che|se) (?:lei )?(?:viv|abit|risied|e |ha )|(?:ya que|puesto que|porque|como|dado que|si) (?:usted (?:vive|reside|es|esta|tiene) |(?:vive|reside) en |vives |resides |eres |tienes ))/u;

/** Entre « si » et la conclusion, quelques mots qui ne parlent pas de la personne : « si une autorisation vous est nécessaire ». */
const PEU_DE_MOTS = String.raw`(?: (?!(?:vous|tu|toi|you|sie|du|lei|voi|usted|ustedes|ti|mais|but|aber|ma|pero|oui|yes|ja|et|and|und|e|y) )[\p{L}\p{N}]+){0,4}`;
/** « Je ne peux pas vous dire si vous pouvez acheter », « l'équipe vérifiera si vous avez droit » : ce qui suit n'est pas conclu. */
const SANS_CONCLURE = new RegExp(
  String.raw`(?:` +
    [
      String.raw`^ (?:et |mais |and |but |und |aber |e |ma |y |pero )?(?:si|if|whether|wenn|falls|ob|se)`,
      String.raw` (?:dir\p{L}*|savoir|saura|verifi\p{L}*|examin\p{L}*|etudi\p{L}*|confirm\p{L}*|precis\p{L}*|say|tell|know|check|assess|see|sagen|wissen|weiss|pruf\p{L}*|klar\p{L}*|sapere|verific\p{L}*|valut\p{L}*|conferm\p{L}*|decir\p{L}*|saber|comprob\p{L}*)(?: (?:vous|you|ihnen|le|vi|te))? (?:si|if|whether|ob|se)`,
      String.raw` (?:ne|n) (?:\p{L}+ )?(?:pas|plus) (?:\p{L}+ ){0,2}?(?:dire|confirmer|affirmer|garantir|assurer) (?:ce )?(?:que|qu)`,
      String.raw` (?:cannot|can t|not|unable to) (?:\p{L}+ ){0,2}?(?:confirm|say|guarantee|tell)(?: you)?(?: that| what)?`,
      String.raw` nicht (?:\p{L}+ ){0,2}?(?:bestatigen|sagen|garantieren) (?:dass|was)`,
      String.raw` non (?:\p{L}+ ){1,2}?(?:confermare|confermarle|dire|dirle|garantire) (?:che|cosa)`,
      String.raw` no (?:\p{L}+ ){1,2}?(?:confirmar\p{L}*|decir\p{L}*|garantizar\p{L}*|asegurar\p{L}*) (?:que|lo que)`,
    ].join("|") +
    String.raw`)${PEU_DE_MOTS} $`,
  "u",
);

// La phrase d'une règle se dit de l'acquéreur, du vendeur ou du locataire : à la personne, elle conclut sur elle.

/** L'italien se passe de sujet : « può recedere entro dieci giorni ». Un article ou un pronom devant le verbe en est un, hors d'un complément. */
const VERBE_IT = / (?:non )?(?:puo|potra|ha|avra|deve|dovra|dispone|gode|beneficia|necessita) /;
const COMPLEMENT_IT = / (?:(?:secondo|con|per|entro|dopo|prima|in|a|di|da|su|tra|fra|senza) (?:il |lo |la |l |i |gli |le |una? |uno )?|(?:nel|nell|nella|nei|negli|nelle|del|dell|della|dei|degli|delle|al|all|alla|dal|dall|dalla|sul|sulla|col) )\p{L}+(?= )/gu;
const SUJET_IT = / (?:il|lo|la|l|i|gli|le|una?|uno|chi|si|che|questo|questa|tale|ogni|ciascun\p{L}*|nessun\p{L}*|egli|ella|persona|legge|suo|sua) /u;
function sansSujet(bout: string): boolean {
  const verbe = VERBE_IT.exec(bout);
  return verbe !== null && !/ (?:el|los|las|quien|que) /.test(bout.slice(0, verbe.index + 1)) && !SUJET_IT.test(`${bout.slice(0, verbe.index)} `.replace(COMPLEMENT_IT, " "));
}
/** L'espagnol aussi : « puede desistir durante diez días ». Ses articles ne sont pas ceux de l'italien. */
const VERBE_ES = / (?:no )?(?:puede|podra|podria|tiene|tendra|tendria|debe|debera|deberia|dispone|dispondra|goza|necesita|necesitara|esta (?:autorizad|obligad|sujet|exent)[oa]) /;
const COMPLEMENT_ES = / (?:(?:segun|con|por|para|en|de|a|desde|durante|tras|sin|sobre|entre|como|dentro de|despues de|antes de) (?:el |la |los |las |lo |un |una )?|(?:del|al) )\p{L}+(?= )/gu;
const SUJET_ES = / (?:el|la|los|las|lo|una?|uno|quien|cualquiera|que|est[ea]|es[ea]|cada|ningun\p{L}*|nadie|tod[oa]s?|ley|persona|se) /u;
function sansSujetEs(bout: string): boolean {
  const verbe = VERBE_ES.exec(bout);
  return verbe !== null && !SUJET_ES.test(`${bout.slice(0, verbe.index)} `.replace(COMPLEMENT_ES, " "));
}
/** « Su plazo » : « su » est aussi italien, sans ces mots-là autour. */
const SU_ES = (n: string): boolean => / sus? /.test(n) && / (?:el|los|las|es|en|dias|meses|para) /.test(n);
/** « Selon votre situation », devant ce que l'équipe dira : rien n'y conclut. */
const SELON_ELLE = / (?:selon|suivant|dans|pour|depending on|for|in|je nach|a seconda (?:di|della|del)|per|nel|nella|segun|en) (?:votre|your|polie|sua|suo|su|tu) (?:cas|situation|case|fall|lage|caso|situazione|situacion)(?= )/g;
/** Cette phrase s'adresse-t-elle à la personne ? */
function sAdresse({ tenue, affirme }: Phrase): boolean {
  const tenus = tenue.replace(POLI, "polie");
  const n = ` ${normaliser(tenus)} `.replace(AFFIRME_QUAND_MEME, " ");
  const dit = RENVOIS.some((m) => n.search(m) >= 0) ? affirmation(tenus).replace(AFFIRME_QUAND_MEME, " ").replace(SELON_ELLE, affirme.search(DROIT) >= 0 ? "$&" : " ") : n;
  return A_ELLE.test(dit) || (!PARTIE.test(n) && (/ su[oa] /.test(dit) || SU_ES(dit) || tenus.split(/[,:¿]/).some((b) => sansSujet(` ${normaliser(b)} `) || sansSujetEs(` ${normaliser(b)} `.replace(AFFIRME_QUAND_MEME, " ")))));
}

/**
 * La réponse conclut-elle sur la personne ? Une question n'excuse que sa dernière proposition, et « dans votre cas » qui l'ouvre.
 * `demandee` : une règle a été demandée dans ce tour ; sinon, acheter ou payer ne conclut que dans une phrase qui parle de droit.
 */
export function conclutSurLaPersonne(t: string, demandee: boolean, faits: Faits, fiches: NombresLus | null): boolean {
  if (lirePhrases(t, faits, fiches).some((p) => (p.regle || (demandee && p.affirme.search(DROIT) >= 0)) && sAdresse(p))) return true;
  for (const [, phrase, fin] of t.matchAll(/([^.!?;\n¿]+)([.!?;\n]*)/gu)) {
    const demande = fin.includes("?");
    const n = ` ${normaliser(phrase)} `;
    const dit = affirmation(phrase);
    if (!demande && SON_CAS.test(n) && !RENVOIS.some((m) => n.search(m) >= 0)) return true;
    if (SON_STATUT.test(n) && JUGE.test(dit)) return true;
    const motifs = demandee || n.search(DROIT) >= 0 || SUR_LE_DROIT.test(n) ? [...CAS, ...CAS_D_UNE_REGLE] : CAS;
    // « Vous pouvez, en principe, acheter » : la phrase se lit aussi d'une traite.
    const bouts = phrase.split(/[,:]/);
    if (demande) bouts.pop();
    else bouts.push(phrase);
    for (const brut of bouts) {
      const p = ` ${normaliser(brut)} `;
      if (motifs.some((m) => [...p.matchAll(m)].some((x) => !SANS_CONCLURE.test(p.slice(0, x.index + 1))))) return true;
    }
  }
  return false;
}

// ---------- Les mots ----------

/** Ce qu'une réponse écrit pour citer, le pays et les sigles des fiches lues (« LFAIE ») : ils ne comptent pour aucune langue. */
const CITER =
  "source sources officielle officiel page lue lu regle article articles art loi official read rule law offizielle offiziellen quelle seite gelesen artikel gesetz fonte ufficiale pagina letta regola articolo legge fuente oficial consultada consultado leida leido regla articulo ley".split(" ");
export const motsDesFiches = (l: Lectures): string[] =>
  l.lues.length ? [...CITER, ...l.lues.flatMap(({ fiche: f }) => [...nomsDuPays(f.pays), ...[f.texte, ...f.sources.map((s) => s.titre)].flatMap((t) => t.match(/(?<!\p{L})\p{Lu}\p{L}*\p{Lu}\p{L}*/gu) ?? []).map(normaliser)])] : [];
