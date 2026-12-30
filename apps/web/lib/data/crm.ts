import type { SupabaseClient } from '@supabase/supabase-js';

import type { Origen } from '@/lib/anuncios';
import { numeroParaWhatsApp } from '@/lib/recordatorios';

import type { Resultado } from './mutations';

/**
 * CRM: la sección Clientes como reemplazo de HighLevel.
 *
 * Dos listas distintas:
 *  · Clientes   → ya compraron (tabla `customers`, vista `clientes_crm`).
 *  · Interesados → escribieron pero nunca compraron. Vienen de los contactos
 *    que se trajeron de HighLevel (`hl_contactos` sin cliente enlazado).
 *
 * "Recurrente", "nuevo" y "dormido" no se guardan: salen de los pedidos.
 */

/** Días sin comprar para considerar a un cliente "dormido". Igual que en `crm_resumen`. */
export const DIAS_DORMIDO = 30;
export const POR_PAGINA = 100;

export type Segmento =
  | 'todos'
  | 'recurrentes'
  | 'una'
  | 'nuevos'
  | 'dormidos'
  | 'anuncio'
  | 'interesados';

export const SEGMENTOS: { id: Segmento; etiqueta: string }[] = [
  { id: 'todos', etiqueta: 'Todos' },
  { id: 'recurrentes', etiqueta: '🔁 Recurrentes' },
  { id: 'una', etiqueta: '1 compra' },
  { id: 'nuevos', etiqueta: '🆕 Nuevos' },
  { id: 'dormidos', etiqueta: '😴 Dormidos' },
  { id: 'anuncio', etiqueta: '📣 De anuncio' },
  { id: 'interesados', etiqueta: '👀 Interesados' },
];

export function aSegmento(valor: string | undefined): Segmento {
  return SEGMENTOS.some((s) => s.id === valor) ? (valor as Segmento) : 'todos';
}

export interface ResumenCrm {
  clientes: number;
  recurrentes: number;
  unaCompra: number;
  nuevos: number;
  dormidos: number;
  anuncio: number;
  interesados: number;
  /** Etiquetas que ya se usan en la tienda, de la más usada a la menos. */
  etiquetas: string[];
}

export async function resumenCrm(supabase: SupabaseClient, storeId: string): Promise<ResumenCrm> {
  const { data } = await supabase.rpc('crm_resumen', { p_store: storeId });
  const r = (data ?? {}) as Record<string, unknown>;
  const n = (k: string) => Number(r[k] ?? 0);
  return {
    clientes: n('clientes'),
    recurrentes: n('recurrentes'),
    unaCompra: n('una_compra'),
    nuevos: n('nuevos'),
    dormidos: n('dormidos'),
    anuncio: n('anuncio'),
    interesados: n('interesados'),
    etiquetas: Array.isArray(r.etiquetas) ? (r.etiquetas as string[]) : [],
  };
}

export function cuentaDeSegmento(resumen: ResumenCrm, segmento: Segmento): number {
  switch (segmento) {
    case 'todos':
      return resumen.clientes;
    case 'recurrentes':
      return resumen.recurrentes;
    case 'una':
      return resumen.unaCompra;
    case 'nuevos':
      return resumen.nuevos;
    case 'dormidos':
      return resumen.dormidos;
    case 'anuncio':
      return resumen.anuncio;
    case 'interesados':
      return resumen.interesados;
  }
}

// ── Clientes ──────────────────────────────────────────────────────────

export interface ClienteCrm {
  id: string;
  fullName: string;
  docType: string;
  docNumber: string | null;
  phone: string | null;
  notes: string | null;
  etiquetas: string[];
  pedidos: number;
  primeraCompra: string | null;
  ultimaCompra: string | null;
  origen: Origen | null;
}

const COLUMNAS =
  'id, full_name, doc_type, doc_number, phone, notes, etiquetas, pedidos, primera_compra, ultima_compra, origen';

function mapCliente(f: Record<string, unknown>): ClienteCrm {
  return {
    id: f.id as string,
    fullName: f.full_name as string,
    docType: f.doc_type as string,
    docNumber: (f.doc_number as string) ?? null,
    phone: (f.phone as string) ?? null,
    notes: (f.notes as string) ?? null,
    etiquetas: (f.etiquetas as string[]) ?? [],
    pedidos: (f.pedidos as number) ?? 0,
    primeraCompra: (f.primera_compra as string) ?? null,
    ultimaCompra: (f.ultima_compra as string) ?? null,
    origen: (f.origen as Origen) ?? null,
  };
}

