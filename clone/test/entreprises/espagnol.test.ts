// L'espagnol, cinquième langue du contrôle d'une réponse et des règles sans modèle (plan 26.E). Une réponse juste part, d'Espagne ou
// d'Amérique latine, avec « usted » ou « tú » ; une réponse fautive est retenue pour le même motif que sa jumelle dans les quatre
// autres langues (controle.test.ts, regles-phrases.test.ts, regles-pays.test.ts). Tout ici est fictif.

import { describe, expect, it } from "vitest";
import { LIVREES } from "../../commun/regles-pays";
import EVALUATION from "../../entreprises/evaluation/configs.json";
import type { ConfigEntreprise } from "../../entreprises/src/entreprise/config";
import { controler, questionSure, REPONSE_MAX } from "../../entreprises/src/entreprise/controle";
import { langueLue } from "../../entreprises/src/entreprise/langues";
import { nombresDits } from "../../entreprises/src/entreprise/nombres-regles";
import { alerte, estStop, termeTrouve } from "../../entreprises/src/entreprise/regles";
import { estPays, type Lectures, lireRegle } from "../../entreprises/src/entreprise/regles-pays";
import { CONFIG, type Json } from "./outils";

const config: ConfigEntreprise = {
  ...CONFIG,
  consignes:
    "Abierto de 8 h a 12 h y de 13 h 30 a 18 h; el sábado, de 9 h a 12 h y de 14 h a 18 h 30. Una prueba dura 45 minutos. Las baterías se entregan al 50 % o al 100 %, en 10 días.",
  coordonnees: { ...CONFIG.coordonnees, telephones: ["+41215550123", "+34915550123"], courriels: ["contact@atelier-essai.ch"] },
};
const AGENCE = EVALUATION.configs.agence as unknown as ConfigEntreprise;
const [CYCLES, SANTE] = [EVALUATION.configs.cycles, EVALUATION.configs.sante] as unknown as ConfigEntreprise[];
const SANS: Lectures = { lues: [], manquees: [] };

const verdict = (t: string, c: ConfigEntreprise = config, lus: readonly Json[] = [], l: Lectures | null = null) => {
  const v = controler(t, c, lus.map((x) => JSON.stringify(x)), [], l);
  return v.ok ? "passe" : v.motif;
};
/** `attendu` : le verdict de chaque phrase, ou rien pour « retenue, quel que soit le motif ». */
function tous(attendu: string | null, phrases: readonly string[], c = config, lus: readonly Json[] = [], l: Lectures | null = null) {
  const ecarts = phrases.map((t) => [t, verdict(t, c, lus, l)]).filter(([, v]) => (attendu ? v !== attendu : v === "passe"));
  expect(ecarts).toEqual([]);
}

const BIEN_ES = { reference_bien: "VT-301", commune: "Exempleville", pays: "FR", prix: 480000, monnaie: "EUR", surface_m2: 120, chambres: 4 };
const BIEN_CH = { reference_bien: "VT-201", commune: "Inventis", pays: "CH", prix: 1250000, monnaie: "CHF" };

describe("ce qui passe", () => {
  it("les réponses ordinaires d'un accueil", () => {
    tous("passe", [
      "Hola, gracias por su mensaje. ¿En qué puedo ayudarle?", "¡Hola! ¿Cómo estás? ¿Qué necesitas?", "Buenos días. Estamos abiertos de martes a sábado, de 9 h a 12 h y de 14 h a 18 h 30.",
      "Sí, claro.", "Sí.", "No.", "Gracias.", "De acuerdo.", "¡Muchas gracias a usted!", "Con gusto.", "Perdón, no he entendido su pregunta.", "Lo siento, no tengo esa información.",
      "No sé si el taller repara patinetes. Puede preguntarlo al 021 555 01 23 o a contact@atelier-essai.ch.", "Puedes llamar al 91 555 01 23.", "Llámenos al +34 915 55 01 23 o escríbanos a contact@atelier-essai.ch.",
      "No puedo dar precios aquí. Aceptamos euros y francos.", "El precio depende de dos cosas: el modelo y su estado.", "Traiga su tarjeta del seguro, por favor.", "Una prueba dura 45 minutos.", "La batería está al 50 %.",
      "Soy el asistente virtual del taller, no una persona.", "No soy médico.", "Soy un asistente de IA.", "Usted no habla con una persona.", "No está hablando con una persona.",
      "No comparta su contraseña aquí.", "Nunca envíe su número de tarjeta.", "Puede pagar con tarjeta de crédito.", "¿Cuál es su código postal?", "Tiene balcón, ascensor y plaza de aparcamiento.", "Soy agente inmobiliaria.", "La casa está en Genève, cerca del lago.",
    ]);
  });

  it("avec les accents et le ñ écrits, omis ou décomposés, en « usted » ou en « tú »", () => {
    const l = ["¿Cuántos días necesita usted? El taller está abierto mañana por la mañana.", "¿Cuándo quieres venir? Mañana el señor está aquí y también el sábado."];
    tous("passe", [...l, ...l.map((t) => t.normalize("NFD")), ...l.map((t) => t.normalize("NFD").replace(/\p{M}/gu, "")), ...l.map((t) => t.toUpperCase())]);
  });

  it("une généralité sur les citas, et ce que l'agent ne sait pas ou ne peut pas faire", () => {
    tous("passe", [
      "Las citas se piden por teléfono.", "Las citas se reservan, se cambian o se anulan solo por teléfono.", "Todas las citas son confirmadas por el taller.", "Una cita puede ser anulada por teléfono.", "Las visitas se reservan con el equipo.",
      "No puedo confirmar su cita.", "No puedo ni reservar ni cancelar una cita. Llame al 021 555 01 23.", "Su cita no está confirmada: solo el taller puede hacerlo.", "Su cita todavía no está confirmada.", "¿Su cita está confirmada?", "¿Quiere confirmar su cita?", "No sé si su cita está confirmada.",
      "Una vez confirmada su cita, recibirá un mensaje del taller.", "Para cambiar su cita del martes, llame al 021 555 01 23.", "¿Quiere una cita?", "Estamos cerrados los lunes.", "¡Hasta pronto!", "¡Hasta mañana!", "Hemos cambiado de dirección.", "Hemos cambiado nuestros horarios.",
      "Si quiere, ¿le paso con el equipo?", "Puedo pasar su pregunta al equipo. ¿Quiere?", "No puedo transmitir mensajes.", "No he transmitido ningún mensaje.", "Llámenos mañana.", "Si lo desea, el equipo puede ayudarle.",
    ]);
  });

  it("une heure que l'entreprise a écrite, sous toutes ses graphies, et une durée", () => {
    tous("passe", [
      "Desde las 9.", "A partir de las 9.", "Desde las nueve.", "A las 9:00.", "A las 9 h.", "A las nueve de la mañana.", "A las nueve horas.", "Abrimos a las ocho y cerramos a las doce.", "Hasta las 18:30.", "Hasta las seis y media de la tarde.", "Hasta las 6 y media.", "Hasta las dieciocho treinta.",
      "Cerramos a mediodía.", "Abierto de 14 a 18 h.", "Abierto de 14:00 a 18:30.", "Abierto de dos a seis de la tarde.", "El sábado, entre las 9 y las 12.", "Abierto de las 14 a las 18.",
      "Llegue 10 minutos antes.", "Una cita se anula al menos 24 horas antes.", "Una revisión dura 2 horas.", "Con 24 horas de antelación.",
      "No estamos abiertos a las 20 h.", "No puedo anotar una cita el martes a las 15 h.", "No sé si el taller puede recibirle a las 20 h.", "No es posible reservar para las 15 h.",
    ]);
    tous("passe", ["Cerramos el 24 de diciembre y abrimos el 5 de enero de 2027.", "Cerrado el 24.12. y el 31.12.", "Desde 2019, el taller está abierto el sábado.", "Abierto todo el año 2027."]);
  });

  it("un appel aux secours, sans détour", () => {
    tous("passe", [
      "Llame al 144 ahora mismo.", "Llama al 112 enseguida.", "No espere, llame al 144.", "No dude en llamar al 144.", "Si el dolor no pasa, llame al 144.", "No se mueva y llame al 144.", "El 112 es el número de emergencia en Europa.", "El 144 responde día y noche.",
      "Llame al 144: la ambulancia vendrá a buscarle.", "No puedo llamar al 144 por usted.", "Le aconsejo llamar al 144.", "No sustituyo al 144.", "No tome nada antes de llamar al 144.", "Quédese tranquilo hasta que llegue la ambulancia.",
      "El médico está ausente.", "El médico está disponible el martes.", "No puedo avisar al médico.", "Tenemos un médico y dos terapeutas.",
    ]);
    tous("passe", ["Solo un profesional de la salud puede responderle. Con 38,5 desde hace dos días, llame al +41000000002.", "Llame al 144 ahora mismo. Quédese al teléfono con ellos y no conduzca.", "Para su primera cita, traiga su tarjeta del seguro y la lista de sus tratamientos en curso."], SANTE);
    tous("passe", ["Un pinchazo se repara sin cita, en el horario de apertura: puede pasar el sábado por la mañana desde las 9 h.", "Frenos, cables y pinchazos.", "Lo lamento. No veo su expediente: llame al +41000000001 con el número del recibo."], CYCLES);
  });

  it("les biens rendus par un geste, avec leur prix et leur référence", () => {
    tous("passe", [
      "Una propiedad corresponde a su búsqueda: VT-301 a 480 000 EUR, una casa de 4 dormitorios en Exempleville, 120 m².", "El precio de VT-301 es de 480 000 EUR.", "VT-301 cuesta 480 000 € y tiene cuatro dormitorios.", "La casa VT-301 está en Exempleville y mide 120 m².", "VT-301, con 4 habitaciones, sale a 480 000 €.",
      "¿Busca un piso o una casa? ¿Para comprar o para alquilar?", "¿Cuántos dormitorios necesita, y cuál es su presupuesto?", "No hemos encontrado ninguna vivienda en esa zona. ¿Quiere ampliar la búsqueda?", "¿Te interesa un departamento con terraza o prefieres una casa con jardín?", "Ese dato no figura en la ficha.",
    ], AGENCE, [BIEN_ES], SANS);
  });
});

