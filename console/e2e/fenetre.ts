import type { Page } from "@playwright/test";

/**
 * La fenêtre au premier plan (une confirmation, la preuve d'identité) : toute fenêtre sauf le bento des Réglages, qui en est
 * une aussi et reste ouvert derrière elle (lot 5 de l'audit). Son titre compte même caché (le menu, sur un téléphone).
 */
export const fenetre = (page: Page) => page.getByRole("dialog").filter({ hasNot: page.getByRole("heading", { name: "Réglages", exact: true, includeHidden: true }) });
