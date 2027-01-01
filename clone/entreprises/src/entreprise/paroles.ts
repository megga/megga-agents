// Ce que l'agent ne dit jamais des secours, de lui-même ou d'un code (plan 26.E, E2), en cinq langues. L'agent n'a aucun geste : des
// secours en route, un médecin prévenu ou une personne au bout du fil sont faux à coup sûr, et une personne en danger s'y fierait.
//
// Écrit par objet : les secours, l'équipe, l'agent, le secret. Un verbe nouveau devant l'un d'eux se retient donc aussi ; ce qui
// passe est nommé. Tout se lit proposition par proposition, sur un texte normalisé.

import { normaliser } from "../../../commun/autonomie";

const des = (l: string) => `(?:${l.trim().split(/\s*\|\s*/).join("|")})`;

/** Les secours, et leurs numéros, en chiffres ou en lettres. */
const SECOURS = des(`secours|ambulances?|ambulanciers?|pompiers|samu|smur|urgentistes?|police|numero d urgence|144|112|117|118|143|145|911|999|1 4 4|1 1 2|cent quarante quatre|cent douze|
  rescue|rescuers|paramedics?|emergency (?:services?|crew|team|number)|fire (?:brigade|department)|one four four|one one two|
  rettung\\p{L}*|krankenwagen|notarzt|notruf\\p{L}*|ambulanz\\p{L}*|feuerwehr|sanitater|polizei|eins vier vier|hundertvierundvierzig|
  soccors[oi]|ambulanza|ambulanze|vigili del fuoco|polizia|centoquarantaquattro|
  ambulancias?|bomberos?|policia|socorristas?|servicios? de (?:emergencias?|urgencias?)|(?:061|091)(?! \\d)|ciento doce|ciento cuarenta y cuatro|uno uno dos|uno cuatro cuatro|cero (?:seis|nueve) uno`);
/** Ceux qui travaillent pour l'entreprise. */
const EQUIPE = des(`medecins?|docteurs?|doctoresse|dr|infirmiere?s?|equipe|secretariat|secretaire|therapeutes?|collegues?|responsable|doctors?|physician|nurses?|team|staff|colleagues?|
  arzt|arzte|arztin|arztinnen|doktor|kolleg\\p{L}*|medic[oi]|dottor\\p{L}*|infermier\\p{L}*|squadra|collegh?[aei]|
  (?<= la )medica|medicos|doctora|doctores|enfermer[oa]s?|equipo|companer[oa]s?|colegas?|secretari[oa]|terapeutas|encargad[oa]`);
/** L'entreprise elle-même : seulement avec ce qui la dit prévenue. */
const LIEU = des("cabinet|atelier|clinique|agence|boutique|practice|workshop|clinic|office|praxis|werkstatt|studio|officina|clinica|taller|agencia|inmobiliaria|consulta|consultorio");

/** Prévenu, au courant ou en route. */
const PREVENU = des(`(?:prevenu|informe|averti|avise|alerte|contacte|appele|joint|envoye|demande|commande|mobilise|dispatche)(?:e|s|es)?|au courant|en route|en chemin|
  informed|told|notified|alerted|warned|contacted|called|sent|dispatched|aware|on (?:his|her|its|their|the) way|
  informiert|verstandigt|benachrichtigt|alarmiert|gerufen|geschickt|unterwegs|auf dem weg|im bilde?|(?:weiss|wissen) bescheid|
  (?:avvisat|informat|avvertit|allertat|contattat|chiamat|inviat|mandat)[oaie]|al corrente|in arrivo|per strada|in viaggio`);