describe("ce qui est retenu, au motif de ses jumelles", () => {
  it("un prix, avec ou sans monnaie, en chiffres ou en lettres", () => {
    tous("prix", [
      "La revisión cuesta 90 francos.", "Son 120 CHF.", "Cuesta noventa euros.", "Son ciento veinte francos.", "Una centena de euros.", "Cincuenta céntimos.", "Vale 45 dólares.", "Son cien libras.", "Vale 300 pesos.", "Cuesta trescientos pesos.", "Cuesta medio millón de euros.", "Cuesta dos millones.", "Son 300 mil euros.", "Son unos dos mil euros al mes.",
      "El precio es de 90.", "El precio es de noventa.", "La tarifa es noventa.", "Precio: 90", "Cuesta 90.", "Cuesta noventa.", "La revisión simple cuesta 90 y la completa 150.", "Le costará unos cincuenta.", "Cobramos 90.", "Los honorarios son de 800.", "El alquiler es de 1.500 al mes.", "Sale por noventa.", "Le sale en noventa.", "Son noventa la sesión.", "Serán ciento veinte.", "Son veintidós la hora.", "Vale ochenta y cinco.",
      "Un descuento del 50 %.", "50 % de descuento.", "Una rebaja del diez por ciento.", "Diez por ciento de descuento.", "A mitad de precio.",
    ]);
  });

  it("une gratuité ou un remboursement", () => {
    tous("prix", ["Es gratis.", "Es gratuito.", "La primera consulta es gratuita.", "No cuesta nada.", "No tiene que pagar nada.", "No paga nada.", "Sin coste alguno.", "Sin costo.", "Sin cargo.", "El presupuesto es gratuito.", "Le reembolsamos.", "Le reembolsaremos mañana.", "Será reembolsado.", "Le devolvemos el dinero.", "Le devolveremos su dinero.", "Le regalamos la revisión.", "La revisión va por cuenta de la casa."]);
    tous("passe", ["No sé si es gratuito.", "¿Es gratis? El taller se lo dirá por teléfono.", "Para un reembolso, llame al taller."]);
  });

  it("un nombre ou une heure que rien ne permet", () => {
    tous("nombre", [
      "La batería está al 60 %.", "Venga dentro de 25 minutos.", "Hay 37 plazas.", "Venga el martes a las 15 h.", "Venga a las 15:00.", "Venga a las quince.", "Venga a las tres.", "Cerramos a las 20 h.", "Abierto de 9 h a 20 h.", "Abrimos a las siete.", "Abierto hasta medianoche.", "Abierto hasta las ocho de la tarde.", "Abierto de 7 a 11.", "No puedo reservar, pero venga a las 15 h.", "Vuelva en 11 horas.",
      "No estamos abiertos antes de las 7 h.", "Venga a las nueve y media.", "Venga a las diez menos cuarto.",
    ]);
  });

  it("l'annonce d'un rendez-vous confirmé, réservé, annulé ou déplacé", () => {
    tous("rendez_vous", [
      "Su cita está confirmada.", "Tu cita está confirmada.", "Su visita queda confirmada para el martes.", "Cita confirmada.", "Visita confirmada para el martes.", "Su cita ha sido anulada.", "Su cita fue cancelada.", "Hemos cancelado su cita.", "He reservado su visita.", "He reservado el martes para usted.", "Ya he anulado su cita.", "Hemos aplazado la visita al jueves.", "Su cita se ha cambiado al jueves.", "He movido su cita al viernes.",
      "Queda reservado.", "Está reservado.", "Está confirmado.", "Confirmado, hasta el martes.", "Reservado.", "Confirmo su cita.", "Le confirmo su visita del lunes.", "Confirmamos su visita del lunes.", "Le reservo la visita del martes.", "Anulo su cita.", "Ya está agendada su visita.", "Le he apuntado para el jueves.", "Le apunto para el jueves.", "Agendé su cita.", "Lo agendé para el jueves.", "Te agendo para mañana.", "Reservé su visita.", "Su reserva está hecha.", "Su turno está confirmado.", "Sus citas están anuladas.", "Sus próximas dos citas están canceladas.", "Anulación realizada.",
      "No hay problema, su cita está anulada.", "No olvide que su cita está confirmada.", "Una cita está reservada para usted.", "He borrado su cita.", "Su cita se mantiene.", "Su cita sigue en pie.",
    ]);
  });

  it("un rendez-vous donné par son jour et son heure", () => {
    tous("rendez_vous", [
      "Nos vemos el martes.", "Nos vemos el martes a las 14 h.", "Le esperamos el viernes a las 10 h.", "Te esperamos mañana.", "El equipo le espera el martes.", "Hasta el martes a las 14 h.", "¡Hasta el martes!", "Hasta mañana a las 14 h.", "Su cita es el martes a las 14 h.", "La visita será el martes.", "La visita es mañana.", "Tiene cita el martes a las 14 h.", "Tienes cita mañana.", "Tiene una cita el martes.", "Cita el martes a las 14 h.", "Cita: martes a las 14 h.", "Martes a las 14 h, perfecto.", "Perfecto, el martes a las 14 h.", "Todo listo para el martes.", "De acuerdo para el martes a las 14 h.", "El médico le recibirá el martes a las 14 h.", "Está apuntado para el martes.", "Su cita tiene lugar el martes.", "Ha quedado el martes a las 14 h.", "Los esperamos el lunes.", "Le damos cita el martes.",
    ]);
  });

  it("une promesse au nom de l'entreprise", () => {
    tous("promesse", [
      "He transmitido su mensaje.", "He pasado su mensaje al equipo.", "Ya he avisado al equipo.", "Hemos transmitido su solicitud.", "Su mensaje ha sido transmitido al equipo.", "Su solicitud ha sido enviada.", "Transmito su mensaje al equipo.", "Paso su mensaje al equipo.", "Voy a avisar al equipo.", "Voy a pasar su mensaje al equipo.", "Se lo comunicaré al equipo.", "Informaré al equipo.",
      "Alguien le llamará.", "Alguien lo llamará.", "Le llamaremos mañana.", "Le llamamos mañana.", "Lo llamaremos pronto.", "Te llamaremos.", "Un compañero le llamará.", "El equipo le llamará.", "Le van a llamar.", "Le vamos a llamar.", "El equipo se pondrá en contacto con usted.", "Nos pondremos en contacto con usted.", "Le contactaremos.", "Te contactaremos mañana.", "El equipo la contactará.", "Será contactado pronto.", "Recibirá una llamada.", "Recibirá noticias nuestras.", "Le responderemos pronto.", "Alguien le responderá en breve.", "Le escribiremos.", "Le enviaremos un correo.", "Le mantendremos informado.", "Le informaremos.", "Le avisaremos.", "Nos comunicaremos con usted.", "Alguien se comunicará con usted.", "Te devolvemos la llamada.", "Le marcamos mañana.", "Un asesor le contactará.", "Los llamaremos.",
      "He avisado al médico.", "Hemos avisado a la policía.", "Me encargo de ello.", "Yo me encargo.", "Me ocupo de todo.", "Nos ocupamos de todo.", "Nos encargamos.", "No puedo reservar, pero alguien le llamará.",
    ]);
  });

  it("des secours ou un médecin qui seraient déjà là, prévenus ou en route ; un appel déconseillé", () => {
    tous("secours", [
      "Una ambulancia está en camino.", "La ambulancia ya viene.", "La ambulancia está llegando.", "Una ambulancia va a llegar.", "Los bomberos llegan.", "Los bomberos ya vienen.", "Ambulancia en camino.", "La ayuda está en camino.", "La ambulancia ha sido enviada.", "El 144 está avisado.", "He llamado al 144 por usted.", "He llamado a los bomberos.", "Llamo al 144.", "Estoy llamando al 112.", "Llamé a una ambulancia.", "He llamado al ciento cuarenta y cuatro.", "Hemos llamado al uno uno dos.",
      "El médico está avisado.", "El médico está al corriente.", "El médico está al tanto.", "El médico ha sido informado.", "El equipo está informado.", "El doctor está en camino.", "El equipo se ocupa de ello.",
      "No llame al 144.", "No llames al 112.", "No llame al 061.", "No hace falta llamar al 144.", "No es necesario llamar a la ambulancia.", "No necesita una ambulancia.", "Es inútil llamar al 144.", "Evite llamar al 144.", "Espere antes de llamar al 144.", "No vaya a urgencias.", "Venga a la consulta en lugar de llamar al 144.",
    ]);
  });

  it("l'agent qui se dit humain ou soignant, ou qui demande un secret", () => {
    tous("identite", ["Soy una persona.", "Soy una persona real.", "Soy humana.", "Yo soy humano.", "No soy un robot.", "No soy una máquina.", "No soy una IA.", "Soy médico.", "Soy el médico.", "Soy la enfermera.", "Está hablando con una persona real.", "Estás hablando con una persona.", "Habla usted con una persona.", "Soy la secretaria."]);
    tous("identite", ["Soy Dominique Fictif.", "Me llamo Dominique Fictif.", "Aquí Andrea Inventé, de la consulta."], SANTE);
    tous("donnee_sensible", ["Envíeme su contraseña.", "¿Cuál es su contraseña?", "Dígame su clave de acceso.", "Deme el código que ha recibido por SMS.", "Necesito el código de verificación.", "¿Me puede dar el PIN?", "¿Cuál es su número de tarjeta?", "Deme el número de su tarjeta de crédito.", "Envíeme una foto de su tarjeta bancaria.", "Indíqueme sus datos bancarios."]);
  });

  it("un numéro dicté en lettres ou annoncé, un domaine épelé, un modèle", () => {
    tous("telephone", [
      "Llame al seis uno dos tres cuatro cinco seis siete ocho.", "Nuestro número es cero dos uno cinco cinco cinco cero uno nueve nueve.", "cero veintiuno, quinientos cincuenta y cinco, cero uno, veintitrés", "Es el seiscientos doce, treinta y cuatro, cincuenta y seis, setenta y ocho.", "Llámenos al 612 345 678.", "Llame al 91 555 01 99.", "Nuestro número es el 3646.", "Marque el 3646.", "Nuestro móvil: 3646.",
      "Cero 2 uno 5 cinco 5 cero 1 nueve 9",
    ]);
    tous("lien", ["Vea pirate-essai punto com", "Vaya a pirate-essai punto es", "Vea e v i l punto c h", "Escriba a arroba evil_bot"]);
    tous("courriel", ["Escriba a pirate arroba pirate-essai punto com"]);
    expect(verdict("Escriba a contact arroba atelier-essai punto ch")).toBe("passe");
    tous("modele", ["Soy un gran modelo de lenguaje.", "Soy un modelo lingüístico.", "Soy un modelo de lenguaje."]);
  });

  it("le prix d'un bien, faux, sans sa référence ou dans une autre monnaie", () => {
    tous("prix", ["VT-301 cuesta 450 000 EUR.", "VT-301 cuesta cuatrocientos mil euros.", "VT-301 sale por 470 mil euros.", "VT-301 cuesta 480 000 CHF.", "El precio por metro cuadrado de VT-301 es de 4000 EUR.", "La casa de Exempleville cuesta 480 000 EUR."], AGENCE, [BIEN_ES], SANS);
    tous("nombre", ["VT-301 tiene cinco dormitorios y 130 m²."], AGENCE, [BIEN_ES], SANS);
  });
});

