import { lireConversation } from "./lecture";

// La conversation du titulaire avec son clone (lot C1.5b) : lue à la porte, au nom du titulaire seul (lecture.ts).

export function GET(requete: Request): Promise<Response> {
  return lireConversation(requete, "/conversation");
}