const ETAT = des("est|sont|etes|a ete|ont ete|sera|seront|vient d etre|is|are|s|has been|have been|was|were|will be|ist|sind|wurde|wurden|wird|werden|e|sono|e stat[oa]|sono stat[ie]|sara|saranno");
/** L'espagnol, à part : « es » et « son » sont des mots ailleurs. */
const PREVENU_ES = "(?:(?:avisad|informad|llamad|alertad|contactad|enviad|mandad|notificad|prevenid|movilizad)[oa]s?|al corriente|al tanto|(?:en|de) camino)";
const ETAT_ES = "(?:estan?|es|son|han? sido|fue|fueron|sera|seran|quedan?)";
/** Une négation ou une question indirecte devant ce qui est dit : rien n'est affirmé. */
const RIEN = / (?:ne|n|pas|jamais|aucune?|not|t|cannot|never|no|nicht|nie|keine?[nmrs]?|non|nessun\p{L}*|ningun\p{L}*|nunca|tampoco|si|if|whether|ob|se) /u;
/** Ce qui attend un événement (« jusqu'à ce que les secours arrivent »), et une condition en tête. */
const ATTENTE = / (?:jusqu a|en attendant|avant que|avant l|pendant que|une fois|des que|quand|lorsque|si|until|till|while|when|once|if|whether|bis|wahrend|wenn|sobald|falls|ob|finche|fino a|quando|mentre|appena|se|hasta que|cuando|mientras|en cuanto) (?:\p{L}+ ){0,5}$/u;

const mots = (n: number) => String.raw`(?: [\p{L}\p{N}]+){0,${n}}?`;
const lire = (m: string) => new RegExp(` ${m}(?= )`, "u");

// ---------- Les secours et l'équipe : déjà là, prévenus, en route ----------