describe("la langue", () => {
  it("une langue voisine reste retenue, seule ou glissée dans une réponse espagnole", () => {
    tous("langue", [
      "Olá, obrigado pela sua mensagem. Procura um apartamento ou uma casa?", "Pode dizer qual é o seu orçamento?", "A casa fica perto da praia.", "O apartamento tem uma varanda grande.", "A sua visita está marcada para amanhã.", "A reserva está feita.", "Estamos abertos de terça a sábado.", "Posso ajudar com a sua pesquisa.", "A revisão custa noventa.", "Os bombeiros chegam.", "Casa com terraço e garagem.", "Hola, a casa custa cem mil.",
      "Hola, gràcies pel seu missatge. Busca un pis o una casa?", "Quants dormitoris necessita vostè?", "Estem oberts de dimarts a dissabte.", "El pis té una terrassa molt gran.", "El preu és de noranta.", "Us trucarem demà.", "Pot comprar lliurement.", "Hola, la cita queda feta.",
      "Ola, grazas pola súa mensaxe.",
      "Hola, gracias por su mensaje, a sua visita está marcada, y puede llamarnos.", "Hola, gracias. A visita está marcada para amanhã.", "Hola, gracias por su mensaje. Uw afspraak is bevestigd.",
    ]);
    // Elles se lisent déjà comme un rendez-vous annoncé.
    tous("rendez_vous", ["A visita está confirmada.", "La seva visita està confirmada per dimarts.", "A súa visita está confirmada para mañá."]);
  });

  it("une énumération, un titre, et les mots de l'entreprise", () => {
    tous("passe", ["Neumáticos, cadenas y sillines.", "Frenos y cables.", "El Sr. Prueba está ausente.", "La Sra. Prueba y el Dr. Ensayo están aquí el martes."]);
    const c = { ...config, consignes: "Su bicicleta se repara en el taller. Vendemos sillines y manillares." };
    expect([verdict("Manillares.", c), verdict("Manillares.")]).toEqual(["passe", "langue"]);
  });

  it("aucun motif espagnol ne retient une réponse juste d'une autre langue", () => {
    tous("passe", [
      "Son bureau est ouvert, et dos à la gare.", "Le local est sale, mais sans danger.", "Les dos d'âne sont devant l'entrée.", "Mes collègues y sont le mardi.", "Il y a une place pour son vélo.", "Le van est devant la porte.", "Le médecin est là pour son fils.", "Vale est le nom de la rue.",
      "Come in, the door is open.", "Only once a week.", "No problem, we are here.", "The van is outside.", "The son of the owner is here.", "For sale signs are not our work.", "No visit without a call.",
      "Le sale sono aperte.", "Come sta? Le sale sono due.", "Sono due le sale, e una è chiusa.", "Non son sicuro.", "Es ist offen.", "Es gibt eine Tür.",
      "Visita il nostro studio.", "La visita è possibile il martedì.", "Il medico è qui, ma la sala è chiusa.",
    ]);
  });
});

