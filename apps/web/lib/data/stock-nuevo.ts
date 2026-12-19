import type { SupabaseClient } from '@supabase/supabase-js';

import { claveDia } from '@/lib/anuncios';
import {
  aPrendaConFoto,
  COLUMNAS_PRENDA_CON_FOTO,
  type FilaPrendaConFoto,
  type PrendaConFoto,
} from './prendas-con-foto';

/**
 * Stock nuevo: las prendas que entraron a Percha, agrupadas por el día en
 * que se subieron (hora de la tienda). Solo los días en que entró algo.
 */

export type DiaDeIngreso = {
  /** 'YYYY-MM-DD' en la hora de la tienda. */
  clave: string;
  prendas: PrendaConFoto[];
};

export const DIAS_STOCK_NUEVO = 30;

export async function listarStockNuevo(
  supabase: SupabaseClient,
  storeId: string,
  timeZone: string,
  ahora = new Date(),
): Promise<DiaDeIngreso[]> {
  const desde = new Date(ahora.getTime() - DIAS_STOCK_NUEVO * 86_400_000).toISOString();

  const { data } = await supabase
    .from('items')
    .select(COLUMNAS_PRENDA_CON_FOTO)
    .eq('store_id', storeId)
    .is('deleted_at', null)
    .gte('created_at', desde)
    .order('created_at', { ascending: false })
    .order('code', { ascending: false });

  const dias = new Map<string, DiaDeIngreso>();
  for (const fila of (data ?? []) as FilaPrendaConFoto[]) {
    const clave = claveDia(new Date(fila.created_at), timeZone);
    let dia = dias.get(clave);
    if (!dia) {
      dia = { clave, prendas: [] };
      dias.set(clave, dia);
    }
    dia.prendas.push(aPrendaConFoto(fila, fila.created_at));
  }
  // El Map conserva el orden de llegada: del día más reciente al más viejo.
  return [...dias.values()];
}
