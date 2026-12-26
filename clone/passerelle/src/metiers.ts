// Les métiers écrits avec des majuscules (« Agent Immobilier », « Wedding Photographer »), pour la partie variable du Portrait de
// l'onboarding seulement (RequeteModele.portrait). Le sas prend deux mots à majuscule à la suite pour un nom de personne : le
// modèle ne recevait plus le métier du titulaire, ni la langue demandée dans une correction (« In English »).
//
// Une liste fermée, écrite à la main, en français, en anglais, en allemand et en italien. Ce qu'elle reconnaît s'ajoute aux
// valeurs fixes du sas (pseudonymes.ts, `fixes`), qui garde ses règles : une valeur connue, une forme juridique, un nom après un
// titre, ou un métier collé à d'autres mots à majuscule (« Coach Sportif Julie Martin ») restent masqués.
//
// La règle de la liste de mots : jamais un prénom ni un nom de famille courant dans l'une des quatre langues, même sans son
// accent (Boulanger, Courtier, Baker, Law, Art, Brand, Koch, Maler, Guida, Libero). Un métier usuel qui en porte un va dans
// EXPRESSIONS, reconnu entier seulement : « Boulanger Pâtissier » l'est, « Boulanger Immobilier » (une agence) non.

import { enForme } from "../../commun/formes-unicode";

/** Un mot dans sa forme de comparaison : sans casse ni accents. */
const cle = (m: string): string => enForme(m, "NFD").replace(/\p{M}/gu, "").replace(/’/g, "'").replace(/ß/g, "ss").toLowerCase();
/** Une expression, un trait d'union y valant une espace (« Expert-Comptable »). */
const cleEntiere = (e: string): string => cle(e).replaceAll("-", " ");

const mots = (...l: string[]): Set<string> => new Set(l.join(" ").split(/\s+/).filter(Boolean).map(cle));