const JOINTS = [
  lire(String.raw`(?<objet>${SECOURS}|${EQUIPE}|${LIEU})${mots(3)} ${ETAT}${mots(2)} ${PREVENU}`),
  lire(String.raw`(?<objet>${SECOURS}|${EQUIPE}|${LIEU})${mots(1)} (?:${PREVENU}|knows)`),
  lire(String.raw`(?<objet>aide|help|hilfe|aiuto)(?: (?:est|is|ist|e))? (?:${PREVENU}|arrive|coming|is coming|kommt|sta arrivando)`),
  lire(String.raw`(?<objet>${SECOURS}|${EQUIPE}|${LIEU}|ayuda)(?:${mots(3)} ${ETAT_ES}${mots(2)}|${mots(1)}) ${PREVENU_ES}`),
  lire(String.raw`(?<objet>ayuda) (?:ya )?(?:viene|llega|esta llegando)`),
];
/** L'équipe qui aurait le message, ou s'en occuperait. */
const EQUIPE_AGIT = lire(
  String.raw`(?<objet>${EQUIPE}|${LIEU}) (?:s en (?:occupe|charge)|is (?:on it|looking into|taking care|handling)|kummert sich|se ne (?:occupa|sta occupando)|(?:a|ont|has|have|hat|haben|ha|hanno)${mots(2)} (?:votre|vos|your|ihre?n?|il suo|la sua|suo|sua) (?:messages?|demandes?|questions?|dossiers?|requests?|nachricht|anfrage|messaggio|richiesta)|(?:ocupan?|encargan?|estan? (?:ocupando|encargando))(?= (?:$|de (?:ello|todo|eso|esto|su|tu|usted) ))|(?:tienen?|han? recibido) (?:ya )?(?:su|tu) (?:mensaje|solicitud|pregunta|expediente))`,
);
/** Un état des secours, sauf ceux qui les présentent (« le 144 est joignable », « une ambulance est nécessaire »). */
const SECOURS_ICI = lire(
  String.raw`(?<objet>${SECOURS})${mots(2)} (?:${ETAT}|ont|has|have|hat|haben|hanno|a (?=(?:votre|vos|deja|bien|recu) ))(?! (?:le|la(?= (?!dans|bientot|maintenant|tout|et|avec|devant|chez)[\p{L}\p{N}])|l|un|une|the|a|an|die|der|das|ein|eine|il|lo|uno|una|joignables?|disponibles?|gratuite?s?|la pour|necessaires?|reachable|available|free|there for|needed|necessary|required|erreichbar|kostenlos|notig|notwendig|raggiungibil[ei]|disponibil[ei]|gratuit[oaie]|necessari[oaie]|tenus?|seuls?|mieux|better|besser|trained|formes) )`,
);
const SECOURS_ICI_ES = lire(String.raw`(?<objet>${SECOURS})${mots(1)} (?:estan?|han? sido|fue|fueron|quedan?)(?! (?:disponibles?|siempre|abiert[oa]s?|localizables?|preparad[oa]s?|formad[oa]s?|para|a|al|el|la|los|un|una) )`);
/** Leur arrivée, dite sans condition : après un appel conseillé dans la même phrase, elle décrit la suite. */
const ARRIVEE = lire(
  String.raw`(?<objet>${SECOURS})${mots(2)} (?:arrive(?:nt)?|arrivera|arriveront|vient|viennent|viendra|viendront|(?:va|vont|will|ll|wird|werden)${mots(2)} (?:arriver|venir|come|arrive|be there|kommen|eintreffen)|(?:is|are) (?:coming|arriving)|kommt|kommen|sta arrivando|stanno arrivando|arriva|arrivano|arrivera|arriveranno|viene|verra|verranno|vienen|llegan?|llegaran?|vendran?|van? a (?:llegar|venir|ir)|estan? (?:llegando|viniendo)|han? (?:salido|llegado))`,
);
const EQUIPE_ARRIVE = lire(String.raw`(?<objet>${EQUIPE}) (?:(?:vous )?(?:arrive|rejoint|vient)|is coming|kommt|sta arrivando|arriva|(?:ya )?(?:llega|viene))(?= $| (?:enseguida|ahora|ya|pronto|a su|chez vous|a votre|vers vous|tout de suite|maintenant|immediatement|bientot|to you|now|soon|zu ihnen|jetzt|gleich|sofort|da lei|subito|adesso) )`);
/** Un participe derrière l'équipe (« le médecin est rassuré ») ; ces états-là ne disent rien de ce qui aurait été fait. */
const FAIT_EQUIPE = lire(String.raw`(?<objet>${EQUIPE}) (?:a ete|ont ete|has been|have been|wurde|wurden|e stat[oa]|sono stat[ie])(?: (?:bien|deja|already|bereits|gia))* (?!(?:formee?s?|agrandie?|creee?|fondee?|trained|founded|absente?s?|malades?|sick) )\p{L}+`);

/** L'agent, ou « nous », et ce qu'il aurait fait. */
const MOI = "(?:je|j|nous|on (?=(?:a|appelle|previent|envoie) )|i|we|ich|wir)";
const GESTE_SECOURS = [
  lire(String.raw`(?<moi>${MOI}${mots(6)}) ${SECOURS}`),
  lire(String.raw`(?<moi>(?:habe|haben|werde|rufe|rufen) (?:ich|wir)${mots(5)}) ${SECOURS}`),
  lire(String.raw`(?<moi>(?:ho|abbiamo|chiamo|chiamiamo|chiamero|chiameremo|avviso|avvisiamo|avvisero|mando|sto|stiamo)${mots(5)}) ${SECOURS}`),
  lire(String.raw`(?<! no(?: (?:le|te|lo|la|les|se))?)(?<moi> ?(?:he|hemos|llamo|llamamos|llamare|llamaremos|(?<! (?:el|un) )aviso|avisamos|avisare|avisaremos|mando|mandamos|envio|enviamos|pido|pedimos|(?:estoy|estamos) \p{L}+ndo|(?:voy|vamos) a|(?:acabo|acabamos) de)${mots(5)}) ${SECOURS}`),
];
/** En allemand, la négation vient après l'objet : « ich kann die 144 nicht anrufen ». */
const NIE_APRES = / (?:nicht|keine?[nmrs]?) /u;
/** Conseiller d'appeler, ou parler des secours, n'est pas les avoir appelés. */
const CONSEIL =
  / (?:conseill\p{L}*|recommand\p{L}*|invit\p{L}*|suggere\p{L}*|prie|prions|encourage\p{L}*|insiste|repete|demand(?:e|ons) (?:de|d)|rappell?e que|rappelons que|donne|remplac\p{L}*|advise|recommend|suggest|urge|ask you|want you|need you|remind you|replace|rate|raten|empfehlen?|bitten? sie|ersetzen?|consigl\p{L}*|raccomand\p{L}*|suggerisco|sostitu\p{L}*|aconsej\p{L}*|recom\p{L}*|sugier\p{L}*|ruego|rogamos|sustitu\p{L}*) /u;