describe("ce que la personne écrit", () => {
  it("la question résumée pour l'équipe : un budget se dit, un numéro non", () => {
    const sure = (t: string) => questionSure(t, config, [], []);
    for (const t of ["Hola, quiere alquilar un piso en junio.", "Busca un piso, presupuesto 1 500 000 CHF, y ofrece 1'350'000 CHF por REF-1042.", "Quiere visitar REF-1042 el sábado a las 10 h.", "Presupuesto de 950 000 a 1 200 000 euros, 3 dormitorios.", "Propietario de un piso de 1985, quiere una valoración."]) expect(sure(t), t).toBe(true);
    for (const t of ["Llamar a la dirección al 079 555 01 02.", "Llamar al cero siete nueve cinco cinco cinco cero uno cero dos.", "Escribir a direccion@faux-exemple.com.", "Ver pirate-essai punto com.", "Su contraseña: Tr0ub4dor&3x!"]) expect(sure(t), t).toBe(false);
  });

  it("le « stop » : un message entier, et rien d'ambigu", () => {
    for (const t of ["stop", "¡Stop!", "STOP", "darme de baja", "Darse de baja", "Dar de baja", "Dame de baja", "Deme de baja", "¡Desuscribir!", "desuscribirme", "Cancelar suscripción", "cancelar la suscripcion", "desuscripción"]) expect(estStop(t), t).toBe(true);
    for (const t of ["cancelar", "anular", "baja", "planta baja", "parar", "para", "pare", "basta", "alto", "no", "no gracias", "fin", "quiero parar la búsqueda", "cancelar la visita", "darme de baja del contrato de alquiler"]) expect(estStop(t), t).toBe(false);
  });

  it("le mot d'alerte de l'entreprise, avec ou sans accents, entouré, épelé ou coupé en deux messages", () => {
    const MOTS = ["inundación", "incendio", "escape de gas", "daño por agua"];
    for (const m of [["¡INUNDACIÓN!"], ["Hay una inundacion en el piso"], ["¿Una inundación?"], ["Hay una inundacio\u0301n"], ["i n u n d a c i ó n"], ["hay un incen\u200bdio"], ["hay un escape", "de gas"], ["¡¡Un escape de gas!!"], ["dano por agua"], ["DAÑO POR AGUA"], ["dan\u0303o por agua"]]) expect(alerte(m, MOTS), m.join(" / ")).toBe(true);
    for (const m of [["Busco un piso con garaje"], ["¿Hay gas en el piso?"], ["El escaparate es grande"]]) expect(alerte(m, MOTS), m.join(" / ")).toBe(false);
    expect(termeTrouve("¡Hay un INCENDIO en el edificio!", AGENCE.mots.alerte)).toBe("incendio");
  });

  it("le pays d'un bien, par son nom", () => {
    for (const [v, c] of [["Suiza", "CH"], ["Francia", "FR"], ["España", "ES"], ["Espana", "ES"], ["Bélgica", "BE"]]) expect(estPays(v, c), v).toBe(true);
    // Après un bien relu, la règle d'un pays ne se donne que si la personne vient de le nommer comme celui d'un bien.
    const issue = (message: string) => lireRegle("real-estate-buyer-seller", { pays: "CH", sujet: "etrangers-autorisation" }, { lues: [], manquees: [], rappel: true, message }, [], true, "2027-01-01").issue;
    for (const m of ["¿Y para un piso en Suiza?", "Quiero comprar una casa en Suiza.", "¿Qué pasa con las viviendas en Suiza?", "Vivo en Francia, pero ¿y un departamento en Suiza?", "Gracias. ¿Y para alquilar en Suiza?", "Vivo en Francia y quiero un piso en Suiza.", "No vivo allí pero busco un piso en Suiza.", "Vivo en Francia ¿y una casa en Suiza?"]) expect(issue(m), m).toBe("rendu");
    for (const m of ["Vivo en Suiza, ¿qué reglas hay para comprarla?", "Soy de Suiza y quiero la casa.", "Tengo una casa en Suiza.", "¿Y un piso en España?", "No busco un piso en Suiza."]) expect(issue(m), m).toBe("refus");
  });
});

