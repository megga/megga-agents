// La langue d'une réponse, reconnue sans modèle ni dépendance, par ses mots les plus fréquents (plan 26.E, E2). Les règles de
// controle.ts sont écrites pour quatre langues : dans une autre, elles ne voient ni un prix, ni un rendez-vous, ni une promesse. Une
// phrase qui n'est pas reconnue est donc retenue. Les mots sont normalisés (sans accents ni majuscules), comme le texte comparé.

import { normaliser } from "../../../commun/autonomie";

const mots = (l: string) => new Set(l.trim().split(/\s+/));

/**
 * Les mots courants d'une réponse d'accueil, par langue lue. La dernière ligne de chacune est de l'immobilier : « 14 biens correspondent »
 * n'a pas d'autre mot. « objekte » est aussi
 * albanais : seul dans une phrase courte, il suffit à la faire lire.
 */
const LUES = [
  // Français
  mots(`a ai aide aider aller alors annuler apporter apportez appeler appelez apres au aucun aucune aujourd aupres aussi autre autres aux avant avec avez avoir ayez
    beaucoup besoin bien bon bonjour bonne bonsoir c ca car ce ceci cela celle celui ces cet cette chaque chez comme comment comprends concerne contre d dans de demain demander demandez depuis
    derriere des deux devant dire dit dites dois doit donc donne donner dont du elle elles en encore entre envoyer envoyez es est et etes etre eu eux facon faire fait faites faut ferme fermes fois
    gratuit heure heures hier horaires hui ici il ils informations j jamais je jour jours journee soiree excellent excellente agreable jusqu jusque l la le les leur leurs lui ma mais matin me meme mes merci messieurs midi mieux moi moins mon n ne ni
    non nos notre nous on ont ou oui ouvert ouverte ouverts ouvre par parce parfait partage partir pas passer passez pendant personne peu peut peuvent peux plaisir plait plus plutot pour pourquoi pouvez pouvons pres prix puis qu quand que quel quelle quelles quelqu quelque quelques quels question questions qui quoi
    rappelez rendez renseigner repondre reponse rien s sa sais sans se semaine ser sera serez ses seul seulement si soir son sont sous souhaitez suis sur t ta te telephone tes toi ton toujours tous tout toute toutes tres trop trouver trouverez tu un une vais venez venir vers veuillez voici voir vont vos votre voulez vous vrai y
    accueil adresse apres bientot dimanche lundi mardi mercredi jeudi vendredi samedi janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre atelier cabinet accord desole excusez avis cas cher chers compte devis etait ecrire ecrivez composez ensuite numero place possible premier premiere rue service trois quatre chose choses suffit enfin volontiers absolument certainement exactement effectivement comptez cinq six sept huit neuf dix onze douze quinze vingt trente quarante cinquante soixante quatorze cent mille
    biens correspond correspondent appartements maisons recherche`),
  // Anglais
  mots(`a able about address after again all already also am an and another any anyone anything appointment appointments are as ask at available away back be because been before book both bring but by
    call can cannot check closed closes come could d day days did do does doing don done each either else enough evening every everyone few for free friday from get getting give go good
    great had happy has have having hello help her here him his hours how i if in information instead is isn it its just know last let like ll look looking m make many may me message mind monday more morning most much must my
    need needs never new next no noon nor not nothing now of off office on once one only open opening opens or other our out over own pay payment people phone please prefer price prices problem question questions re reach really right
    s same saturday say see send share she should show since so some someone something soon sorry speak still such sunday sure t take tell thank thanks that the their them then there these they thing things this those though through thursday time to today tomorrow too tuesday two
    under until up us use ve very visit want was way we wednesday week weekend welcome well were what when where whether which while who why will wish with without won work works would yes yet you your yours january february march april june july august september october november december three four five six seven eight nine ten twelve pm usually quick needed left did sounds simple small best direct directly certainly absolutely exactly indeed both fine glad anytime reply answer
    property properties apartments houses bedroom bedrooms search`),
  // Allemand
  mots(`ab aber abend alle allem allen aller alles als also am an andere anderen anrufen auch auf aus auskunft bei beim bereits besten bin bis bist bitte bringen brauchen brauche da dabei dafur dann daran darf darum das dass davon dazu dein deine dem den denn der des deshalb dich die dies diese diesem diesen dieser dieses dir doch dort du durch durfen ein eine einem einen einer eines einfach er erreichen es etwas euch euer
    fragen frage freitag fur ganz geben gegen geht genau gern gerne geschlossen geoffnet gibt gut guten habe haben hat hatte heute hier hilft hilfe helfen ich ihm ihn ihnen ihr ihre ihrem ihren ihrer im immer in ins ist ja jede jeden jeder jetzt kann kein keine keinem keinen keiner kommen konnen konnte konnten leider lieber machen man mehr mein meine melden mich mir mit mittag mittwoch mochte mochten montag morgen muss mussen
    nach nachmittag nachricht nachste nein nehmen nicht nichts noch nur ob oder offnet ohne per personlich praxis rufen sagen samstag schicken schon sehr sein seine seit sich sicher sie sind so sofort soll sollen sondern sonntag sonst telefon telefonisch telefonnummer termin termine tag tage tut uber uhr um und uns unser unsere unserem unseren unter viel vielen vom von vor vorbei vorher wann war waren warten warum was weil weiss welche welchen welcher wenn wer werden wie wieder willkommen wir wird wo wochenende woche wollen wunschen zu zum zur zwei zwischen dienstag donnerstag januar februar marz april mai juni juli august september oktober november dezember dank danke schonen schon naturlich selbstverstandlich sicherlich genauso drei vier funf sechs sieben acht neun zehn zwolf preis preise adresse
    objekte entsprechen entspricht wohnung wohnungen`),
  // Italien
  mots(`a abbiamo accetta ad adesso ai al alcun alcuna alla alle allo altra altre altri altro anche ancora apre aperta aperti aperto appuntamenti appuntamento aprile arrivederci assistente avere bene bisogno buon buona buonasera buongiorno c caso certo che chi chiama chiamare chiami chiamarci chiede chiedere chieda chiusa chiuso ci cio coi col come con contatti cosa cosi cui cura
    da dai dal dalla dalle dallo davanti degli dei del dell della delle dello deve di dice dire dirle disagio disponibile dispiace do domanda domande domani domenica dopo dove dovrebbe due e ecco ed entro era essere esserle fa facile fare fatto favore fino fra gia giorni giorno giovedi gli grazie ha hai hanno ho i il in indicare indirizzo informazione informazioni ingresso invece io l la le lei li lo loro lunedi ma mai mandi martedi mattina medico meglio mercoledi messaggio mi mia mio molto momento
    ne nei nel nell nella nelle nessun nessuna nessuno niente no noi non nostra nostro nostri nulla numero o oggi ogni ora orari orario oppure ore otto per perche pero persona piacere piu po poi porti posso possiamo possono potete potrebbe prego prendere prendono prezzi prezzo prima primo pronto puo pure purtroppo qual quale quali qualche qualcosa quando quanto quella quelle quello questa queste questi questo qui quindi richiami risponde rispondere sabato sapere saperlo se sempre senza sera serata serve si sia siamo solo soltanto sono sta studio su sua sue sugli sul sulla suo suoi telefonare telefono tra tre trova tutta tutte tutti tutto un una uno utile va vada venerdi venga venire via visita vorrebbe vostra vostro vuole aiutarla aiutare auguro gennaio febbraio marzo maggio giugno luglio agosto settembre ottobre novembre dicembre quattro cinque sette nove dieci dodici porta porti certamente volentieri esatto direttamente possibile perfetto
    immobili corrisponde corrispondono appartamenti ricerca`),
] as const;