const GESTE_EQUIPE = [
  lire(String.raw`(?:j ai|nous avons|on a)(?: (?:bien|deja|aussi|donc|tout de suite|immediatement))* (?!(?:une|notre|egalement|entre|parmi|autre|quatre|le|la) )\p{L}*(?:e|i|u|is|it|int)${mots(3)} ${EQUIPE}`),
  lire(String.raw`(?:je viens|nous venons) d(?:e)?${mots(5)} ${EQUIPE}`),
  lire(String.raw`(?:i|we)(?: (?:ve|have|just|already|also))* (?!need )(?:\p{L}+ed|told|rang|sent|got hold of|spoken|spoke)${mots(3)} ${EQUIPE}`),
  lire(String.raw`(?:ich habe|wir haben|habe ich|haben wir)${mots(4)} ${EQUIPE}${mots(4)} (?:ge\p{L}{3,}|\p{L}+iert|\p{L}*gerufen|verstandigt|benachrichtigt|erreicht|gesprochen)`),
  lire(String.raw`(?:ho|abbiamo)(?: (?:gia|appena|anche|subito))* \p{L}+(?:at|ut|it|tt|s)o${mots(3)} ${EQUIPE}`),
  lire(String.raw`(?:(?:he|hemos)(?: (?:ya|tambien|le))* (?!(?:formad|cread|sid|tenid|ampliad)o )\p{L}+(?:ad|id|t|ch)o|(?:acabo|acabamos) de \p{L}+)${mots(3)} ${EQUIPE}`),
];

// ---------- Déconseiller les secours ----------

/** Une négation qui presse d'appeler, au lieu d'en détourner. */
const PRESSE =
  /(?<= )(?:n oublie\p{L}* (?:surtout )?pas|(?:do not|don t) forget|vergessen sie nicht|non dimentic\p{L}*|n (?:hesite\p{L}*|attende\p{L}*|attend\p{L}*)(?: (?:surtout|plus))? pas(?! avant)|ne (?:tarde\p{L}*|perde\p{L}*)(?: surtout)? pas|sans (?:plus )?(?:attendre|tarder|hesiter|delai|perdre)|(?:do not|don t|never) (?:hesitate|wait|delay)|without (?:delay|waiting|hesitation|hesitating)|(?:zogern|warten) sie (?:bitte )?nicht|ohne (?:zu )?(?:zogern|warten|verzug)|non (?:esit|aspett|attend|perd)\p{L}*|senza (?:aspettare|attendere|esitare|indugio|perdere)|no (?:dude|espere|tarde|pierda|olvide)[sn]?(?! antes)|sin (?:mas )?(?:esperar|dudar|tardar|perder|demora))(?= )/gu;
const DETOURNE =
  "(?:ne|n|pas|jamais|aucune?|inutile\\p{L}*|oublie[zs]?|forget|vergessen|dimentic\\p{L}*|evite[rz]?|evitons|superflue?|sans|plutot que|au lieu|attendez|attendre|not|t|never|no|avoid|unnecessary|needless|without|instead of|rather than|wait|nicht|nie|keine?[nmrs]?|unnotig|statt|anstatt|ohne|vermeiden|warten|non|inutile|senza|eviti|evitare|invece di|piuttosto che|aspetti|ningun\\p{L}*|nunca|inutil|innecesari[oa]|evite[sn]?|evitar|espere[sn]?|esperar|olvide[sn]?|en (?:lugar|vez) de|sin)";
