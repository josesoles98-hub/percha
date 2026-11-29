import type { SupabaseClient } from '@supabase/supabase-js';
import {
  parseSearchQuery,
  type Item,
  type ItemGender,
  type ItemStatus,
  type StoreSettings,
} from '@percha/core';

import { fotoPortada, urlMediana } from '../fotos';
import { compararTallas } from '../tallas';
import { ITEM_COLUMNS, mapItem, type ItemRow } from './mappers';

/**
 * Consultas del inventario.
 *
 * Reciben el cliente de Supabase como parámetro en lugar de crearlo dentro:
 * así las mismas funciones sirven en el servidor (RSC) y en el navegador, sin
 * duplicar lógica.
 */

export interface Catalogos {
  brands: Array<{ id: string; name: string; useCount: number }>;
  sizes: Array<{ id: string; label: string; group: string }>;
  categories: Array<{ id: string; name: string; emoji: string | null }>;
  colors: Array<{ id: string; name: string; hex: string | null }>;
}

export interface Membresia {
  storeId: string;
  role: 'owner' | 'seller';
  store: StoreSettings;
}

export type Orden = 'recientes' | 'precio_asc' | 'precio_desc' | 'vencimiento';

export interface Filtros {
  /** Lo que el usuario escribió en el buscador. */
  q?: string;
  status?: ItemStatus | 'all';
  brandId?: string | null;
  sizeId?: string | null;
  categoryId?: string | null;
  colorId?: string | null;
  gender?: ItemGender | null;
  /** En centavos. */
  precioMin?: number | null;
  precioMax?: number | null;
  /** Solo las de los últimos 7 días. */
  nuevas?: boolean;
  /** Solo las que tienen foto con modelo. */
  conModelo?: boolean;
  /** Tipo de prenda que vio la IA ('polera', 'casaca'…); 'otro' = sin tipo. */
  tipo?: string | null;
  /** Solo las disponibles a las que les falta precio o talla. */
  porCompletar?: boolean;
  orden?: Orden;
}

export interface ListarOpciones {
  storeId: string;
  /** Cursor: `created_at` del último elemento cargado (orden por recientes). */
  cursor?: string | null;
  /** Desplazamiento, para las ordenaciones que no admiten cursor. */
  offset?: number | null;
  limit?: number;
  filtros?: Filtros;
  /** Tallas del catálogo, para reconocer 'L' o '32' en el buscador. */
  tallas?: readonly string[];
}

export interface Pagina {
  items: Item[];
  /** Cursor para la siguiente página; null si ya no hay más. */
  nextCursor: string | null;
  /** Desplazamiento para la siguiente página; null si ya no hay más. */
  nextOffset: number | null;
}

/**
 * Limpia un valor antes de meterlo en la cadena de `.or()`.
 *
 * PostgREST separa las condiciones por comas y agrupa con paréntesis, así
 * que esos caracteres romperían la consulta. No es un riesgo de inyección
 * SQL (el cliente parametriza), pero sí de que la búsqueda falle con un 400
 * en cuanto alguien escriba una coma.
 */
