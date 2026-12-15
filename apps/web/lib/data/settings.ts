import type { SupabaseClient } from '@supabase/supabase-js';

import type { Resultado } from './mutations';

/**
 * Ajustes de la tienda y papelera.
 *
 * Las escrituras de stores están limitadas al dueño por RLS: si un vendedor
 * llama a esto, la base rechaza el cambio aunque la interfaz fallara en
 * ocultárselo.
 */

export interface CambiosTienda {
  name?: string;
  currency?: string;
  currencySymbol?: string;
  reserveDays?: number;
  codePrefix?: string;
  shareTemplate?: string;
  shareDepositCents?: number;
  sellersSeeTotals?: boolean;
  shalomOriginAgencyId?: number | null;
  defaultPackageType?: string;
  shippingEnabled?: boolean;
  whatsappNumber?: string | null;
  /** Clave de 4 dígitos que Shalom le pide al destinatario para recoger. */
  pickupKey?: string | null;
  /** Lado largo de la copia HD de las fotos: 2048 (alta) o 4000 (máxima). */
  hdMaxSide?: 2048 | 4000;
  /** Ruta del logo en el bucket store-logos (null = sin logo). */
  logoPath?: string | null;
  /** true si el logo es de letras claras sobre fondo negro. */
  logoDark?: boolean;
  /** Variante del logo para imprimir el rótulo (null = usar el logo normal). */
  rotuloLogoPath?: string | null;
}

export async function actualizarTienda(
  supabase: SupabaseClient,
  storeId: string,
  cambios: CambiosTienda,
): Promise<Resultado<null>> {
  const payload: Record<string, unknown> = {};
  if (cambios.name !== undefined) payload.name = cambios.name.trim();
  if (cambios.currency !== undefined) payload.currency = cambios.currency;
  if (cambios.currencySymbol !== undefined) payload.currency_symbol = cambios.currencySymbol;
  if (cambios.reserveDays !== undefined) payload.reserve_days = cambios.reserveDays;
  if (cambios.codePrefix !== undefined) payload.code_prefix = cambios.codePrefix.toUpperCase();
  if (cambios.shareTemplate !== undefined) payload.share_template = cambios.shareTemplate;
  if (cambios.shareDepositCents !== undefined)
    payload.share_deposit_cents = cambios.shareDepositCents;
  if (cambios.sellersSeeTotals !== undefined)
    payload.sellers_see_totals = cambios.sellersSeeTotals;
  if (cambios.shalomOriginAgencyId !== undefined)
    payload.shalom_origin_agency_id = cambios.shalomOriginAgencyId;
  if (cambios.defaultPackageType !== undefined)
    payload.default_package_type = cambios.defaultPackageType;
  if (cambios.shippingEnabled !== undefined)
    payload.shipping_enabled = cambios.shippingEnabled;
  if (cambios.whatsappNumber !== undefined)
    payload.whatsapp_number = cambios.whatsappNumber?.trim() || null;
  if (cambios.pickupKey !== undefined) payload.pickup_key = cambios.pickupKey?.trim() || null;
  if (cambios.hdMaxSide !== undefined) payload.hd_max_side = cambios.hdMaxSide;
  if (cambios.logoPath !== undefined) payload.logo_path = cambios.logoPath;
  if (cambios.logoDark !== undefined) payload.logo_dark = cambios.logoDark;
  if (cambios.rotuloLogoPath !== undefined) payload.rotulo_logo_path = cambios.rotuloLogoPath;

  const { error } = await supabase.from('stores').update(payload).eq('id', storeId);
  return { data: null, error: error?.message ?? null };
}

export interface PrendaEnPapelera {
  id: string;
  code: string;
  name: string | null;
  priceCents: number;
  deletedAt: string;
  /** Copia mediana pública de la primera foto que la tenga (null = sin foto). */
  thumbPath: string | null;
  marca: string | null;
  talla: string | null;
}

type Uno<T> = T | T[] | null;
function primero<T>(v: Uno<T>): T | null {
  return Array.isArray(v) ? (v[0] ?? null) : v;
}

/**
 * La papelera se consulta directo sobre `items` porque `items_view`
 * excluye lo borrado a propósito.
 */