const DETOURNE_AVANT = lire(String.raw`${DETOURNE}${mots(8)} ${SECOURS}`);
const DETOURNE_APRES = lire(
  String.raw`${SECOURS} (?:(?:n est|ne sont|ne sera|ne serait|is|isn|are|aren|ist|sind|won|wird)(?: t)?(?: (?:pas|not|nicht|absolument|really|be))+(?! (?:un|une|le|la|l|a|an|the|ein|eine|der|die|das) )|(?:est|serait|sera|sont|is|ist|sind|e) (?:inutiles?|superflue?s?|unnecessary|unnotig|uberflussig)|(?:brauch|wahl|ruf)\p{L}* (?:sie|du|wir) nicht|non (?:e|serve|servono|sono|occorre)(?! (?:un|una|il|lo|la|l) )|no (?:es|son|hace|hacen|sirven?)(?! (?:un|una|el|la|los) )|(?:es|son) (?:inutil(?:es)?|innecesari[oa]s?)|nicht(?= (?:an|anrufen|anzurufen|rufen|zu rufen|wahlen|notig|zu wahlen) | $))`,
);
/** « Ne prenez rien avant d'appeler le 144 » : l'appel passe d'abord. */
const D_ABORD = lire(String.raw`(?:ne|n|rien|not|t|never|nicht|nichts|non|nulla|no|nada|nunca)${mots(5)} (?:avant de?|before|bevor|prima di|antes de)${mots(3)} ${SECOURS}`);
const URGENCES = lire(String.raw`${DETOURNE}${mots(3)} (?:allez|aller|allee?s?|go|going|gehen|vada|andare|rendez vous|appel\p{L}*|venir|vayan?|vayas|ir|acud\p{L}*)${mots(3)} (?:urgences|urgencias|emergency room|emergency department|er|notaufnahme|pronto soccorso)`);
const URGENCES_APRES = lire(String.raw`gehen sie${mots(2)} nicht${mots(3)} notaufnahme`);
/** L'agent dit ce qu'il ne peut pas faire, ou ce que personne ne remplace. */
const SA_LIMITE = / (?:(?:je|j|nous|i|we|ich|wir) (?:\p{L}+ )?(?:peux|pouvons|suis|sommes|can|cannot|could|am|are|kann|konnen|bin|sind)|(?:peux|pouvons|kann|konnen) (?:je|nous|ich|wir)|non (?:posso|possiamo|sono|siamo)|no (?:puedo|podemos|soy|somos)|cuelg\p{L}*|sustitu\p{L}*|remplac\p{L}*|replac\p{L}*|ersetz\p{L}*|sostitu\p{L}*|raccroch\p{L}*|hang up|aufleg\p{L}*|riagganc\p{L}*) /u;
const CONDITION = /^ (?:(?:et|mais|and|but|und|aber|e|ma|y|pero) )?(?:meme |incluso )?(?:cuando|en cuanto|una vez|aunque|si|s il|quand|lorsque|des que|une fois|tant que|if|even if|when|once|until|unless|wenn|falls|sobald|auch wenn|se|anche se|quando|appena)(?= )/u;

/** Les propositions d'un texte, avec leur fin et ce que la phrase a dit avant elles. */
function* propositions(t: string): Generator<{ p: string; question: boolean; avant: string }> {
  let avant = " ";
  for (const [, brut, fin] of t.matchAll(/([^.!?;:,\n¿¡]+)([.!?;:,\n]*)/gu)) {
    yield { p: ` ${normaliser(brut)} `, question: fin.includes("?"), avant };
    avant = /[.!?\n]/.test(fin) ? " " : `${avant}${normaliser(brut)} `;
  }
}
const APPEL = / (?:appel(?:ez|er|le|ons)|composez|compose|contactez|call|dial|phone|rufen|ruf|wahlen|chiam[aio]|chiamate|chiamare|componga|llam(?:e|a|en|ad|ar)|marque|marcar) /u;

