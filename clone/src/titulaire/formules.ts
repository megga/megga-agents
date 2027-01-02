// Le style du titulaire pour un texte qui part chez quelqu'un d'autre (lectures.ts, styleSeul) : une ouverture et une clôture n'y
// gardent que des formules connues, en français, en allemand, en italien et en anglais. Un mot absent d'ici peut être un nom : la
// lecture s'arrête devant lui. Ces listes ne servent qu'ici ; le masque de la passerelle a les siennes (VALEURS_FIXES).
// Écrites sans accents et en minuscules (plier) ; aucune n'est un prénom connu (workflow-style.test.ts le vérifie).

import { enForme } from "../../commun/formes-unicode";
import { ENTRE_TRAITS, prenomClair, prenomConnu, sansAccents } from "./extraction";

const liste = (t: string): ReadonlySet<string> => new Set(t.split(/[,\n]/).map((x) => x.trim()).filter(Boolean));

/** Ce qui salue ; seulement en tête. */
export const BONJOURS = liste(`
bonjour, bonjour a nouveau, rebonjour, bonsoir, salut, coucou, hello, hey, hi, good morning, good afternoon, good evening, greetings
hallo, hoi, moin, servus, salu, sali, guten tag, guten morgen, guten abend, guete tag, gruezi, gruss gott
ciao, salve, buongiorno, buon giorno, buonasera, buona sera, buon pomeriggio`);

/** Ce qui annonce la personne à qui l'on écrit (« Cher Marc » donne « Cher »). */
export const ADJECTIFS = liste(`
cher, chere, chers, cheres, mon cher, ma chere, mes chers, mes cheres, tres cher, tres chere, tres chers, tres cheres, bien cher, bien chere
dear, my dear, liebe, lieber, liebes, sehr geehrte, sehr geehrter, geehrte, geehrter, werte, werter
caro, cara, cari, care, gentile, gentili, gentilissimo, gentilissima, gentilissimi, egregio, egregia, egregi, spettabile, spett.le`);

/** À qui l'on écrit, sans le nommer. */
export const DESTINATAIRES = liste(`
madame, monsieur, mesdames, messieurs, mademoiselle, mme, mlle, m, docteur, maitre, professeur, tous, toutes, a tous, a toutes
a toutes et a tous, a tous et a toutes, tout le monde, equipe, l'equipe, toute l'equipe, a l'equipe, a toute l'equipe
collegue, collegues, client, clients, cliente, clientes, partenaires, confrere, confreres, amis, amies
prenom, le prenom, puis le prenom, suivi du prenom, prenom nom, nom de famille
sir, sirs, madam, mr, mrs, ms, miss, ladies, gentlemen, all, everyone, everybody, team, there, folks, colleague, colleagues, friends, both
first name, last name
zame, zamme, zaeme, frau, herr, herr doktor, frau doktor, herr professor, frau professor, damen, herren, zusammen, miteinander, mitenand, alle, allerseits
kollege, kollegin, kollegen, kolleginnen, herr kollege, frau kollegin, kunden, kundinnen, freunde, vorname, nachname
signora, signor, signore, signori, signorina, dottore, dottoressa, dottor, avvocato, professore, professoressa, sig, sig.ra, dott, dott.ssa
tutti, tutte, a tutti, a tutte, colleghi, clienti, cliente, amici, nome, cognome`);