function limpiarParaOr(valor: string): string {
  return valor.replace(/[,()"\\*]/g, ' ').trim();
}

export async function listarPrendas(
  supabase: SupabaseClient,
  { storeId, cursor = null, offset = null, limit = 30, filtros = {}, tallas }: ListarOpciones,
): Promise<Pagina> {
  const {
    q = '',
    status = 'all',
    brandId,
    sizeId,
    categoryId,
    colorId,
    gender,
    precioMin,
    precioMax,
    nuevas,
    conModelo,
    tipo,
    porCompletar,
    orden = 'recientes',
  } = filtros;

  let query = supabase.from('items_view').select(ITEM_COLUMNS).eq('store_id', storeId);

  // ── Filtros ────────────────────────────────────────────────────────
  if (status !== 'all') query = query.eq('effective_status', status);
  if (brandId) query = query.eq('brand_id', brandId);
  if (sizeId) query = query.eq('size_id', sizeId);
  if (categoryId) query = query.eq('category_id', categoryId);
  if (colorId) query = query.eq('color_id', colorId);
  if (gender) query = query.eq('gender', gender);
  if (typeof precioMin === 'number') query = query.gte('price_cents', precioMin);
  if (typeof precioMax === 'number') query = query.lte('price_cents', precioMax);

  if (conModelo) query = query.eq('con_modelo', true);

  if (tipo === 'otro') query = query.or('ai_tipo.is.null,ai_tipo.eq.otro');
  else if (tipo) query = query.eq('ai_tipo', limpiarParaOr(tipo));

  if (porCompletar) {
    query = query.eq('effective_status', 'available').or('price_cents.eq.0,size_id.is.null');
  }

  if (nuevas) {
    const hace7dias = new Date();
    hace7dias.setDate(hace7dias.getDate() - 7);
    query = query.gte('created_at', hace7dias.toISOString());
  }

  // ── Búsqueda ───────────────────────────────────────────────────────
  // Se usa ILIKE sobre las columnas de la vista, no el `search_vector`,
  // porque hace falta buscar también por marca, categoría y color, que
  // viven en otras tablas y no caben en una columna generada. El índice
  // trigram de `items` acelera los ILIKE con comodín inicial sobre nombre
  // y código. Si el inventario llegara a decenas de miles de prendas,
  // tocaría mantener un vector de búsqueda con trigger que incluya el
  // nombre de la marca.
  const intent = parseSearchQuery(q, tallas ? { tallas } : {});

  if (!intent.vacio) {
    const condiciones: string[] = [];

    if (intent.code) condiciones.push(`code.eq.${intent.code}`);
    if (intent.codeDigits) condiciones.push(`code.ilike.*${intent.codeDigits}`);
    if (intent.priceCents !== null) condiciones.push(`price_cents.eq.${intent.priceCents}`);
    if (intent.sizeLabel) condiciones.push(`size_label.ilike.${limpiarParaOr(intent.sizeLabel)}`);

    if (intent.text) {
      // Cada palabra tiene que aparecer en algún dato de la prenda, incluida
      // la descripción que la IA sacó de la foto: así "polera gris nike"
      // encuentra la polera aunque nadie le haya escrito nombre ni color.
      const palabras = limpiarParaOr(intent.text).split(/\s+/).filter(Boolean).slice(0, 6);
      const porPalabra = palabras.map((palabra) =>
        [
          `name.ilike.*${palabra}*`,
          `brand_name.ilike.*${palabra}*`,
          `category_name.ilike.*${palabra}*`,
          `color_name.ilike.*${palabra}*`,
          `description.ilike.*${palabra}*`,
          `ai_desc.ilike.*${palabra}*`,
          `size_label.ilike.${palabra}`,
        ].join(','),
      );
      if (porPalabra.length === 1) condiciones.push(porPalabra[0]!);
      else if (porPalabra.length > 1) condiciones.push(`and(${porPalabra.map((c) => `or(${c})`).join(',')})`);
    }

    if (condiciones.length > 0) query = query.or(condiciones.join(','));
  }

  // ── Orden y paginación ─────────────────────────────────────────────
  // El orden por recientes usa cursor: con offset, subir una prenda
  // mientras haces scroll desplaza las filas y acabas viendo duplicados.
  // Las demás ordenaciones no tienen una clave estable equivalente, así
  // que usan offset; el riesgo ahí es mucho menor porque no se insertan
  // prendas en mitad de la lista.
  const usaCursor = orden === 'recientes';

  switch (orden) {
    case 'precio_asc':
      query = query.order('price_cents', { ascending: true }).order('created_at', { ascending: false });
      break;
    case 'precio_desc':
      query = query.order('price_cents', { ascending: false }).order('created_at', { ascending: false });
      break;
    case 'vencimiento':
      query = query
        .order('reserve_expires_at', { ascending: true, nullsFirst: false })
        .order('created_at', { ascending: false });
      break;
    default:
      query = query.order('created_at', { ascending: false });
  }

  if (usaCursor) {
    if (cursor) query = query.lt('created_at', cursor);
    query = query.limit(limit);
  } else {
    const desde = offset ?? 0;
    query = query.range(desde, desde + limit - 1);
  }

  const { data, error } = await query;
  if (error) throw new Error(`No se pudo cargar el inventario: ${error.message}`);

  const rows = (data ?? []) as unknown as ItemRow[];
  const items = rows.map(mapItem);
  const hayMas = rows.length === limit;

  return {
    items,
    nextCursor: hayMas && usaCursor ? (rows[rows.length - 1]?.created_at ?? null) : null,
    nextOffset: hayMas && !usaCursor ? (offset ?? 0) + limit : null,
  };
}

export async function getPrendaPorCodigo(
  supabase: SupabaseClient,
  storeId: string,
  code: string,
): Promise<Item | null> {
  const { data, error } = await supabase
    .from('items_view')
    .select(ITEM_COLUMNS)
    .eq('store_id', storeId)
    .eq('code', code.toUpperCase())
    .maybeSingle();

  if (error || !data) return null;
  return mapItem(data as unknown as ItemRow);
}

export async function getCatalogos(
  supabase: SupabaseClient,
  storeId: string,
): Promise<Catalogos> {
  const [brands, sizes, categories, colors] = await Promise.all([
    supabase
      .from('brands')
      .select('id, name, use_count')
      .eq('store_id', storeId)
      .eq('archived', false)
      .order('use_count', { ascending: false })
      .order('name'),
    supabase
      .from('sizes')
      .select('id, label, group_name')
      .eq('store_id', storeId)
      .eq('archived', false)
      .order('group_name')
      .order('position'),
    supabase
      .from('categories')
      .select('id, name, emoji')
      .eq('store_id', storeId)
      .eq('archived', false)
      .order('position'),
    supabase.from('colors').select('id, name, hex').eq('store_id', storeId).order('position'),
  ]);

  return {
    brands: (brands.data ?? []).map((b) => ({ id: b.id, name: b.name, useCount: b.use_count })),
    // Cada grupo (ropa, pantalón, calzado) en orden natural de talla.
    sizes: (sizes.data ?? [])
      .map((s) => ({ id: s.id, label: s.label, group: s.group_name }))
      .sort((a, b) => a.group.localeCompare(b.group) || compararTallas(a.label, b.label)),
    categories: (categories.data ?? []).map((c) => ({ id: c.id, name: c.name, emoji: c.emoji })),
    colors: (colors.data ?? []).map((c) => ({ id: c.id, name: c.name, hex: c.hex })),
  };
}

/** Resumen del inventario por tipo de prenda (pestañas con su conteo). */
export interface ResumenTipo {
  tipo: string;
  total: number;
  disponibles: number;
  reservadas: number;
  vendidas: number;
  porCompletar: number;
  conModelo: number;
}

export async function resumenPorTipo(supabase: SupabaseClient, storeId: string): Promise<ResumenTipo[]> {
  const { data, error } = await supabase.rpc('inventario_por_tipo', { p_store_id: storeId });
  if (error || !data) return [];
  return (data as Array<Record<string, unknown>>).map((f) => ({
    tipo: f.tipo as string,
    total: Number(f.total ?? 0),
    disponibles: Number(f.disponibles ?? 0),
    reservadas: Number(f.reservadas ?? 0),
    vendidas: Number(f.vendidas ?? 0),
    porCompletar: Number(f.por_completar ?? 0),
    conModelo: Number(f.con_modelo ?? 0),
  }));
}

/**
 * URL de la foto principal de cada prenda, por id de prenda.
 *
 * Usa la copia mediana pública (liviana, con caché) y solo firma la foto
 * normal de las prendas que todavía no tienen esa copia.
 */
export async function urlsDePortada(
  supabase: SupabaseClient,
  items: ReadonlyArray<Pick<Item, 'id' | 'photos'>>,
): Promise<Record<string, string>> {
  const urls: Record<string, string> = {};
  const porFirmar = new Map<string, string>();

  for (const item of items) {
    const foto = fotoPortada(item);
    if (!foto) continue;
    const mediana = urlMediana(foto.thumb);
    if (mediana) urls[item.id] = mediana;
    else porFirmar.set(foto.path, item.id);
  }

  if (porFirmar.size > 0) {
    const firmadas = await firmarFotos(supabase, [...porFirmar.keys()]);
    for (const [ruta, url] of firmadas) {
      const id = porFirmar.get(ruta);
      if (id) urls[id] = url;
    }
  }
  return urls;
}

/**
 * URLs firmadas de las fotos.
 *
 * El bucket es privado: nadie puede ver una foto adivinando la URL. Las
 * firmas duran una hora, tiempo de sobra para una sesión de navegación.
 */
export async function firmarFotos(
  supabase: SupabaseClient,
  paths: string[],
  segundos = 3600,
): Promise<Map<string, string>> {
  const urls = new Map<string, string>();
  if (paths.length === 0) return urls;

  const { data, error } = await supabase.storage
    .from('item-photos')
    .createSignedUrls(paths, segundos);

  if (error || !data) return urls;

  for (const entry of data) {
    if (entry.signedUrl && entry.path) urls.set(entry.path, entry.signedUrl);
  }
  return urls;
}