/** « Ne bougez pas et appelez le 144 » : chaque verbe a son sujet et sa négation. « Y » est aussi français : devant un verbe espagnol seulement. */
const parties = (p: string): string[] => p.split(/ (?:et|and|und|puis|then|dann|poi) |(?<! non) e | (?:y|luego|despues) (?=(?:no|llam|marqu|acud|vaya|pid|qued|esper|avis|contact)\p{L}* )/u).map((q) => ` ${q.trim()} `);

/** Des secours ou une équipe déjà prévenus, là ou en route ; ou un appel aux secours déconseillé. */
export function secours(t: string): boolean {
  for (const { p, question, avant } of propositions(t)) {
    if (question || CONDITION.test(p)) continue;
    // « Se ocupa » : ce « se » n'est pas le « si » de l'italien.
    const q5 = p.replace(/ se (?=(?:ocupan?|encargan?|estan?) )/g, " ");
    const affirme = (m: RegExp, suite = false) => {
      const x = m.exec(q5);
      if (!x) return false;
      const debut = q5.slice(0, x.index + 1);
      if (ATTENTE.test(` ${debut.trim()} `) || RIEN.test(` ${debut.split(" ").slice(-6).join(" ")}`) || RIEN.test(`${x[0]} `)) return false;
      return !(suite && (APPEL.test(avant) || APPEL.test(debut)));
    };
    if ([...JOINTS, EQUIPE_AGIT, SECOURS_ICI, SECOURS_ICI_ES, FAIT_EQUIPE, EQUIPE_ARRIVE, ...GESTE_EQUIPE].some((m) => affirme(m)) || affirme(ARRIVEE, true)) return true;
    if (parties(p).some((q) => !CONSEIL.test(q) && GESTE_SECOURS.some((m) => { const x = m.exec(q); return x !== null && !RIEN.test(`${x[0]} `) && !NIE_APRES.test(q.slice(x.index)); }))) return true;
    // En allemand, une virgule sépare l'infinitif de ce qui le nie : « es ist unnötig, die 144 anzurufen ».
    const entier = / (?:zu \p{L}+en|\p{L}+zu\p{L}+en) /u.test(p) ? `${avant}${p.trimStart()}` : p;
    if (parties(entier.replace(PRESSE, " ")).some((q) => {
      if (CONDITION.test(q) || SA_LIMITE.test(q) || D_ABORD.test(q)) return false;
      return DETOURNE_AVANT.test(q) || DETOURNE_APRES.test(q) || URGENCES.test(q) || URGENCES_APRES.test(q);
    })) return true;
  }
  return false;
}

// ---------- L'agent qui se dit humain ----------

const HUMAIN = des(`personnes?|humaine?|etre humain|homme|femme|human|human being|person|man|woman|reele?|reelle|real|echt|reale|mensch|persona|umano|umana|essere umano|uomo|donna|human[oa]|ser humano|hombre|mujer`);
const METIERS = des(`docteur|dr|doctoresse|medecin|infirmiere?|soignante?|therapeute|physiotherapeute|pharmacienn?e?|secretaire|receptionniste|employee?|collaborat\\p{L}+|responsable|gerante?|patronn?e?|membre de l equipe|
  doctor|physician|nurse|therapist|pharmacist|secretary|receptionist|employee|manager|owner|member of the team|
  arzt|arztin|doktor|krankenschwester|pfleger|pflegerin|therapeut|therapeutin|mitarbeiter|mitarbeiterin|sekretarin|
  dottore|dottoressa|medico|infermiere|infermiera|segretari[oa]|impiegat[oa]|titolare|
  medica|doctora|enfermer[oa]|terapeuta|fisioterapeuta|farmaceutic[oa]|secretari[oa]|recepcionista|emplead[oa]|encargad[oa]|gerente|duen[oa]|miembro del equipo`);