/** Quita lo que rompería el filtro `or(...)` de PostgREST. */
function limpiar(termino: string): string {
  return termino.trim().replace(/[,()"\\*%]/g, ' ').trim();
}

function haceDias(dias: number): string {
  return new Date(Date.now() - dias * 86_400_000).toISOString();
}

export interface Pagina<T> {
  filas: T[];
  hayMas: boolean;
}

export async function listarClientesCrm(
  supabase: SupabaseClient,
  storeId: string,
  filtro: { segmento: Segmento; etiqueta?: string; q?: string; pagina?: number },
): Promise<Pagina<ClienteCrm>> {
  const pagina = Math.max(1, filtro.pagina ?? 1);
  const desde = (pagina - 1) * POR_PAGINA;

  let query = supabase.from('clientes_crm').select(COLUMNAS).eq('store_id', storeId);

  switch (filtro.segmento) {
    case 'recurrentes':
      query = query.gte('pedidos', 2);
      break;
    case 'una':
      query = query.eq('pedidos', 1);
      break;
    case 'nuevos':
      query = query.gt('primera_compra', haceDias(DIAS_DORMIDO));
      break;
    case 'dormidos':
      query = query.gte('pedidos', 1).lt('ultima_compra', haceDias(DIAS_DORMIDO));
      break;
    case 'anuncio':
      query = query.eq('origen', 'anuncio');
      break;
  }
  if (filtro.etiqueta) query = query.contains('etiquetas', [filtro.etiqueta]);

  const q = limpiar(filtro.q ?? '');
  if (q) query = query.or(`full_name.ilike.*${q}*,doc_number.ilike.*${q}*,phone.ilike.*${q}*`);

  // Los que recién llegaron, por fecha; el resto, los mejores clientes primero.
  query =
    filtro.segmento === 'nuevos' || filtro.segmento === 'una'
      ? query.order('ultima_compra', { ascending: false, nullsFirst: false })
      : query
          .order('pedidos', { ascending: false })
          .order('ultima_compra', { ascending: false, nullsFirst: false });

  // Se pide una fila de más para saber si hay otra página.
  const { data } = await query.order('id').range(desde, desde + POR_PAGINA);
  const filas = (data ?? []).map((f) => mapCliente(f as Record<string, unknown>));
  return { filas: filas.slice(0, POR_PAGINA), hayMas: filas.length > POR_PAGINA };
}

export async function getClienteCrm(supabase: SupabaseClient, id: string): Promise<ClienteCrm | null> {
  const { data } = await supabase.from('clientes_crm').select(COLUMNAS).eq('id', id).maybeSingle();
  return data ? mapCliente(data as Record<string, unknown>) : null;
}

/** Deja la etiqueta sin espacios de más y corta. Respeta mayúsculas: "VIP", "talla XL". */
export function normalizarEtiqueta(texto: string): string {
  return texto.trim().replace(/\s+/g, ' ').slice(0, 30);
}

/** Sin repetidas, aunque cambien las mayúsculas ("vip" y "VIP" son la misma). */
export function sinRepetidas(etiquetas: string[]): string[] {
  const vistas = new Set<string>();
  return etiquetas.map(normalizarEtiqueta).filter((e) => {
    const clave = e.toLowerCase();
    if (!e || vistas.has(clave)) return false;
    vistas.add(clave);
    return true;
  });
}

export async function guardarEtiquetas(
  supabase: SupabaseClient,
  clienteId: string,
  etiquetas: string[],
): Promise<Resultado<null>> {
  const unicas = sinRepetidas(etiquetas);
  const { error } = await supabase.from('customers').update({ etiquetas: unicas }).eq('id', clienteId);
  return { data: null, error: error?.message ?? null };
}

export async function guardarNota(
  supabase: SupabaseClient,
  clienteId: string,
  nota: string,
): Promise<Resultado<null>> {
  const { error } = await supabase
    .from('customers')
    .update({ notes: nota.trim() || null })
    .eq('id', clienteId);
  return { data: null, error: error?.message ?? null };
}

export interface FotoComprada {
  url: string;
  pedido: string;
}

/**
 * Lo que compró: las capturas que el cliente subió al registrar cada pedido.
 * Es la única constancia de qué prendas se llevó, porque casi ningún pedido
 * tiene prendas enlazadas.
 */
export async function fotosCompradas(
  supabase: SupabaseClient,
  storeId: string,
  clienteId: string,
  maxPedidos = 12,
): Promise<FotoComprada[]> {
  const { data: pedidos } = await supabase
    .from('orders')
    .select('id, code')
    .eq('store_id', storeId)
    .eq('customer_id', clienteId)
    .neq('status', 'cancelled')
    .order('created_at', { ascending: false })
    .limit(maxPedidos);
  if (!pedidos?.length) return [];

  const porPedido = await Promise.all(
    pedidos.map(async (p) => {
      const { data } = await supabase.storage.from('order-photos').list(`${storeId}/${p.id}`, {
        sortBy: { column: 'name', order: 'asc' },
      });
      return (data ?? [])
        .filter((f) => f.id)
        .map((f) => ({ ruta: `${storeId}/${p.id}/${f.name}`, pedido: p.code as string }));
    }),
  );
  const todas = porPedido.flat();
  if (todas.length === 0) return [];

  const { data: firmadas } = await supabase.storage
    .from('order-photos')
    .createSignedUrls(todas.map((t) => t.ruta), 3600);
  return (firmadas ?? [])
    .map((u, i) => ({ url: u.signedUrl as string, pedido: todas[i]?.pedido ?? '' }))
    .filter((f) => f.url);
}

// ── Interesados ───────────────────────────────────────────────────────

export type CanalContacto = 'whatsapp' | 'instagram' | 'facebook' | 'otro';

export interface Interesado {
  id: string;
  nombre: string | null;
  telefono: string | null;
  etiquetas: string[];
  llego: string | null;
  canal: CanalContacto;
  deAnuncio: boolean;
}

export const ETIQUETA_CANAL: Record<CanalContacto, string> = {
  whatsapp: 'WhatsApp',
  instagram: 'Instagram',
  facebook: 'Facebook',
  otro: 'Contacto',
};

function aCanal(medio: unknown): CanalContacto {
  const m = String(medio ?? '');
  if (m.startsWith('whatsapp')) return 'whatsapp';
  if (m === 'instagram') return 'instagram';
  if (m === 'facebook') return 'facebook';
  return 'otro';
}

export async function listarInteresados(
  supabase: SupabaseClient,
  storeId: string,
  filtro: { q?: string; pagina?: number },
): Promise<Pagina<Interesado>> {
  const pagina = Math.max(1, filtro.pagina ?? 1);
  const desde = (pagina - 1) * POR_PAGINA;

  let query = supabase
    .from('hl_contactos')
    .select(
      'hl_contact_id, nombre, telefono, etiquetas, creado_en_hl, medio:datos->attributionSource->>medium, fuente:datos->attributionSource->>sessionSource',
    )
    .eq('store_id', storeId)
    .is('customer_id', null);

  const q = limpiar(filtro.q ?? '');
  // Sin nombre ni celular no hay nada que mostrar ni a quién escribirle.
  query = q
    ? query.or(`nombre.ilike.*${q}*,telefono.ilike.*${q}*`)
    : query.or('nombre.not.is.null,telefono.not.is.null');

  const { data } = await query
    .order('creado_en_hl', { ascending: false, nullsFirst: false })
    .order('hl_contact_id')
    .range(desde, desde + POR_PAGINA);

  const filas = ((data ?? []) as Record<string, unknown>[]).map((f) => {
    const etiquetas = (f.etiquetas as string[]) ?? [];
    return {
      id: f.hl_contact_id as string,
      nombre: (f.nombre as string) ?? null,
      telefono: (f.telefono as string) ?? null,
      etiquetas,
      llego: (f.creado_en_hl as string) ?? null,
      canal: aCanal(f.medio),
      deAnuncio: etiquetas.includes('anuncio-meta') || f.fuente === 'Paid Social',
    } satisfies Interesado;
  });
  return { filas: filas.slice(0, POR_PAGINA), hayMas: filas.length > POR_PAGINA };
}

// ── Compartido ────────────────────────────────────────────────────────

/** Link para abrirle el chat de WhatsApp. Sin texto: lo escribe el dueño. */
export function linkWhatsAppCliente(telefono: string | null): string | null {
  const numero = numeroParaWhatsApp(telefono ?? '');
  return numero.length >= 9 ? `https://wa.me/${numero}` : null;
}

export type EstadoCliente = 'recurrente' | 'nuevo' | 'dormido';

/** Las marcas automáticas de un cliente, según sus pedidos. */
export function estadosDe(c: Pick<ClienteCrm, 'pedidos' | 'primeraCompra' | 'ultimaCompra'>): EstadoCliente[] {
  const limite = Date.now() - DIAS_DORMIDO * 86_400_000;
  const estados: EstadoCliente[] = [];
  if (c.pedidos >= 2) estados.push('recurrente');
  if (c.primeraCompra && new Date(c.primeraCompra).getTime() > limite) estados.push('nuevo');
  if (c.pedidos >= 1 && c.ultimaCompra && new Date(c.ultimaCompra).getTime() < limite) estados.push('dormido');
  return estados;
}

export const ETIQUETA_ESTADO: Record<EstadoCliente, string> = {
  recurrente: '🔁 Recurrente',
  nuevo: '🆕 Nuevo',
  dormido: '😴 Dormido',
};

export const ORIGEN_CORTO: Record<Origen, string> = {
  anuncio: '📣 Anuncio',
  grupo: '👥 Grupo',
  amigo: '🤝 Amigo',
  tiktok: '🎵 TikTok',
  otro: 'Otro',
};