/** Ce qui prend congé. */
export const CLOTURES = liste(`
cordialement, bien cordialement, tres cordialement, cordialement votre, cordiales salutations, meilleures salutations, sinceres salutations
mes cordiales salutations, mes meilleures salutations, avec mes cordiales salutations, avec mes meilleures salutations
avec mes sinceres salutations, avec toute ma consideration, avec mes salutations les meilleures, avec mes remerciements, recevez mes meilleures salutations
salutations, salutations cordiales, salutations distinguees, salutations les meilleures, meilleurs messages, meilleures pensees
veuillez agreer mes salutations distinguees, veuillez agreer mes meilleures salutations
bien a vous, bien a toi, tout a vous, sincerement, bien sincerement, sincerement votre, respectueusement, bien respectueusement
amicalement, bien amicalement, tres amicalement, amities, mes amities, toutes mes amities, affectueusement, tendrement
chaleureusement, bien chaleureusement, tres chaleureusement, cdlt, cdt, cordt
bises, bise, la bise, grosses bises, bisous, gros bisous, bisou, biz, je t'embrasse, je vous embrasse
merci, merci beaucoup, un grand merci, mille mercis, merci d'avance, merci par avance, merci encore, merci a vous, merci a toi, merci a tous
en vous remerciant, en vous remerciant d'avance, en te remerciant, en te remerciant d'avance
a bientot, a tres bientot, a vite, a tres vite, a demain, a plus, a plus tard, a tout a l'heure, a tout de suite, a tout bientot
a la semaine prochaine, au revoir, au plaisir, au plaisir de vous lire, au plaisir de te lire, au plaisir de vous voir
au plaisir de vous revoir, au plaisir de te voir, au plaisir de te revoir, au plaisir d'echanger
dans l'attente de vous lire, dans l'attente de votre reponse, dans l'attente de votre retour, dans l'attente de ta reponse
dans l'attente de ton retour, en attendant votre reponse, en attendant votre retour, a votre disposition, a ta disposition
je reste a votre disposition, je reste a ta disposition, je reste a disposition, reste a votre disposition, restant a votre disposition
bonne journee, une bonne journee, tres bonne journee, belle journee, une belle journee, tres belle journee, excellente journee
bonne fin de journee, belle fin de journee, bonne soiree, belle soiree, bonne semaine, belle semaine, bonne fin de semaine
bon week-end, bon weekend, beau week-end, beau weekend, bonne reception, bonne lecture, bonne continuation, bonnes fetes
en vous souhaitant une bonne journee, en vous souhaitant une belle journee, prenez soin de vous, prends soin de toi
freundliche grusse, mit freundlichen grussen, mit freundlichem gruss, freundlicher gruss, freundlichen gruss, beste grusse
mit besten grussen, bester gruss, besten gruss, liebe grusse, ganz liebe grusse, mit lieben grussen, lieber gruss, lieben gruss
viele grusse, viele liebe grusse, herzliche grusse, mit herzlichen grussen, herzlicher gruss, herzlichen gruss, schone grusse
schonen gruss, sonnige grusse, kollegiale grusse, grusse, gruss, hochachtungsvoll, herzlich, herzlichst, lg, mfg, vg
vielen dank, besten dank, herzlichen dank, danke, danke dir, danke ihnen, danke vielmals, merci vielmal, danke im voraus
vielen dank im voraus, besten dank im voraus, bis bald, bis dann, bis morgen, bis spater, alles gute, alles liebe, tschuss
schonen tag, einen schonen tag, schonen tag noch, schonen abend, einen schonen abend, schones wochenende, ein schones wochenende
schone woche, auf wiedersehen, auf wiederhoren
cordiali saluti, distinti saluti, cari saluti, tanti saluti, tanti cari saluti, migliori saluti, i migliori saluti
con i migliori saluti, un cordiale saluto, un caro saluto, un saluto, saluti, cordialmente, grazie, grazie mille, molte grazie
tante grazie, grazie in anticipo, la ringrazio, vi ringrazio, ti ringrazio, a presto, buona giornata, una buona giornata
buona serata, buon lavoro, buon fine settimana, buon weekend, un abbraccio, baci, resto a disposizione, rimango a disposizione, ciao
kind regards, kindest regards, best regards, warm regards, warmest regards, with kind regards, with best regards, regards
best wishes, with best wishes, all the best, best, yours sincerely, sincerely yours, sincerely, yours faithfully, yours truly
many thanks, thanks, thanks again, thanks a lot, thanks so much, thanks in advance, thank you, thank you very much, thank you again
thank you in advance, with thanks, cheers, take care, talk soon, speak soon, see you, see you soon, lots of love
have a nice day, have a good day, have a great day, have a good weekend, have a great weekend
looking forward to hearing from you, looking forward to your reply`);

const LIENS = liste("et, ou, und, oder, e, ed, o, and, or");
/** Le nombre de mots de la plus longue formule. */
const MOTS_MAX = Math.max(...[BONJOURS, ADJECTIFS, DESTINATAIRES, CLOTURES].flatMap((l) => [...l].map((x) => x.split(" ").length)));