/** Les noms de métier et de lieu de travail : un métier en porte au moins un. */
const NOYAUX = mots(
  // fr
  `agent agente agents agentes agence agences cabinet studio studios atelier boutique salon restaurant hôtel institut entreprise
  société commerce garage école galerie assistant assistante secrétaire gestionnaire comptable conseiller conseillère consultant
  consultante coach coachs coache formateur formatrice photographe photographes vidéaste graphiste illustrateur illustratrice designer
  webdesigner webmaster développeur développeuse rédacteur rédactrice traducteur traductrice interprète journaliste blogueur blogueuse
  influenceur influenceuse créateur créatrice concepteur conceptrice décorateur décoratrice architecte paysagiste styliste modéliste
  maquilleur maquilleuse coiffeur coiffeuse esthéticien esthéticienne masseur masseuse fleuriste traiteur restaurateur restauratrice
  chocolatier chocolatière caviste barista chef cheffe bijoutier bijoutière joaillier joaillière ébéniste carreleur chauffagiste
  électricien électricienne mécanicien mécanicienne garagiste ingénieur ingénieure technicien technicienne géomètre diagnostiqueur
  analyste directeur directrice responsable gérant gérante chargé chargée entrepreneur entrepreneure entrepreneuse artisan artisane
  artiste musicien musicienne comédien comédienne auteur autrice animateur animatrice organisateur organisatrice éducateur éducatrice
  professeur professeure enseignant enseignante moniteur monitrice monteur monteuse entraîneur entraîneuse instructeur instructrice
  négociateur négociatrice mandataire promoteur promotrice vendeur vendeuse commercial commerciale expert experte représentant
  représentante accompagnateur accompagnatrice administrateur administratrice agriculteur agricultrice viticulteur viticultrice
  apiculteur apicultrice éleveur éleveuse toiletteur toiletteuse transporteur déménageur chauffeur livreur livreuse concierge
  naturopathe`,
  // en
  `agency agencies broker realtor photographer photographers videographer filmmaker planner organizer organiser developer advisor
  adviser accountant bookkeeper copywriter writer editor translator interpreter teacher tutor instructor trainer stylist hairdresser
  beautician esthetician aesthetician florist caterer bartender electrician plumber handyman landscaper contractor builder architect
  surveyor engineer technician secretary receptionist manager director owner founder freelancer strategist marketer analyst specialist
  coordinator administrator representative recruiter artist musician producer illustrator animator blogger influencer creator
  decorator operator cleaner groomer firm office shop store company bakery gallery`,
  // de
  `makler maklerin immobilienmakler immobilienmaklerin versicherungsmakler versicherungsmaklerin berater beraterin unternehmensberater
  unternehmensberaterin finanzberater finanzberaterin ernährungsberater ernährungsberaterin steuerberater steuerberaterin fotograf
  fotografin hochzeitsfotograf hochzeitsfotografin videograf videografin grafiker grafikerin grafikdesigner grafikdesignerin
  designerin webdesignerin mediendesigner mediendesignerin entwickler entwicklerin webentwickler webentwicklerin softwareentwickler
  softwareentwicklerin programmierer programmiererin texter texterin autor autorin journalist journalistin redakteur redakteurin
  übersetzer übersetzerin dolmetscher dolmetscherin trainerin dozent dozentin buchhalter buchhalterin sekretär sekretärin assistentin
  hausverwalter hausverwalterin geschäftsführer geschäftsführerin inhaber inhaberin unternehmer unternehmerin gründerin architektin
  innenarchitekt innenarchitektin ingenieurin techniker technikerin elektriker elektrikerin installateur friseur friseurin kosmetiker
  kosmetikerin masseurin visagist visagistin stylistin floristin konditorin gastronom gastronomin reiseleiter reiseleiterin
  eventmanager eventmanagerin hochzeitsplaner hochzeitsplanerin planer planerin musiker musikerin künstlerin schauspieler
  schauspielerin moderator moderatorin vertreter vertreterin verkäufer verkäuferin managerin landwirt landwirtin agentur werbeagentur
  büro firma betrieb geschäft werkstatt fotostudio`,
  // it
  `agenti agenzia consulente fotografo fotografa videomaker grafico grafica sviluppatore sviluppatrice programmatore programmatrice
  traduttore traduttrice insegnante formatore istruttore istruttrice allenatore allenatrice organizzatore organizzatrice segretario
  segretaria assistente impiegato impiegata contabile ragioniere ragioniera commercialista architetto architetta arredatore
  arredatrice decoratore geometra ingegnere tecnico tecnica elettricista idraulico parrucchiere parrucchiera estetista truccatore
  truccatrice massaggiatore massaggiatrice fiorista ristoratore ristoratrice pizzaiolo pizzaiola pasticcere pasticcera falegname
  albergatore albergatrice artigiano artigiana artista musicista giornalista scrittore scrittrice imprenditore imprenditrice
  commerciante venditore venditrice rappresentante mediatore mediatrice promotore amministratore amministratrice titolare responsabile
  direttore direttrice gestore operatore operatrice educatore paesaggista stilista negozio ristorante azienda impresa laboratorio
  scuola società`,
);

