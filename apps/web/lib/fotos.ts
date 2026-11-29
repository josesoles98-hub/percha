import type { Item, ItemPhoto } from '@percha/core';

import { SUPABASE_URL } from './env';

/**
 * Fotos de las prendas: cuál mostrar y con qué URL.
 *
 * Cada foto tiene hasta tres copias:
 *   · normal  (1280 px, bucket privado)  → la ficha de la prenda.
 *   · HD      (2048–4000 px, privado)    → solo al compartir por WhatsApp.
 *   · mediana (≤540×720, bucket PÚBLICO) → cuadrículas y catálogo.
 *
 * La mediana tiene URL fija (no se firma): el celular la guarda en caché y
 * la segunda vez que se abre el inventario aparece al instante.
 */

/** URL pública de la copia mediana, o null si la foto aún no la tiene. */
export function urlMediana(thumb: string | null | undefined): string | null {
  return thumb ? `${SUPABASE_URL}/storage/v1/object/public/item-thumbs/${thumb}` : null;
}

/** La foto principal de la prenda (la primera que no falló). */
export function fotoPortada(item: Pick<Item, 'photos'>): ItemPhoto | undefined {
  return [...item.photos].sort((a, b) => a.position - b.position).find((f) => f.status !== 'failed');
}