/** Un mot tel que les listes l'écrivent : « Grüße, » donne « grusse », « Gruesse » aussi. */
const plier = (mot: string) =>
  sansAccents(mot).toLowerCase().replace(/ß/g, "ss").replace(/œ/g, "oe").replace(/[‘’ʼ]/g, "'").replace(/gruess/g, "gruss").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");

/**
 * Le début d'une ouverture ou d'une clôture, tant qu'il n'y a que des formules connues : « Salut Marc » donne « Salut »,
 * « Cordialement, Camille, 079 123 45 67 » donne « Cordialement » ; vide si la première n'en est pas une. Passé le premier mot,
 * une majuscule peut ouvrir un nom qui est aussi une formule (« Cordialement, Best ») : il y faut un destinataire (« Bonjour
 * Madame, Monsieur »), ou dans une clôture une formule de plusieurs mots ou un adverbe, sans virgule devant elle.
 */
export function formules(valeur: string, ouverture: boolean): string {
  const mots = [...valeur.matchAll(/[,;|/]|[^\s,;|/]+/g)].map((x) => ({ lu: x[0], plie: plier(x[0]), fin: x.index + x[0].length }));
  let fin = 0;
  let coupure = false; // une virgule, une barre ou un tiret depuis la dernière formule
  let lien = false; // « et », « ou »
  let nomme = false; // un destinataire vient d'être dit : le mot suivant serait son nom
  for (let i = 0; i < mots.length; ) {
    const { lu, plie } = mots[i];
    if (!plie) {
      if (/^[,;|/\p{Pd}]+$/u.test(lu)) [coupure, lien, nomme] = [true, false, false];
      else if (fin && !coupure && /^[!?.…»”"\p{Extended_Pictographic}\p{Emoji_Modifier}\u200d\ufe0f]+$/u.test(lu)) fin = mots[i].fin;
      i++;
      continue;
    }
    if (fin && !lien && LIENS.has(plie)) {
      lien = true;
      i++;
      continue;
    }
    const majuscule = fin > 0 && /^[^\p{L}]*\p{Lu}/u.test(lu);
    const permise = (f: string, n: number): boolean => {
      if (!ouverture) return CLOTURES.has(f) && !(majuscule && (coupure || (n === 1 && !/(?:ment|mente|ly)$/.test(f))));
      if (DESTINATAIRES.has(f)) return !nomme || lien;
      if (majuscule || nomme) return false;
      return BONJOURS.has(f) || (ADJECTIFS.has(f) && !!mots[i + n]?.plie); // « Caro » seul est un prénom abrégé
    };
    let n = Math.min(MOTS_MAX, mots.length - i);
    while (n > 0 && !permise(mots.slice(i, i + n).map((x) => x.plie).join(" "), n)) n--;
    if (!n) break;
    nomme = ouverture && DESTINATAIRES.has(mots.slice(i, i + n).map((x) => x.plie).join(" "));
    [coupure, lien] = [false, false];
    i += n;
    fin = mots[i - 1].fin;
  }
  return valeur.slice(0, fin).trim();
}

/** Un prénom connu y est-il écrit ? Un prénom qui est aussi un mot (« claire »), seulement avec sa majuscule. */
export const ditUnPrenom = (t: string): boolean => (sansAccents(t).match(/\p{L}+/gu) ?? []).some((x) => (/^\p{Lu}/u.test(x) ? prenomConnu(x) : prenomClair(x)));

/** Un texte tel qu'on le juge : sans signe invisible, ses lettres et ses chiffres sous leur forme courante (« Ⓡ », « ４ », « ʼ »). */
export const aJuger = (t: string): string => enForme(t, "NFKC").replace(/\p{Default_Ignorable_Code_Point}/gu, "").replace(/ʼ/g, "'");

/** Des mots à majuscule d'un ton ou d'une longueur qui ne sont pas des noms, où qu'ils soient (« per Du », « kurze Sätze »). */
const MOTS_DU_TON = liste("du, sie, ihr, tu, vous, lei, you, form, ton, satz, satze, satzen, worter, wortern, worte, zeile, zeilen, absatz, absatze, emoji, emojis");
/** Ceux qui n'ont une majuscule qu'en tête d'un morceau (« Direct, poli ») ; ailleurs, le même mot peut être un nom. */
const TETES_DU_TON = liste(`
tres, plutot, assez, toujours, un, une, semi, mi, direct, directe, poli, polie, formel, formelle, informel, informelle, neutre, cordial, cordiale
chaleureux, chaleureuse, professionnel, professionnelle, simple, amical, amicale, familier, familiere, sobre, concis, concise, bref, breve, precis, precise
decontracte, decontractee, courtois, courtoise, respectueux, respectueuse, enjoue, enjouee, detendu, detendue, clair, factuel, factuelle, bienveillant
bienveillante, tutoie, tutoiement, vouvoie, vouvoiement, sehr, eher, direkt, hoflich, formell, informell, neutral, herzlich, freundlich, professionell, sachlich
locker, knapp, molto, diretto, diretta, cortese, formale, informale, neutro, amichevole, professionale, very, polite, formal, informal, warm, friendly, professional, casual, concise`);
/** Les mêmes, pour une longueur. Beaucoup sont aussi des noms de famille (« Lang », « Court ») : jamais dans un ton. */
const TETES_DE_LONGUEUR = liste(`
tres, plutot, assez, un, une, deux, trois, quelques, environ, entre, moins, maximum, phrases, lignes, mots, paragraphes, messages, court, courte, courts, courtes, bref, breve
moyen, moyenne, moyens, moyennes, long, longue, longs, longues, sehr, eher, kurz, kurze, mittel, lang, lange, ein, eine, zwei, drei, unter, hochstens
corto, corta, breve, medio, media, lungo, lunga, poche, due, tre, very, short, medium, few, two, three`);
/** Une lettre d'une autre écriture : aucune liste d'ici ne dirait si c'est un nom. */
export const AUTRE_ECRITURE = /(?!\p{Script=Latin})\p{L}/u;
/** Un mot à majuscule, où qu'il soit dans la valeur, qui n'est pas un mot du ton : il peut être un nom. */
const motInconnu = (valeur: string, tetes: ReadonlySet<string>) =>
  [...valeur.matchAll(/(?<!\p{L})\p{Lu}[\p{L}-]*/gu)].some((x) => {
    const enTete = /(?:^|[,;:/|])\s*$/.test(valeur.slice(0, x.index));
    return !plier(x[0]).split("-").every((y) => MOTS_DU_TON.has(y) || (enTete && tetes.has(y)));
  });

/**
 * Une description de style pour un texte qui part chez quelqu'un d'autre, sans aucun nom : une ouverture et une clôture gardent
 * leurs formules connues ; un autre trait (ton, longueur) s'arrête devant le premier morceau qui nomme quelqu'un ou porte une donnée.
 */
export const styleSansNoms = (description: string, nomme: (texte: string) => boolean): string =>
  description
    .split(ENTRE_TRAITS)
    .flatMap((trait) => {
      const [, cle, valeur] = /^\s*(ouverture|cl[oô]ture)\s*:(.*)$/isu.exec(trait) ?? [];
      if (cle) {
        const garde = formules(valeur, cle.toLowerCase() === "ouverture");
        // « Vielen Dank » a l'air d'un nom pour la passerelle : écrit « Vielen dank », il ne part pas sous un jeton.
        const dite = [garde, garde.slice(0, 1) + garde.slice(1).toLowerCase()].find((x) => x && !nomme(x));
        return dite ? [`${cle}: ${dite}`] : [];
      }
      const dits = trait.split(/\s*,\s*/);
      const tetes = /^\s*longueur\s*:/iu.test(trait) ? TETES_DE_LONGUEUR : TETES_DU_TON;
      const n = dits.map(aJuger).findIndex((t, i) => nomme(t) || AUTRE_ECRITURE.test(t) || motInconnu((i ? t : t.replace(/^\s*\p{L}+\s*:/u, "")).trim(), tetes));
      return n < 0 ? [trait] : n > 0 ? [dits.slice(0, n).join(", ")] : [];
    })
    .join(", ");
