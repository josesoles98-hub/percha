import type { SupabaseClient } from '@supabase/supabase-js';

import { claveDia } from '@/lib/anuncios';

/**
 * Prendas que salieron del catálogo (se separaron o se vendieron), día por
 * día, para pasarlas en el almacén al colgador de «separadas y vendidas».
 *
 * Cuenta el momento en que la prenda DEJÓ de estar disponible: una prenda
 * separada el lunes y pagada el miércoles sale el lunes (el miércoles ya
 * estaba en ese colgador). También junta las que volvieron a disponibles,
 * para regresarlas al colgador normal.
 */

export type PrendaSalida = {
  id: string;
  code: string;
  /** Estado de HOY, no el del día en que salió. */
  estado: 'reserved' | 'sold' | 'available';
  thumbPath: string | null;
  marca: string | null;
  talla: string | null;
  tipo: string | null;
  hora: string;
};

export type DiaDeSalidas = {
  /** 'YYYY-MM-DD' en la hora de la tienda. */
  clave: string;
  salieron: PrendaSalida[];
  volvieron: PrendaSalida[];
};

export const DIAS_SALIDAS = 7;

type Uno<T> = T | T[] | null;
function primero<T>(v: Uno<T>): T | null {
  return Array.isArray(v) ? (v[0] ?? null) : v;
}

type Fila = {
  item_id: string;
  from_status: string | null;
  to_status: string | null;
  created_at: string;
  items: Uno<{
    id: string;
    code: string;
    status: string;
    deleted_at: string | null;
    ai_tipo: string | null;
    brands: Uno<{ name: string }>;
    sizes: Uno<{ label: string }>;
    item_photos: { position: number; thumb_path: string | null }[] | null;
  }>;
};

export async function listarSalidas(
  supabase: SupabaseClient,
  storeId: string,
  timeZone: string,
  ahora = new Date(),
): Promise<DiaDeSalidas[]> {
  // Los últimos 7 días de calendario (hoy incluido), en la hora de la tienda.
  const claves: string[] = [];
  for (let i = 0; i < DIAS_SALIDAS; i++) {
    claves.push(claveDia(new Date(ahora.getTime() - i * 86_400_000), timeZone));
  }
  // Un día de margen para no depender del huso: lo que sobra se descarta abajo.
  const desde = new Date(ahora.getTime() - (DIAS_SALIDAS + 1) * 86_400_000).toISOString();

  const { data } = await supabase
    .from('item_events')
    .select(
      'item_id, from_status, to_status, created_at, items!inner(id, code, status, deleted_at, ai_tipo, brands(name), sizes(label), item_photos(position, thumb_path))',
    )
    .eq('store_id', storeId)
    .in('from_status', ['available', 'reserved', 'sold'])
    .in('to_status', ['available', 'reserved', 'sold'])
    .gte('created_at', desde)
    .order('created_at', { ascending: false });

  const dias = new Map<string, DiaDeSalidas>(
    claves.map((clave) => [clave, { clave, salieron: [], volvieron: [] }]),
  );
  // Cada prenda una sola vez: su movimiento más reciente de cada tipo.
  const yaSalio = new Set<string>();
  const yaVolvio = new Set<string>();

  for (const fila of (data ?? []) as Fila[]) {
    const item = primero(fila.items);
    if (!item || item.deleted_at) continue;

    const salio = fila.from_status === 'available' && fila.to_status !== 'available';
    const volvio = fila.from_status !== 'available' && fila.to_status === 'available';
    if (!salio && !volvio) continue; // separada → vendida: ya estaba en ese colgador

    // Si después cambió otra vez, hoy ya no hay nada que mover.
    if (salio && ((item.status !== 'reserved' && item.status !== 'sold') || yaSalio.has(item.id)))
      continue;
    if (volvio && (item.status !== 'available' || yaVolvio.has(item.id))) continue;

    const dia = dias.get(claveDia(new Date(fila.created_at), timeZone));
    (salio ? yaSalio : yaVolvio).add(item.id);
    if (!dia) continue;

    const prenda: PrendaSalida = {
      id: item.id,
      code: item.code,
      estado: item.status as PrendaSalida['estado'],
      thumbPath:
        [...(item.item_photos ?? [])]
          .sort((a, b) => a.position - b.position)
          .find((f) => f.thumb_path)?.thumb_path ?? null,
      marca: primero(item.brands)?.name ?? null,
      talla: primero(item.sizes)?.label ?? null,
      tipo: item.ai_tipo,
      hora: fila.created_at,
    };
    (salio ? dia.salieron : dia.volvieron).push(prenda);
  }

  return claves.map((clave) => dias.get(clave)!);
}