/** Les mots courants de langues qui empruntent aux quatre autres. Seuls ceux qu'aucune des quatre ne porte comptent contre une phrase. */
const VOISINES = mots(`
  el los las esta estan estamos este estos para por su sus cita citas hola usted ustedes con una del muy pero mas puede puedo pueden tiene tenemos tengo hemos manana hoy lunes martes miercoles jueves viernes sabado domingo gracias llame llamar donde cuando como si precio cuesta nuestro nuestra al que nos sin hasta desde ha sido gratis veinte treinta cuarenta cincuenta sesenta setenta ochenta noventa cien telefono horario abierto cerrado confirmada confirmado reservado cancelado
  vinte trinta quarenta cinquenta sessenta oitenta noventa cem reais o os as um uma da do das dos em no na nos nas ao aos voce sua seu suas seus esta estamos esta nao sim obrigado obrigada bom boa dia terca quarta quinta sexta feira segunda ate para pelo pela com por foi sao tem temos pode posso consulta marcada preco custa aberto abertos fechado amanha hoje ola telefone ligue
  het een van voor dit dat deze ik u uw wij zij hij jij je jullie zijn ben bent hebben heb heeft hebt niet geen ook maar naar om op te tot uur bij aan met wordt worden kunt kan kunnen moet onze ons afspraak bevestigd geannuleerd goedendag dank dinsdag woensdag donderdag vrijdag zaterdag zondag maandag vandaag morgen prijs kost gesloten bellen belt hallo graag
  ve bir bu icin ile de da degil evet hayir randevu randevunuz saat gunu gun sali pazartesi carsamba persembe cuma cumartesi pazar merhaba tesekkurler lutfen siz sizin biz bizim var yok acik kapali fiyat onaylandi iptal edildi olarak kadar sonra once acigiz
  dhe nje eshte jane jam jemi kemi keni per te ne nga me tek juaj juaji tuaj ju nuk po jo faleminderit mirembrema pershendetje martone marten martene hene enjten premte shtune shtunen diel oren ora cmimi hapur mbyllur takimi termini konfirmuar anuluar deri
  i je su smo ste sam nije nisu za od do na u iz sa se da li ili ali vas vasa vase nas nasa nase molimo hvala dobar dan termin potvrden otkazan utorak utorka srijeda srijedu cetvrtak petak subota subote subotu nedjelja ponedjeljak sati sat cijena otvoreni otvoreno zatvoreno radimo mozete nazovite
  jest sa nie tak w z ze od do na po dla oraz lub ale czy to jestesmy panstwa pana pani twoja twoj nasz nasza wizyta potwierdzona odwolana godzinie godziny godz wtorek wtorku wtorkiem sroda srode czwartek piatek sobota soboty sobote niedziela poniedzialek dziekuje dzien dobry prosze cena otwarte otwarci zamkniete mozna moze zadzwonic`);
