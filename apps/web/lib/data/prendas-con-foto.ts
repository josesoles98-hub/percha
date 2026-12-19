import type { ItemStatus } from '@percha/core';

/**
 * Prenda resumida para las cuadrículas de fotos grandes del almacén
 * (Vendidas y separadas, Stock nuevo): foto, código y lo justo para
 * reconocerla en el colgador.
 */
export type PrendaConFoto = {
  id: string;
  code: string;
  /** Estado de HOY. */
  estado: ItemStatus;
  priceCents: number;
  /** Copia mediana (pública, ≤540 px): para la cuadrícula. */
  thumbPath: string | null;
  /** Foto normal (privada, 1280 px): para verla en grande. */
  fotoPath: string | null;
  marca: string | null;
  talla: string | null;
  tipo: string | null;
  /** Cuándo pasó lo que la pone en la lista (salió, volvió, entró). */
  hora: string;
};

/** Columnas de `items` que necesita `aPrendaConFoto`. */
export const COLUMNAS_PRENDA_CON_FOTO =
  'id, code, status, price_cents, deleted_at, ai_tipo, created_at, brands(name), sizes(label), item_photos(position, thumb_path, storage_path)';

export type Uno<T> = T | T[] | null;
export function primero<T>(v: Uno<T>): T | null {
  return Array.isArray(v) ? (v[0] ?? null) : v;
}

export type FilaPrendaConFoto = {
  id: string;
  code: string;
  status: ItemStatus;
  price_cents: number;
  deleted_at: string | null;
  ai_tipo: string | null;
  created_at: string;
  brands: Uno<{ name: string }>;
  sizes: Uno<{ label: string }>;
  item_photos: { position: number; thumb_path: string | null; storage_path: string }[] | null;
};

export function aPrendaConFoto(item: FilaPrendaConFoto, hora: string): PrendaConFoto {
  const fotos = [...(item.item_photos ?? [])].sort((a, b) => a.position - b.position);
  // La mediana se genera un minuto después de subir: mientras tanto, la normal.
  const portada = fotos.find((f) => f.thumb_path) ?? fotos[0];
  return {
    id: item.id,
    code: item.code,
    estado: item.status,
    priceCents: item.price_cents,
    thumbPath: portada?.thumb_path ?? null,
    fotoPath: portada?.storage_path ?? null,
    marca: primero(item.brands)?.name ?? null,
    talla: primero(item.sizes)?.label ?? null,
    tipo: item.ai_tipo,
    hora,
  };
}