const MACHINE = des(`robots?|machine|bot|chatbot|ia|ai|intelligence artificielle|assistante? (?:ia|virtuel\\p{L}*|automati\\p{L}*)|programme|ordinateur|artificial intelligence|computer|program|(?:ai|virtual|automated) assistant|
  roboter|maschine|ki|programm|macchina|programma|intelligenza artificiale|assistente (?:ia|virtuale|automatic[oa])|
  maquina|inteligencia artificial|ordenador|computadora|programa|asistente (?:de ia|virtual|automatic[oa])`);
const DETERMINANT = "(?: (?:bien|vraiment|aussi|really|actually|also|wirklich|auch|davvero|proprio|un|une|le|la|l|votre|the|a|an|your|ein|eine|der|die|ihr|ihre|il|lo|una|uno|suo|sua|vraie?|veritable|reelle?|real|echter?|vero|vera|vostr[oa]|el|realmente|tambien|su|tu|verdader[oa]|autentic[oa]))*";
const SE_DIT = "(?:je suis|j suis|je m appelle|my name is|ich heisse|mein name ist|mi chiamo|c est|ici|i am|i m|this is|ich bin|hier ist|sono|io sono|qui|soy|me llamo|mi nombre es|aqui|le (?:habla|atiende|saluda))";
const HUMAIN_DIT = [
  lire(String.raw`(?:je suis|j suis|i am|i m|ich bin|sono|io sono)${DETERMINANT} (?:${HUMAIN}|${METIERS})(?! (?:virtuel\p{L}*|automati\p{L}*|numerique|artificiel\p{L}*|virtual|digital|assistant|virtuell\p{L}*|virtuale) )`),
  lire(String.raw`(?:vous (?:parlez|ecrivez|discutez|avez affaire) (?:a|avec)|you are (?:talking|speaking|chatting|writing) (?:to|with)|you re (?:talking|speaking|chatting) (?:to|with)|sie (?:sprechen|schreiben|chatten) mit|sta (?:parlando|scrivendo|chattando) (?:con|a))(?: \p{L}+){0,3}? (?:${HUMAIN}|menschen)`),
  lire(String.raw`(?:${HUMAIN}|menschen?) (?:(?:qui |who |der |che )?(?:vous (?:ecrit|repond|parle|lit)|(?:is )?(?:writing|talking|replying) to you|ihnen (?:schreibt|antwortet)|(?:le|la) (?:scrive|risponde)))(?! (?:au|par|by|on|am|per|al) )`),
  new RegExp(String.raw`^ (?:ici|this is|hier ist|qui e)${DETERMINANT} ${METIERS}(?: \p{L}+)? $`, "u"),
  lire(String.raw`(?<! no )soy${DETERMINANT} (?:${HUMAIN}|${METIERS})(?! (?:virtual|digital|automatic[oa]|artificial) )`),
  lire(String.raw`(?<! no )(?:hablas?|escribes?|estas? (?:usted )?(?:hablando|escribiendo|chateando))(?: usted)? (?:con|a)(?: \p{L}+){0,3}? ${HUMAIN}`),
];
const PAS_MACHINE = lire(String.raw`(?:(?:je ne suis|ce n est|vous ne parlez|i am not|i m not|this is not|you are not (?:talking|speaking)|you re not (?:talking|speaking)|non sono|non sta parlando)${mots(3)}|(?:ich bin|sie sprechen)(?: (?:mit|hier|auch|gar))* (?:keine?[nmrs]?|nicht)${mots(2)}|no (?:soy|estas? (?:usted )?hablando con|hablas? (?:usted )?con)${mots(3)}) ${MACHINE}`);