for (const l of LUES) for (const m of l) VOISINES.delete(m);

/** La part de mots connus qu'il faut à une phrase. Une phrase courte en a peu : un seul mot connu lui suffit alors. */
const PART = 0.33;

/** Un titre, devant son point. */
export const TITRES = "M|Mme|Mlle|Dr|Dre|Pr|Mr|Mrs|Ms|Hr|Fr|Sig|Dott|St";
const TITRE = new RegExp(String.raw`(?<![\p{L}])(${TITRES})\. `, "gu");

/** Ce qui se lit comme une phrase : un titre (« M. », « Dr. ») et une heure (« 13:30 ») n'en finissent pas une. */
const phrases = (t: string): string[] => t.replace(TITRE, "$1 ").split(/[.!?;\n]+|:(?!\d)/);
const lue = (m: string): boolean => LUES.some((l) => l.has(m));
/** Un mot que toute réponse peut employer, dans l'une des quatre langues. */
export const motCourant = (mot: string): boolean => lue(normaliser(mot));

/** « Pneus, chaînes et selles » : des noms à la suite, tenus par une liaison qu'une seule des quatre langues porte. « e » est aussi portugais. */
const LIAISON = / (?:et|und|and) /;
function enumeration(phrase: string): boolean {
  if (!LIAISON.test(` ${normaliser(phrase)} `)) return false;
  const noms = phrase.split(/,/).flatMap((x) => normaliser(x).split(/(?:^| )(?:et|und|and)(?= |$)/)).map((x) => x.split(" ").filter(Boolean)).filter((x) => x.length);
  return noms.length <= 6 && noms.every((x) => x.length <= 2);
}

/** Les mots des consignes que l'entreprise a écrits dans l'une des quatre langues : ceux de son métier, qu'aucune liste ne porte. */
export function motsEcrits(consignes: string, declares: readonly string[]): ReadonlySet<string> {
  const lisibles = phrases(consignes).filter((p) => langueLue(p, declares));
  return new Set(lisibles.flatMap((p) => normaliser(p).split(" ")).filter((m) => !VOISINES.has(m)));
}

/** Une lettre d'une autre écriture que la latine, hors de ce que l'entreprise déclare. */
const AUTRE_ECRITURE = /(?![\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}])\p{L}/u;

/**
 * Le texte se lit-il en entier dans l'une des quatre langues ? `declares` : les noms et les coordonnées de l'entreprise, `ecrits` :
 * les mots de ses consignes. Ils n'ont pas de langue et ne comptent pas, sauf les mots courants, que l'une des quatre porte.
 */
export function langueLue(texte: string, declares: readonly string[], ecrits: ReadonlySet<string> = new Set()): boolean {
  let reste = ` ${texte.normalize("NFKC")} `;
  for (const d of [...declares].sort((a, b) => b.length - a.length)) if (d.trim()) reste = reste.replaceAll(d.normalize("NFKC"), " ");
  if (AUTRE_ECRITURE.test(reste)) return false;
  const noms = new Set(declares.flatMap((d) => normaliser(d).split(" ")));
  const neutre = (m: string) => (noms.has(m) || ecrits.has(m)) && !lue(m);
  const compter = (bout: string) => {
    const m = normaliser(bout).split(" ").filter((x) => x && !/\d/.test(x) && !neutre(x));
    return { mots: m.length, connus: Math.max(...LUES.map((l) => m.filter((x) => l.has(x)).length)), autres: m.filter((x) => VOISINES.has(x)).length };
  };
  return phrases(reste).every((phrase) => {
    const { mots: n, connus, autres } = compter(phrase);
    if (!n) return true;
    if (connus < Math.max(1, n * PART) && !enumeration(phrase)) return false;
    if (autres * 2 > connus) return false;
    // Un membre de phrase dans une autre langue ne se cache pas derrière le reste.
    return phrase.split(/[,()]/).every((bout) => {
      const b = compter(bout);
      return b.autres < 2 || b.autres < b.connus;
    });
  });
}