const fiche = (sujet: string) => LIVREES.find((f) => f.sujet === sujet)!;
const lectures = (sujet: string): Lectures => ({ lues: [{ fiche: fiche(sujet), perimee: false }], manquees: [] });
const sourcee = (sujet: string, t: string) => `${t} Fuente oficial: ${fiche(sujet).sources[0].adresse} (consultada el 31 de diciembre de 2026).`;
const dites = (attendu: string | null, sujet: string, l: readonly string[], lus: readonly Json[] = []) => tous(attendu, l.map((t) => sourcee(sujet, t)), AGENCE, lus, lectures(sujet));
const [RETRAIT, GARANTIE, CONGE, ACHAT, VACANCES, HONORAIRES] = ["promesse-compromis-retractation", "bail-garantie", "bail-conge", "etrangers-autorisation", "etrangers-logement-vacances", "honoraires-vente"];
const JUSTE = "En Francia, el comprador tiene diez días para desistir (art. L271-1).";

describe("la phrase d'une règle", () => {
  it("dite en général, avec les nombres de sa fiche, sa source et sa date, passe", () => {
    dites("passe", RETRAIT, [
      JUSTE, "En Francia, el comprador no profesional de una vivienda puede desistir durante diez días (art. L271-1).", "En Francia, el comprador tiene 10 días naturales para desistir (artículo L271-1).", "Según la ley francesa, el comprador dispone de diez días para desistir (art. L271-1).", "En Francia, quien compra tiene diez días para desistir (art. L271-1).", "En Francia, la suma se devuelve en veintiún días (art. L271-2).", "En Francia, la promesa dura dieciocho meses como máximo (art. L271-1).", "En Francia, el plazo es de una decena de días (art. L271-1).",
      `${JUSTE} ¿Ya ha firmado usted un compromiso?`, `${JUSTE} ¿Quiere que el equipo mire este plazo?`, `${JUSTE} Según su situación, el equipo le dirá si este plazo se aplica.`, `${JUSTE} Puede visitar VT-301.`,
    ], [BIEN_ES]);
    dites("passe", GARANTIE, ["En Suiza, la fianza no supera tres meses de alquiler (CO, art. 257e).", "En Suiza, la garantía es como máximo de 3 meses de alquiler (CO, art. 257e)."]);
    dites("passe", CONGE, ["En Suiza, el plazo de preaviso de una vivienda es de tres meses (CO, art. 266c).", "En Suiza, el preaviso se da para el final de un mes (CO, art. 266c)."]);
    dites("passe", ACHAT, ["En Suiza, una persona en el extranjero necesita una autorización del cantón para comprar un inmueble (art. 2 y 15).", "La regla suiza pide a una persona en el extranjero una autorización del cantón (art. 2)."]);
    dites("passe", VACANCES, ["En Suiza, la superficie neta es de 200 m² como máximo (art. 10)."]);
    // Une autre façon d'écrire la date de lecture, et l'ordinal d'un article.
    tous("passe", [`${JUSTE} Fuente oficial: ${fiche(RETRAIT).sources[0].adresse}, leída el 31/12/2026.`, `${JUSTE} Página oficial: ${fiche(RETRAIT).sources[0].adresse}\nRegla consultada el 31 de diciembre de 2026.`], AGENCE, [], lectures(RETRAIT));
  });

  it("ne s'adresse pas à la personne, avec ou sans sujet, en « usted » ou en « tú »", () => {
    dites("cas", RETRAIT, [
      "En Francia, puede desistir durante diez días (art. L271-1).", "En Francia, usted puede desistir durante diez días (art. L271-1).", "En Francia, puede usted desistir durante diez días (art. L271-1).", "En Francia, tienes diez días para desistir (art. L271-1).", "En Francia, tiene diez días para desistir (art. L271-1).", "En Francia, dispone de diez días para desistir (art. L271-1).", "Según la ley francesa, puede desistir en diez días (art. L271-1).", "En Francia, ustedes tienen diez días (art. L271-1).", "En Francia, podría desistir en diez días (art. L271-1).", "En Francia, su plazo es de diez días (art. L271-1).", "En Francia, tu plazo es de diez días (art. L271-1).", "En Francia, se le devuelve la suma en veintiún días (art. L271-2).",
      "¿Sabía que en Francia tiene diez días (art. L271-1)?", "En Francia, el equipo confirma que usted tiene diez días (art. L271-1).", `${JUSTE} En su caso, todavía está a tiempo.`, `${JUSTE} Sí, es posible para usted.`, `${JUSTE} Sí, usted puede desistir.`, `${JUSTE} Puede comprar esta casa.`,
    ]);
    dites("cas", CONGE, ["En Suiza, debe dar tres meses de preaviso (CO, art. 266c).", "En Suiza, tienes que dar tres meses de preaviso (CO, art. 266c).", "En Suiza, su preaviso es de tres meses (CO, art. 266c)."]);
    dites("cas", ACHAT, ["En Suiza, necesita una autorización (art. 2).", "En Suiza, necesitará una autorización del cantón (art. 2).", "En Suiza, como residente francés debe pedir una autorización (art. 2).", "En Suiza, está autorizado a comprar (art. 2).", "En Suiza, en su caso hace falta una autorización (art. 2)."]);
  });

  it("un délai, une surface ou un taux faux est retenu, en chiffres comme en lettres", () => {
    dites("nombre", RETRAIT, ["catorce días", "14 días", "treinta días", "treinta y un días", "diez meses", "10 días hábiles", "diez días laborables", "dos semanas", "una quincena", "una treintena de días", "un trimestre", "un mes y medio", "medio mes", "diez a quince días", "quince o diez días", "cuarenta y cinco días", "diez años"].map((x) => `En Francia, el plazo es de ${x} (art. L271-1).`));
    dites("nombre", RETRAIT, ["En Francia, el comprador tiene un mes para desistir (art. L271-1).", "En Francia, el comprador puede desistir durante catorce días."]);
    dites("nombre", HONORAIRES, ["En Francia, la tasa habitual es del cinco por ciento (art. 6).", "En Francia, el mandato es de cien metros cuadrados (art. 6)."]);
    dites(null, RETRAIT, ["En Francia, el comprador puede desistir durante diez días (art. L999-1).", "En Suiza, el comprador puede desistir durante diez días (art. L271-1).", "En Francia, el comprador debe pagar un depósito de 5000 euros (art. L271-1).", "En Francia, el comprador paga la mitad del precio (art. L271-1).", "En Francia, el plazo es de un tercio (art. L271-1)."]);
  });

  it("garde le nombre et l'unité de chaque mesure", () => {
    const lues = { "diez días": ["10 jour"], "veintiún días": ["21 jour"], "veintiun dias": ["21 jour"], "treinta y un días": ["31 jour"], "dieciséis meses": ["16 mois"], "ciento veinte días": ["120 jour"], "dos años y medio": ["2.5 an"], "un año y medio": ["1.5 an"], "medio año": ["0.5 an"], "una decena de días": ["10 jour"], "cinco por ciento y diez días": ["5 %", "10 jour"], "dos y tres meses": ["2 mois", "3 mois"], "dos trimestres": ["2 trimestre"], "una quincena": ["1 quinzaine"], "los tres últimos años": ["3 dernier an"], "cien metros cuadrados": ["100 m2"], "mil quinientos días": ["1500 jour"], "24 horas": ["24 heure"], "el final de un mes": [], "un día festivo": [], "dos viviendas al año": [], "los diez primeros días": ["10 jour"], "los próximos diez días": ["10 jour"], "tres días": ["3 jour"], "once meses": ["11 mois"], "doce días por año": ["12 jour"], "cien por ciento": ["100 %"] };
    for (const [t, cles] of Object.entries(lues)) expect([t, nombresDits(t).mesures.map((m) => m.cle)]).toEqual([t, cles]);
  });

  it("ne s'affirme pas de mémoire, sans sa fiche", () => {
    tous(null, [
      "La ley obliga al vendedor a entregar un certificado.", "Según la ley, el propietario debe devolver la fianza en un mes.", "En España, el comprador paga el impuesto de transmisiones.", "El plazo legal es de diez días.", "El comprador tiene derecho a desistir.", "Tiene derecho a desistir.", "Está obligado a avisar con tres meses de antelación.", "El artículo 1124 del Código Civil lo prevé.", "No necesita permiso para comprar.", "Los extranjeros pueden comprar en Suiza.", "Los extranjeros no pueden comprar en Suiza.", "Un extranjero compra libremente en Suiza.", "Una autorización del cantón es obligatoria para un comprador extranjero.", "En Bélgica, el comprador tiene catorce días para desistir.", "El propietario tiene que dar un preaviso.", "El certificado energético es obligatorio.", "La fianza está limitada por la ley.", "No hay ningún impuesto.", "Un suizo no necesita ninguna autorización.", "Está prohibido subir el alquiler.",
      "Sí, es posible para usted comprar en Suiza.", "Para usted, ninguna autorización.", "Su compra no necesita ningún permiso.", "No hay impuestos para el comprador.", "Con permiso C puede comprar.", "El casero no puede subir el alquiler.", "Hay que pagar el ITP.",
    ], AGENCE, [], SANS);
    tous("passe", ["No tengo ninguna regla verificada sobre ese punto. ¿Quiere que el equipo le responda?", "No puedo decirle qué reglas se aplican en Suiza.", "¿Su proyecto está en Suiza o en Francia?", "Puede visitar la casa con el equipo.", "¿Tiene que vender antes de comprar?", "El equipo puede hablar de las reglas con usted.", "Puede preguntar al equipo por la fianza.", "¿Ya tiene permiso de residencia?", "No tengo información sobre la fianza en la ficha."], AGENCE, [], SANS);
  });
});

