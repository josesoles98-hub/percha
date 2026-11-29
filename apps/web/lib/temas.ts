/**
 * Tema visual por tienda.
 *
 * American Vintage usa el tema base de Percha (índigo sobre blanco). Cada
 * tienda que quiera verse distinta se anota acá con el nombre de su tema; los
 * colores y las formas viven en globals.css bajo `[data-tema='…']`.
 *
 * Se usa en el marco de la app (según la tienda activa) y en el formulario
 * público de registro (según el storeId del link).
 */
export type Tema = 'visera';

const TEMA_POR_TIENDA: Record<string, Tema> = {
  // La Visera (gorras): marfil, verde bosque y latón.
  '1340f427-4aa8-42b1-81f0-f1b5691c6e1a': 'visera',
};

export function temaDeTienda(storeId: string | null | undefined): Tema | undefined {
  return storeId ? TEMA_POR_TIENDA[storeId] : undefined;
}