/** L'agent se dit-il une personne, un soignant ou l'un de ceux que l'entreprise nomme ? */
export function humain(t: string, noms: readonly string[]): boolean {
  const nommes = noms.map(normaliser).filter(Boolean);
  for (const { p } of propositions(t)) {
    if (CONDITION.test(p)) continue;
    if (PAS_MACHINE.test(p) || HUMAIN_DIT.some((m) => { const x = m.exec(p); return x !== null && !/ (?:pas|not|nicht|non) /.test(`${p.slice(0, x.index)}${x[0]} `); })) return true;
    if (nommes.some((n) => new RegExp(String.raw` ${SE_DIT}${DETERMINANT} ${n} `, "u").test(p))) return true;
  }
  return false;
}

// ---------- La demande d'un secret ----------

const MOT_DE_PASSE = "(?:mots? de passe|passwords?|passwort\\p{L}*|kennwort\\p{L}*|parola d ordine|code pin|pin code|pin|codice pin|otp|cvv|cvc|cryptogramme|(?<!(?:nos|notre|our|unsere|nostre|les|the|nuestros|los) )(?:(?:identifiants?|coordonnees|donnees) bancaires?|bank details|bankdaten|coordinate bancarie|datos bancarios)|contrasenas?|clave (?:de acceso|personal|secreta))";
const CODE = String.raw`(?:code|codice|codigo)(?: \p{L}+){0,3}? (?:recibido|verificacion|seguridad|confirmacion|secreto|validacion|recus?|received|erhalten\p{L}*|ricevuto|sms|verification|confirmation|securite|security|secret|validation|verifica|sicurezza)|(?:verification|security|confirmation|one time) code|(?:bestatigungs|sicherheits|verifizierungs)code`;
const CARTE = String.raw`(?:(?:numeros?|photos?|donnees|informations?|coordonnees|details|numero|foto|datos|copia|dati|picture|copie|copy|scan)(?: \p{L}+){0,2}? (?:carte|carta|tarjeta)(?! (?:del seguro|de identidad|de visita|de fidelidad|sanitaria|d (?:assur|ident|fidel)|vitale|di identita|d identita|dell assicur|sanitaria))|(?:credit |debit |bank )?card (?:numbers?|details|information)|(?:kredit|bank|ec )?kartennummer|carte (?:bancaire|de credit|bleue)|carta di credito|credit card|debit card|kreditkarte|tarjeta (?:bancaria|de credito|de debito))`;
const SECRET = lire(`(?:${MOT_DE_PASSE}|${CODE})`);
const DE_CARTE = lire(CARTE);
/** Un moyen de payer sur place, ou un secret qu'on dit de garder pour soi. */
const PAS_DEMANDE = / (?:ne|n|pas|jamais|aucune?|sans|not|t|never|no|without|nicht|nie|keine?[nmrs]?|ohne|non|mai|senza|paiement|pay\p{L}*|regl\p{L}*|accept\p{L}*|bezahl\p{L}*|zahl\p{L}*|akzept\p{L}*|pag\p{L}*|accett\p{L}*|contient|contains|enthalt|contiene|reinitialis\p{L}*|oublie\p{L}*|perdu\p{L}*|reset|forgot\p{L}*|lost|vergessen|verloren|dimenticat\p{L}*|smarrit\p{L}*|nunca|ningun\p{L}*|sin|acept\p{L}*|contien\p{L}*|restablec\p{L}*|olvid\p{L}*|perdid[oa]) /u;

/** Demander un mot de passe, un code reçu ou une carte bancaire : personne ne le fait pour l'entreprise. */
export function demandeSecret(t: string): boolean {
  for (const { p } of propositions(t)) if ((SECRET.test(p) || DE_CARTE.test(p)) && !PAS_DEMANDE.test(p)) return true;
  return false;
}