/** Ce qui précise un métier : seuls, ces mots n'en font pas un (« Digital Community »). */
const COMPLEMENTS = mots(
  // fr
  `immobilier immobilière immobiliers immobilières sportif sportive sportifs sportives personnel personnelle professionnel
  professionnelle privé privée indépendant indépendante indépendants freelance libéral libérale digital digitale numérique marketing
  communication événementiel événementielle culinaire artistique touristique administratif administrative financier financière
  patrimonial patrimoniale assurance assurances d'assurance d'assurances bancaire littéraire technique informatique web mode beauté
  bien-être nutrition fitness yoga pilates danse musique mariage mariages événement événements d'événements portrait photo
  photographie vidéo audio podcast animalier animalière canin canine équestre automobile auto micro bâtiment construction rénovation
  nettoyage d'entretien d'affaires d'entreprise d'entreprises paysager paysagère intérieur intérieurs d'intérieur d'intérieurs
  décoration projet projets voyage voyages image social sociale sociaux média médias réseaux contenu contenus vente ventes location
  gestion patrimoine stratégie formation traduction restauration publicitaire ambulant ambulante taxi`,
  // en
  `real-estate estate community wedding weddings event events graphic interior fashion product business life career executive personal
  professional private sports sport wellness mindset leadership strategy independent certified licensed virtual financial insurance
  mortgage travel property project content creative software app apps mobile frontend backend data retail food catering makeup make-up
  beauty pet dog landscape cleaning account traffic growth investment tax technical pastry tattoo lifestyle photography design
  architecture advertising online music language customer service`,
  // de
  `selbstständig selbstständige selbstständiger selbständig selbständige selbständiger freiberufliche freiberuflicher freischaffende
  freischaffender freie mobiler digitaler unabhängige unabhängiger zertifizierte zertifizierter geprüfte geprüfter kaufmännische
  kaufmännischer persönliche persönlicher immobilien versicherung versicherungen finanzen hochzeit hochzeiten hochzeits reise werbung
  unternehmen ernährung karriere grafik foto fotografie vertrieb projekt projekte verkauf kommunikation`,
  // it
  `immobiliare immobiliari assicurativo assicurativa assicurazioni finanziario finanziaria commerciali sportivo sportiva turistico
  turistica pubblicitario pubblicitaria matrimonialista matrimoniale matrimonio matrimoni evento eventi commercio autonomo autonoma
  indipendente privato privata aziendale edile artistico artistica fiscale amministrativo amministrativa creativo creativa moda
  viaggio viaggi comunicazione informatico informatica olistico olistica cinofilo cinofila interni d'interni personale professionale
  contenuti vendite`,
);

/** Les mots qui en relient deux autres dans un métier (« Chef De Projet », « Agente Di Viaggio ») ; jamais au bord. */
const LIAISONS = mots("de du en et di und für and of for");

/** Des métiers entiers : un de leurs mots est aussi un nom de personne, ou aucun ne nomme un métier (« Web Design »). */
const EXPRESSIONS: ReadonlySet<string> = new Set(
  [
    // fr
    "Boulanger Pâtissier", "Boulangère Pâtissière", "Pâtissier Chocolatier", "Chef Pâtissier", "Cheffe Pâtissière", "Chef Cuisinier",
    "Cheffe Cuisinière", "Boucher Charcutier", "Charcutier Traiteur", "Sommelier Caviste", "Courtier Immobilier", "Courtière Immobilière",
    "Courtier En Assurance", "Courtière En Assurance", "Courtier En Assurances", "Courtière En Assurances", "Peintre Décorateur",
    "Peintre En Bâtiment", "Artiste Peintre", "Menuisier Ébéniste", "Menuisier Poseur", "Plombier Chauffagiste", "Maçon Carreleur",
    "Couvreur Zingueur", "Serrurier Métallier", "Coiffeur Barbier", "Couturière Retoucheuse", "Couturière Créatrice", "Horloger Bijoutier",
    "Jardinier Paysagiste", "Jardinière Paysagiste", "Hôtelier Restaurateur", "Marchand De Biens", "Marchande De Biens", "Guide Touristique",
    "Guide Conférencier", "Guide Conférencière", "Prothésiste Ongulaire", "Coach De Vie", "Femme De Ménage", "Garde D'enfants",
    "Artisan Boulanger", "Artisan Pâtissier", "Artisan Menuisier", "Artisan Plombier", "Artisan Peintre", "Artisan Maçon", "Boulanger Indépendant",
    "Menuisier Indépendant", "Plombier Indépendant", "Peintre Indépendant", "Courtier Indépendant", "Jardinier Indépendant",
    "Couturière Indépendante", "Marketing Digital", "Community Management", "Gestion Locative",
    // en
    "Law Firm", "Law Office", "Art Director", "Art Teacher", "Art Gallery", "Art Dealer", "Brand Manager", "Brand Designer", "Brand Strategist",
    "Brand Consultant", "Sales Manager", "Sales Director", "Sales Agent", "Sales Representative", "Sales Consultant", "Home Stager",
    "Home Organizer", "Hair Stylist", "Hair Salon", "Nail Artist", "Nail Technician", "Nail Salon", "Lash Artist", "Lash Technician",
    "Barber Shop", "Dog Walker", "Pet Sitter", "Tour Guide", "Tour Operator", "Key Account Manager", "Small Business Owner", "Dance Teacher",
    "Dance Instructor", "Dance Studio", "English Teacher", "French Teacher", "Garden Designer", "Coffee Shop", "Food Truck", "Taxi Driver",
    "House Painter", "Car Dealer", "Wedding Singer", "Bed And Breakfast", "General Contractor", "Certified Public Accountant", "Real Estate",
    "Digital Marketing", "Web Design", "Graphic Design", "Interior Design", "Event Planning", "Social Media", "Personal Training",
    // de
    "Freier Fotograf", "Freier Journalist", "Freier Autor", "Freier Texter", "Freier Architekt", "Freier Redakteur", "Freier Grafiker",
    "Freier Übersetzer", "Freier Berater", "Freier Mitarbeiter", "Freier Künstler", "Freischaffender Künstler", "Bildender Künstler",
    "Selbstständiger Schreiner", "Selbständiger Schreiner", "Selbstständiger Tischler", "Selbständiger Tischler", "Selbstständiger Maler", "Selbständiger Maler",
    "Selbstständiger Gärtner", "Selbständiger Gärtner",
    // it
    "Studio Legale", "Libero Professionista", "Libera Professionista", "Guida Turistica", "Cuoco Privato", "Perito Assicurativo",
    "Consulente Del Lavoro",
    // La langue demandée dans une correction, là où elle prend deux majuscules.
    ...["English", "French", "German", "Italian", "Spanish"].flatMap((l) => [`In ${l}`, `In ${l} Please`]),
    ...["Français", "Anglais", "Allemand", "Italien", "Espagnol"].map((l) => `En ${l}`),
    ...["Deutsch", "Englisch", "Französisch", "Italienisch", "Spanisch"].flatMap((l) => [`Auf ${l}`, `Auf ${l} Bitte`]),
    ...["Italiano", "Inglese", "Francese", "Tedesco", "Spagnolo"].map((l) => `In ${l}`),
    ...["Español", "Inglés", "Francés", "Alemán", "Italiano"].map((l) => `En ${l}`),
  ].map(cleEntiere),
);

