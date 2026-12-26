import type { SupabaseClient } from '@supabase/supabase-js';

import { leerLadoHd } from '@/hooks/usePhotoUploads';

import { prepararFotoDesdeJpeg, prepararFotoHd, rutaFoto, rutaFotoHd, selloDeSubida } from './prepare';

/**
 * Deja un JPEG como foto PRIMERA de la prenda y la marca «con modelo»
 * (RPC `poner_foto_de_modelo`). No toca el estado de la prenda.
 */
export async function guardarFotoDeModelo(
  supabase: SupabaseClient,
  storeId: string,
  itemId: string,
  jpeg: File,
): Promise<void> {
  const [normal, hd] = await Promise.all([
    prepararFotoDesdeJpeg(jpeg),
    leerLadoHd(storeId).then((lado) => prepararFotoHd(jpeg, lado)),
  ]);
  URL.revokeObjectURL(normal.previewUrl);

  const sello = selloDeSubida();
  const ruta = rutaFoto(storeId, itemId, 1, sello);
  const rutaHd = rutaFotoHd(storeId, itemId, 1, sello);
  const [a, b] = await Promise.all([
    supabase.storage.from('item-photos').upload(ruta, normal.blob, { contentType: 'image/jpeg', upsert: true }),
    supabase.storage.from('item-photos').upload(rutaHd, hd.blob, { contentType: 'image/jpeg', upsert: true }),
  ]);
  if (a.error) throw a.error;
  if (b.error) throw b.error;

  const { error } = await supabase.rpc('poner_foto_de_modelo', {
    p_item: itemId,
    p_storage_path: ruta,
    p_width: normal.width,
    p_height: normal.height,
    p_bytes: normal.bytes,
    p_hd_path: rutaHd,
    p_hd_width: hd.width,
    p_hd_height: hd.height,
    p_hd_bytes: hd.bytes,
  });
  if (error) throw error;
}

export interface ModeloDelBanco {
  genero: 'dama' | 'varon';
  path: string;
}

/**
 * Las personas del banco, las nuevas primero. Va por RPC y no con
 * `storage.list()`, que falla en este bucket (ver 20261226180000_modelos_banco.sql).
 */
export async function leerBancoDeModelos(supabase: SupabaseClient, storeId: string): Promise<ModeloDelBanco[]> {
  const { data, error } = await supabase.rpc('modelos_banco', { p_store: storeId });
  if (error) throw error;
  return (data ?? []) as ModeloDelBanco[];
}

export async function miniaturaDeModelo(supabase: SupabaseClient, path: string): Promise<string | null> {
  const { data } = await supabase.storage
    .from('item-photos')
    .createSignedUrl(path, 24 * 3600, { transform: { width: 270, height: 360, resize: 'cover', quality: 70 } });
  return data?.signedUrl ?? null;
}