export async function listarPapelera(
  supabase: SupabaseClient,
  storeId: string,
): Promise<PrendaEnPapelera[]> {
  const { data } = await supabase
    .from('items')
    .select(
      'id, code, name, price_cents, deleted_at, brands(name), sizes(label), item_photos(position, thumb_path)',
    )
    .eq('store_id', storeId)
    .not('deleted_at', 'is', null)
    .order('deleted_at', { ascending: false });

  type Fila = {
    id: string;
    code: string;
    name: string | null;
    price_cents: number;
    deleted_at: string;
    brands: Uno<{ name: string }>;
    sizes: Uno<{ label: string }>;
    item_photos: { position: number; thumb_path: string | null }[] | null;
  };

  return ((data ?? []) as Fila[]).map((fila) => ({
    id: fila.id,
    code: fila.code,
    name: fila.name,
    priceCents: fila.price_cents,
    deletedAt: fila.deleted_at,
    thumbPath:
      [...(fila.item_photos ?? [])]
        .sort((a, b) => a.position - b.position)
        .find((f) => f.thumb_path)?.thumb_path ?? null,
    marca: primero(fila.brands)?.name ?? null,
    talla: primero(fila.sizes)?.label ?? null,
  }));
}

/**
 * Borrado DEFINITIVO. Solo el dueño (RLS). Primero los archivos de Storage,
 * después la fila: el cascade se lleva las filas de fotos.
 */
export async function borrarDefinitivo(
  supabase: SupabaseClient,
  itemId: string,
): Promise<Resultado<null>> {
  const { data: fotos } = await supabase
    .from('item_photos')
    .select('storage_path, hd_path')
    .eq('item_id', itemId);

  if (fotos && fotos.length > 0) {
    // Las dos copias de cada foto: la normal y, si la tenía, la HD.
    const archivos = fotos.flatMap((f) =>
      f.hd_path ? [f.storage_path, f.hd_path as string] : [f.storage_path],
    );
    await supabase.storage.from('item-photos').remove(archivos);
  }

  const { error } = await supabase.from('items').delete().eq('id', itemId);
  return { data: null, error: error?.message ?? null };
}

export interface Notificacion {
  id: number;
  type: string;
  title: string;
  body: string | null;
  readAt: string | null;
  createdAt: string;
  itemCode: string | null;
}

export async function listarNotificaciones(
  supabase: SupabaseClient,
  storeId: string,
): Promise<Notificacion[]> {
  const { data } = await supabase
    .from('notifications')
    .select('id, type, title, body, read_at, created_at, items(code)')
    .eq('store_id', storeId)
    .order('created_at', { ascending: false })
    .limit(100);

  return (data ?? []).map((fila) => ({
    id: fila.id,
    type: fila.type,
    title: fila.title,
    body: fila.body,
    readAt: fila.read_at,
    createdAt: fila.created_at,
    itemCode: (fila.items as unknown as { code: string } | null)?.code ?? null,
  }));
}

export async function marcarTodasLeidas(
  supabase: SupabaseClient,
  storeId: string,
): Promise<void> {
  await supabase
    .from('notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('store_id', storeId)
    .is('read_at', null);
}

/** URL pública de un logo guardado en el bucket store-logos (es público a propósito). */
export function urlPublicaLogo(supabase: SupabaseClient, path: string | null | undefined): string | null {
  if (!path) return null;
  return supabase.storage.from('store-logos').getPublicUrl(path).data.publicUrl;
}

export interface LogoDeRotulo {
  /** null = la tienda no tiene logo: el rótulo sale sin él (nunca el de otra tienda). */
  logoUrl: string | null;
  /** El rótulo se imprime en blanco y negro: un logo de letras claras sobre negro hay que invertirlo. */
  invertir: boolean;
}

/**
 * Logo para el rótulo del paquete: la variante pensada para imprimir si la
 * tienda la tiene; si no, su logo normal (invertido cuando es de fondo negro).
 */
export async function logoDeRotulo(supabase: SupabaseClient, storeId: string): Promise<LogoDeRotulo> {
  const { data } = await supabase
    .from('stores')
    .select('logo_path, logo_dark, rotulo_logo_path')
    .eq('id', storeId)
    .maybeSingle();

  if (data?.rotulo_logo_path) {
    return { logoUrl: urlPublicaLogo(supabase, data.rotulo_logo_path as string), invertir: false };
  }
  return {
    logoUrl: urlPublicaLogo(supabase, data?.logo_path as string | null),
    invertir: Boolean(data?.logo_dark),
  };
}