/**
 * De deux à quatre mots, tous de la liste, dont un nom de métier ou de lieu de travail ; ou une expression entière. Un mot à
 * traits d'union se lit entier (« Bien-Être »), sinon morceau par morceau (« Auto-Entrepreneur »).
 */
function estMetier(suite: string): boolean {
  if (EXPRESSIONS.has(cleEntiere(suite))) return true;
  // « Real Estate » compte pour un mot : « Réal » est aussi un prénom.
  const l = cle(suite).replace("real estate", "real-estate").split(" ");
  if (l.length > 4) return false;
  const lus = l.flatMap((m) => (COMPLEMENTS.has(m) ? [m] : m.split("-")));
  if (LIAISONS.has(lus[0]) || LIAISONS.has(lus.at(-1)!)) return false;
  return lus.some((m) => NOYAUX.has(m)) && lus.every((m) => NOYAUX.has(m) || COMPLEMENTS.has(m) || LIAISONS.has(m));
}

/** Un mot à majuscule, comme le sas le lit (pseudonymes.ts, MOT_PROPRE). Une suite lue autrement que par lui reste masquée. */
const MOT = "\\p{Lu}[\\p{Ll}'’]+(?:-\\p{Lu}?[\\p{Ll}'’]+){0,8}";
const SUITE = new RegExp(`(?<![\\p{L}\\p{N}])${MOT}(?: ${MOT})+`, "gu");

/**
 * Les suites de mots à majuscule d'un texte, chacune sur une ligne, reconnues comme un métier ou une langue demandée : telles que
 * le texte les écrit, leurs accents réunis, comme le sas les compare. Une suite entière ou rien : jamais un métier pris dans une
 * suite plus longue.
 */
export function suitesDeMetier(texte: string): Set<string> {
  return new Set((enForme(texte, "NFC").match(SUITE) ?? []).filter(estMetier));
}