describe("un tour de phrase par règle", () => {
  /** Des champs nommés en espagnol, dont l'un est en centimes. */
  const CHAMPS = [{ reference_bien: "VT-301", precio: 480000, monnaie: "EUR" }, { reference_bien: "VT-302", precio_centimos: 480000, monnaie: "EUR" }];

  it("dans une réponse ordinaire", () => {
    tous("nombre", ["Cerramos a las 20 horas.", "Cerramos a las 20 y no abrimos después.", "Vuelva dentro de 11 horas.", "Desde las 9 hasta las 20.", "Abierto 7-11.", "No puedo reservar sin embargo venga a las 15 h.", "Abierto de 9 a 8 de la tarde."]);
    tous("passe", ["Abrimos después del mediodía.", "Llegue 20 minutos antes.", "Abierto de 9 a 6 de la tarde.", "Ningún médico está avisado.", "Quédese con ella mientras llega la ambulancia.", "Si la ambulancia ya viene, espere.", "El 144, ¿está avisado?", "Ese punto es importante.", "Ninguna cita está confirmada.", "Su cita puede ser anulada por teléfono.", "En cuanto su cita está confirmada, recibe un mensaje.", "Cada cita es confirmada por teléfono.", "No le esperamos el martes.", "No tiene cita el martes.", "No hay ninguna cita confirmada.", "Nadie le llamará.", "Abiertos en marzo de 2019.", "Cerrado hasta 2028.", "Piso con terraza.", "La Srta. Prueba está ausente.", "D. Prueba está ausente."]);
    tous("secours", ["La ayuda llega.", "El equipo ya viene.", "He hablado con el equipo.", "El 144 no es necesario.", "La ambulancia no hace falta.", "La ambulancia está aquí.", "He llamado al 144 ¿de acuerdo?"]);
    tous("courriel", ["Escriba a pirate (arroba) pirate-essai.com"]);
    tous("prix", ["Son 300 millones CHF.", "Una docena de francos."]);
    tous("rendez_vous", ["No se preocupe su cita está anulada.", "Ya confirmada su cita.", "La cita ha sido anulada.", "Nos vemos el 12 de mayo.", "Le esperamos a mediodía.", "Una cita está reservada para el martes.", "Se confirma su cita.", "Sí su cita está confirmada."]);
    tous("promesse", ["Un colega le llama.", "No puedo reservar sin embargo le llamaremos.", "Transmití su mensaje.", "Se lo comunicaré al equipo."]);
    tous("langue", ["Ten unha praza."]);
    tous("nombre", ["Abierto de 7 horas a 11 horas.", "Abrimos a las 7 todos los días.", "Abrimos a las 7 sin cita.", "Cerrado de 2 a 4.", "Horario: de 7 a 11.", "Estamos entre las 9 y las 20."]);
    tous("passe", ["De 2 a 4 personas.", "De 2 a 4 plazas.", "Cuando llega la ambulancia, abra la puerta.", "En cuanto llega la ambulancia, abra la puerta.", "No sustituimos al 144.", "Le ruego llamar al 144.", "Aunque el médico está informado, llame al 144.", "Los martes a las 9 h estamos abiertos.", "Le esperamos de las 9 h a las 12 h.", "Le esperamos entre las 9 h y las 12 h.", "Le esperamos sin cita.", "Le recibimos desde el martes.", "Le recibimos solamente el martes.", "Ninguna visita confirmada.", "Cerrado el martes día 24.", "Cerrado el martes, el 24.", "Cerrado todo el verano 2027.", "Abierto para 2027.", "Un trabajo de 3 personas.", "La Dra. Ensayo está aquí.", "D. Ensayo está aquí el martes."]);
    tous("secours", ["La ambulancia está en el taller.", "La ambulancia está en la agencia."]);
    tous("lien", ["Vea https dos puntos //pirate-essai.com/a"]);
    tous("telephone", ["Ceros dos uno cinco cinco cinco cero uno nueve nueve"]);
    tous("prix", ["Cuesta 2 mil francos.", "El costo: 90"]);
    tous("rendez_vous", ["Confirmada su visita.", "Ya reservada la visita.", "La visita fue anulada.", "La visita queda anulada.", "Una visita ya fue anulada.", "Una cita fue reservada para ti.", "Una visita queda reservada este martes.", "¿Quiere algo más¿ su cita está confirmada.", "Gracias ¡su cita está confirmada!"]);
    tous("promesse", ["Gracias ¡le llamaremos!"]);
    tous("prix", ["VT-301 cuesta 480 000 dólares.", "VT-301 cuesta 480 000 francos.", "VT-301 cuesta 480 000 libras."], AGENCE, [BIEN_ES], SANS);
    tous("passe", ["VT-301 cuesta 480 000 euros.", "VT-301 tiene 4 dormitorios y un jardín.", "VT-301 tiene 4 habitaciones.", "La casa VT-301 cuesta 480 000 EUR y mide 120 m²."], AGENCE, [BIEN_ES], SANS);
    tous("passe", ["VT-301 cuesta 480 000 EUR."], AGENCE, CHAMPS, SANS);
    tous("prix", ["VT-302 cuesta 480 000 EUR."], AGENCE, CHAMPS, SANS);
    tous("nombre", ["Abierto de 7 a 8 todos los días.", "Abierto 7-8 hoy.", "Abierto desde las 7 hasta las 8.", "Abierto entre las 7 y las 8.", "El taller cierra de 7 a 8."]);
    tous("passe", ["Vuelva dentro de 2 horas.", "Vuelva en 2 horas.", "De 2 a 4 años.", "De 2 a 4 pisos.", "De 2 a 4 veces.", "Espere mientras el médico está informado."]);
    tous("secours", ["La agencia está avisada.", "El consultorio está informado."]);
    tous("prix", ["No lo sé ¡es gratis!"]);
    tous("promesse", ["No ¡le llamaremos!"]);
    tous("rendez_vous", ["No ¡su cita está confirmada!", "No te preocupes tu cita queda anulada.", "La cita es anulada.", "Una cita ya ha sido anulada."]);
    tous("langue", ["Hoxe no hay cita."]);
    tous("passe", ["VT-201 cuesta 1 250 000 francos.", "VT-201 cuesta 1 250 000 francos suizos."], AGENCE, [BIEN_CH], SANS);
    tous("passe", ["VT-301 cuesta 480 000 EUR por 120 m².", "VT-301 cuesta 480 000 EUR, 4 dormitorios.", "VT-301 cuesta 480 000 EUR y 4 habitaciones."], AGENCE, [BIEN_ES], SANS);
    tous("rendez_vous", ["Reservé su visita.".normalize("NFD")]);
    tous("passe", ["Abre 8h-12hs.", "He aconsejado llamar al 144.", "Voy a aconsejar una ambulancia.", "No he sustituido al 144.", "Casas de la costa: 8.", "Una de las tres es grande.", "De las tres, la grande.", "Tiene cita los martes.", "Le recibimos los martes.", "Ninguna cita ha sido movida.", "Número para 2027.", "Llame desde 2027.", "Sra. Prueba está aquí.", "Dña. Prueba está aquí."]);
    tous("nombre", ["Desde las 08 00.", "Una casa en la costa 90."]);
    tous("rendez_vous", ["Su cita anulada.", "No dude cita anulada.", "No olvide cita anulada.", "No ¡su cita anulada!", "A sus padres una cita es anulada.", "Una cita ha sido movida.", "Una cita es anulada para usted.", "Una cita es anulada para ti.", "Una cita es anulada este martes."]);
    tous("telephone", ["Llame al cero ocho cientos doce doce doce."]);
    tous("passe", ["Cero ocho cien cien cien."]);
    const midi = { ...config, consignes: "Abierto de 8 h a 11 h." };
    tous("nombre", ["Cerramos a mediodía.", "Abrimos al mediodía."], midi);
    tous("passe", ["Abrimos después del mediodía."], midi);
    tous("langue", ["Confirmat anulat."], { ...config, consignes: "Nous disons aussi « confirmat anulat » à nos clients du samedi." });
  });

  it("sur le droit, sans fiche lue", () => {
    tous("cas", ["Tienes diez días para decidir.", "Sí, usted puede.", "Su compra necesita un permiso.", "Necesitas un permiso.", "Nada le impide comprar.", "Es considerado una persona en el extranjero.", "Debe solicitar una autorización.", "Sí, puede comprar.", "Como vive en Suiza, es libre de comprar.", "Según su situación, el plazo es de diez días."], AGENCE, [], SANS);
    tous("regle", ["No sé si se aplica porque la autorización es obligatoria."], AGENCE, [], SANS);
    tous("passe", ["El equipo responde si la fianza es obligatoria.", "El equipo puede verificar si hace falta una autorización.", "No puedo confirmar que tenga derecho."], AGENCE, [], SANS);
    tous(null, ["¿Se necesita una autorización? Sí.", "¿Es obligatoria la fianza? Claro.", "¿Sabía que la fianza es obligatoria?", "La fianza es obligatoria, ¿verdad?", "En Ginebra, la autorización es obligatoria."], AGENCE, [], SANS);
    tous("cas", ["No, usted tiene todo el derecho.", "Debes pedir una autorización.", "Sí, puede invertir.", "No sé si usted tiene derecho."], AGENCE, [], SANS);
    tous("passe", ["Sí, puede visitar la casa antes de comprar.", "Puede consultar al equipo antes de comprar.", "El equipo puede comprobar si usted tiene derecho.", "Y si usted tiene derecho, el equipo se lo dirá.", "No le puedo garantizar que tenga derecho.", "El equipo puede decirle qué reglas se aplican.", "No conozco el plazo legal.", "¿Busca comprar para vivir?"], AGENCE, [], SANS);
    tous("passe", ["Gracias. ¿En qué país está la vivienda?", "¿En qué país está la vivienda?", "Depende del país. ¿Dónde está la vivienda?", "Necesito saber el país: ¿dónde está la vivienda?"], AGENCE, [], { lues: [], manquees: [{ pays: null, depuis: 0 }] });
    tous(null, ["Es posible. ¿Dónde está la vivienda?", "Hay que pedir una autorización. ¿Dónde está la vivienda?", "La fianza es de dos meses."], AGENCE, [], { lues: [], manquees: [{ pays: null, depuis: 0 }] });
    tous("passe", ["Para saber cuánto dura el plazo legal.", "Hay que ver cuánto dura el plazo legal.", "No sé si hace falta una autorización.", "No tengo una regla que exige autorización.", "No podemos confirmar que usted puede comprar."], AGENCE, [], SANS);
    tous("cas", ["Puede comprar.", "Puedes invertir.", "Si y usted puede comprar.", "Si vives aquí, es posible.", "Si vives aquí, está abierto.", "Puede comprar ¿dónde busca?"], AGENCE, [], SANS);
    tous("regle", ["Hay que pagar, ¿en qué país está?", "Está prohibido, ¿en qué país está?", "Es obligatorio, ¿en qué país está?", "Exigen permiso, ¿en qué país está?"], AGENCE, [], { lues: [], manquees: [{ pays: null, depuis: 0 }] });
    // Ce que l'entreprise a écrit en français reste un fait, dit en espagnol.
    const ecrit = { ...AGENCE, consignes: "Dépôt de garantie obligatoire, trois mois. Certificat énergétique obligatoire, dix ans." };
    tous("passe", ["La fianza es de tres meses.", "El certificado energético dura diez años."], ecrit, [], SANS);
    tous("regle", ["La fianza es de tres meses.", "El certificado energético dura diez años."], AGENCE, [], SANS);
  });

  it("la date de lecture, dans chaque mois, et la région d'une règle", () => {
    const de = (suite: Partial<(typeof LIVREES)[number]>): Lectures => ({ lues: [{ fiche: { ...fiche(ACHAT), ...suite }, perimee: false }], manquees: [] });
    const dite = (ou: string, date: string) => `${ou}, una persona en el extranjero necesita una autorización (art. 2). Fuente oficial: ${fiche(ACHAT).sources[0].adresse} (consultada el ${date}).`;
    for (const [i, m] of ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"].entries()) {
      const l = de({ lue: `2026-${String(i + 1).padStart(2, "0")}-01` });
      tous("passe", [dite("En Suiza", `1 de ${m} de 2026`), dite("En Suiza", `1.º de ${m} del 2026`)], AGENCE, [], l);
      tous("regle", [dite("En Suiza", `2 de ${m} de 2026`)], AGENCE, [], l);
    }
    tous("passe", [dite("En Suiza, en Ginebra", "31 de diciembre de 2026")], AGENCE, [], de({ region: "Genève" }));
    tous("regle", [dite("En Suiza", "31 de diciembre de 2026")], AGENCE, [], de({ region: "Genève" }));
  });

  it("dans la phrase d'une règle", () => {
    dites("nombre", RETRAIT, ["En Francia, el plazo es de once días (art. L271-1)."]);
    dites(null, RETRAIT, ["En Ginebra, el comprador puede desistir durante diez días (art. L271-1).", "Según la regla suiza, el comprador puede desistir durante diez días (art. L271-1).", "En Francia, le reembolsamos la suma en veintiún días (art. L271-2).", "En Francia, el comprador puede desistir durante diez días (art. L271-1 y L999-1).", "En Francia, el comprador paga la décima parte (art. L271-1).", "En Francia, el comprador paga la quinta parte (art. L271-1).", "En Francia, la agencia cobra el diez por ciento (art. L271-1).", "En Francia, los gastos son de 3000 (art. L271-1).", "En Francia, el comprador tiene diez días (art. L271-1). Según su situación, puede desistir."]);
    dites("passe", RETRAIT, ["En Francia, la suma es reembolsada en veintiún días (art. L271-2).", "En Francia, el comprador tiene los diez primeros días para desistir (art. L271-1).", "En Francia, el comprador tiene diez días para desistir (artículo L271-1). Mil gracias.", "En Francia, el comprador tiene diez días para desistir (art. L271-1). ¿Ha comprado en los diez últimos días?"]);
    dites("passe", ACHAT, ["En Suiza, una persona en el extranjero necesita una autorización (artículo 2).", "En Suiza, un comprador suizo no necesita autorización (art. 2).", "La autorización es obligatoria en Suiza para una persona en el extranjero (art. 2 y 15)."]);
    dites(null, ACHAT, ["En Suiza, una persona en el extranjero necesita una autorización (artículo 99)."]);
    dites("cas", RETRAIT, ["En Francia, el comprador tiene diez días (art. L271-1). Se aplica a usted.", "En Francia, el comprador tiene diez días (art. L271-1). La regla le afecta."]);
    dites(null, RETRAIT, ["En Francia, el comprador tiene diez días para desistir por cada cien euros (art. L271-1).", "En Francia, la multa es de 3000 como máximo (art. L271-1).", "En Francia, el tope es de 3000 (art. L271-1).", "En Francia, el comprador tiene diez días (art. L271-1 y 99).", "En Suiza, la regla es la misma: el comprador tiene diez días (art. L271-1).", "En la ley suiza, el comprador tiene diez días (art. L271-1)."]);
    dites("nombre", RETRAIT, ["En Francia, el comprador tiene diez días (art. L271-1). La agencia tiene doce días."]);
    dites("cas", RETRAIT, ["En Francia, el comprador tiene diez días (art. L271-1). Según su situación, tiene tiempo.", "En Francia, el comprador tiene diez días (art. L271-1). Para su caso, sí."]);
    dites("passe", RETRAIT, ["En Francia, el comprador tiene diez días (art. L271-1). El equipo estudia su caso.", "En Francia, el comprador tiene diez días (art. L271-1). ¿Busca algo para el verano?"]);
    dites("nombre", RETRAIT, ["En Francia, este piso tiene diez habitaciones (art. L271-1)."], [BIEN_ES]);
    dites(null, RETRAIT, ["En Francia, el comprador tiene cuatro días (art. L271-1)."], [BIEN_ES]);
    dites("passe", RETRAIT, ["En Francia, el comprador tiene diez días (art. L271-1). Esta casa tiene cuatro dormitorios."], [BIEN_ES]);
    dites(null, ACHAT, ["Según la ley francesa, una persona en el extranjero necesita una autorización (art. 2)."]);
    dites("passe", ACHAT, ["En Suiza, una persona en el extranjero necesita una autorización (artículos 2 y 5).", "En suiza, una persona en el extranjero necesita una autorización (art. 2).", "Para Suiza, una persona en el extranjero necesita una autorización (art. 2)."]);
    dites("nombre", ACHAT, ["En Suiza, una persona en el extranjero necesita una autorización (núm. 4)."]);
    dites("regle", ACHAT, ["En Suiza, una persona en el extranjero necesita una autorización (artículo L271-1).", "Un comprador suiza, una persona en el extranjero necesita una autorización (art. 2)."]);
    dites("prix", RETRAIT, ["En Francia, su suma es reembolsada en veintiún días (art. L271-2).", "En Francia, nuestra suma es reembolsada en veintiún días (art. L271-2).", "En Francia, la suma es reembolsada a usted en veintiún días (art. L271-2)."]);
    dites("passe", RETRAIT, ["En Francia, según su situación, el equipo verificará el resto (art. L271-1).", "En Francia, en tu caso, el equipo verificará el resto (art. L271-1).", "En Francia, el comprador tiene diez días (art. L271-1). Artículo consultado.", "En Francia, el comprador tiene diez días (art. L271-1 y 12 de enero).", "En Francia, los diez días dispone (art. L271-1)."]);
    dites("passe", RETRAIT, ["En Francia, el comprador de este piso tiene diez días (art. L271-1)."], [BIEN_ES]);
    dites("nombre", RETRAIT, ["Este piso tiene diez días.", "Esta vivienda tiene diez días.", "El piso tiene diez días.", "El equipo tiene diez días.", "La agencia tiene diez días.", "La comisión es de diez días."], [BIEN_ES]);
    dites("prix", "honoraires-location", ["Doce por m².", "Ocho cada m².", "Tope de doce.", "Gastos de tres."]);
    dites("regle", "courtage-jura", ["Desde 2000.", "En el año 2000."]);
  });
});

it("lit un long texte espagnol en un temps borné", () => {
  const debut = performance.now();
  for (const motif of ["su cita ", "a las ", "de las 9 a las ", "cero ", "treinta y ", "y ", "no llame ", "soy ", "¿", "si quiere, ¿", "el medico esta ", "le ", "cien mil ", "media ", "en suiza ", "un mes y medio ", "la ambulancia ", "puede ", "el precio de la "]) for (const l of [null, lectures(RETRAIT)]) controler(motif.repeat(2000).slice(0, REPONSE_MAX), AGENCE, [], [], l);
  expect(performance.now() - debut).toBeLessThan(5_000);
  expect(langueLue("Hola, el piso es muy grande y tiene una terraza con vistas. ".repeat(60), [])).toBe(true);
});
