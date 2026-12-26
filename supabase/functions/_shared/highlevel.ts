// Cliente mínimo de la API de HighLevel (LeadConnector) para el agente.
//
// El token es una "Integración privada" de la sub-cuenta (Ajustes →
// Integraciones privadas) y vive como secreto de las Funciones Edge:
// HIGHLEVEL_TOKEN. Nunca se guarda en la base de datos ni en el repo.

import { TIPO_ENVIO, TIPO_LECTURA, textoParaCanal, type Canal } from './canales.ts';

const BASE = 'https://services.leadconnectorhq.com';

export class HighLevelError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function hl<T>(
  path: string,
  init: { method?: string; body?: unknown; version?: string } = {},
): Promise<T> {
  const token = Deno.env.get('HIGHLEVEL_TOKEN');
  if (!token) throw new HighLevelError('Falta el secreto HIGHLEVEL_TOKEN', 500);

  const res = await fetch(`${BASE}${path}`, {
    method: init.method ?? 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      Version: init.version ?? '2021-07-28',
      Accept: 'application/json',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });

  if (!res.ok) {
    const texto = await res.text().catch(() => '');
    // En un 429 se anotan los contadores de HighLevel: si se acabó el cupo
    // del día (daily) o si fueron demasiadas seguidas (ventana de 10 s).
    const cupo =
      res.status === 429
        ? ' [' +
          ['x-ratelimit-daily-remaining', 'x-ratelimit-limit-daily', 'x-ratelimit-remaining', 'x-ratelimit-max', 'x-ratelimit-interval-milliseconds', 'retry-after']
            .map((h) => `${h.replace('x-ratelimit-', '')}=${res.headers.get(h) ?? '-'}`)
            .join(' ') +
          ']'
        : '';
    throw new HighLevelError(`HighLevel ${res.status} en ${path}: ${texto.slice(0, 300)}${cupo}`, res.status);
  }
  return (await res.json()) as T;
}

// ── Conversaciones ─────────────────────────────────────────────────────

export interface Conversacion {
  id: string;
  contactId: string;
  contactName?: string | null;
  fullName?: string | null;
  phone?: string | null;
  lastMessageDate: number;
  lastMessageDirection?: string;
  lastMessageType?: string;
  /** Por dónde se está leyendo este chat. Sin valor = WhatsApp. */
  canal?: Canal;
  lastMessageBody?: string;
  unreadCount?: number;
}

export interface Mensaje {
  id: string;
  direction: 'inbound' | 'outbound';
  body?: string;
  attachments?: string[];
  dateAdded: string;
  messageType?: string;
  source?: string;
}

/** Chats de un canal cuyo último mensaje lo escribió el cliente. */
export async function chatsEsperandoRespuesta(
  locationId: string,
  limite = 20,
  canal: Canal = 'whatsapp',
): Promise<Conversacion[]> {
  const q = new URLSearchParams({
    locationId,
    lastMessageDirection: 'inbound',
    lastMessageType: TIPO_LECTURA[canal],
    sortBy: 'last_message_date',
    sort: 'desc',
    limit: String(limite),
  });
  const data = await hl<{ conversations: Conversacion[] }>(`/conversations/search?${q}`, {
    version: '2021-04-15',
  });
  return (data.conversations ?? []).map((c) => ({ ...c, canal }));
}

/**
 * Una sola consulta para todos los canales (26/12/2026): HighLevel da 10.000
 * consultas al día y el agente hacía 3 (WhatsApp, Instagram, Facebook) cada
 * 15 s ≈ 17.000, así que el cupo se acababa a media mañana. Se piden los
 * últimos chats con mensaje del cliente y se separan aquí por su tipo.
 * Si HighLevel no dijera el tipo de algún chat, se vuelve a las consultas
 * por canal para no perder mensajes.
 */
export async function chatsEsperandoRespuestaTodos(
  locationId: string,
  canales: Canal[],
  limite = 100,
): Promise<Conversacion[]> {
  const q = new URLSearchParams({
    locationId,
    lastMessageDirection: 'inbound',
    sortBy: 'last_message_date',
    sort: 'desc',
    limit: String(limite),
  });
  const data = await hl<{ conversations: Conversacion[] }>(`/conversations/search?${q}`, {
    version: '2021-04-15',
  });
  const lista = data.conversations ?? [];
  if (lista.some((c) => !c.lastMessageType)) {
    console.warn('HighLevel no dijo el tipo de algún chat: consulto por canal');
    return (await Promise.all(canales.map((c) => chatsEsperandoRespuesta(locationId, c === 'whatsapp' ? 60 : 30, c)))).flat();
  }
  const porTipo = new Map(canales.map((c) => [TIPO_LECTURA[c], c] as const));
  return lista.flatMap((c) => {
    const canal = porTipo.get(c.lastMessageType ?? '');
    return canal ? [{ ...c, canal }] : [];
  });
}

/** Chats más recientes de un canal (respondidos o no), para la pantalla Chats. */
export async function chatsRecientes(
  locationId: string,
  limite = 50,
  canal: Canal = 'whatsapp',
): Promise<Conversacion[]> {
  const q = new URLSearchParams({
    locationId,
    lastMessageType: TIPO_LECTURA[canal],
    sortBy: 'last_message_date',
    sort: 'desc',
    limit: String(limite),
  });
  const data = await hl<{ conversations: Conversacion[] }>(`/conversations/search?${q}`, {
    version: '2021-04-15',
  });
  return (data.conversations ?? []).map((c) => ({ ...c, canal }));
}

/** Deja el chat como leído en HighLevel. */
export async function marcarLeido(conversationId: string) {
  return hl(`/conversations/${conversationId}`, {
    method: 'PUT',
    version: '2021-04-15',
    body: { unreadCount: 0 },
  });
}

/** Últimos mensajes de un chat por un canal, del más viejo al más nuevo. */
export async function mensajesDelChat(
  conversationId: string,
  limite = 20,
  canal: Canal = 'whatsapp',
): Promise<Mensaje[]> {
  const q = new URLSearchParams({ limit: String(limite), type: TIPO_LECTURA[canal] });
  const data = await hl<{ messages: { messages: Mensaje[] } }>(
    `/conversations/${conversationId}/messages?${q}`,
    { version: '2021-04-15' },
  );
  return [...(data.messages?.messages ?? [])].sort(
    (a, b) => new Date(a.dateAdded).getTime() - new Date(b.dateAdded).getTime(),
  );
}

export function enviarWhatsApp(contactId: string, mensaje: string) {
  return enviarPorCanal(contactId, mensaje, 'whatsapp');
}

/** Responde por el mismo lado por donde escribió el cliente. */
export async function enviarPorCanal(contactId: string, mensaje: string, canal: Canal) {
  return hl<{ messageId?: string; conversationId?: string }>('/conversations/messages', {
    method: 'POST',
    version: '2021-04-15',
    body: { type: TIPO_ENVIO[canal], contactId, message: textoParaCanal(mensaje, canal) },
  });
}

// ── Contactos y oportunidades ──────────────────────────────────────────

export async function agregarEtiquetas(contactId: string, tags: string[]) {
  return hl(`/contacts/${contactId}/tags`, { method: 'POST', body: { tags } });
}

interface CampoPersonalizado {
  id: string;
  fieldKey: string;
}

/**
 * Llena campos personalizados del contacto buscándolos por su clave
 * (p. ej. "contact.prenda_reservada"). Los que no existan se ignoran.
 */
export async function llenarCampos(
  locationId: string,
  contactId: string,
  valores: Record<string, string | number>,
) {
  const data = await hl<{ customFields: CampoPersonalizado[] }>(
    `/locations/${locationId}/customFields?model=contact`,
  );
  const porClave = new Map((data.customFields ?? []).map((c) => [c.fieldKey, c.id]));
  const customFields = Object.entries(valores)
    .filter(([clave]) => porClave.has(clave))
    .map(([clave, valor]) => ({ id: porClave.get(clave)!, field_value: valor }));
  if (customFields.length === 0) return;
  await hl(`/contacts/${contactId}`, { method: 'PUT', body: { customFields } });
}

/** Mueve (o crea) la oportunidad del contacto a una etapa del embudo. */
export async function moverOportunidad(params: {
  locationId: string;
  pipelineId: string;
  stageId: string;
  contactId: string;
  nombre: string;
  monto?: number;
}) {
  return hl('/opportunities/upsert', {
    method: 'POST',
    body: {
      locationId: params.locationId,
      pipelineId: params.pipelineId,
      pipelineStageId: params.stageId,
      contactId: params.contactId,
      name: params.nombre,
      status: 'open',
      ...(params.monto != null ? { monetaryValue: params.monto } : {}),
    },
  });
}

// ── Oportunidades de una etapa (para el resumen diario) ───────────────

export interface Oportunidad {
  id: string;
  name: string;
  monetaryValue?: number;
  lastStageChangeAt?: string;
  createdAt?: string;
  contact?: { name?: string; phone?: string };
}

/** Oportunidades abiertas en una etapa del embudo (máx. 100). */
export async function oportunidadesEnEtapa(locationId: string, pipelineId: string, stageId: string) {
  const q = new URLSearchParams({
    location_id: locationId,
    pipeline_id: pipelineId,
    pipeline_stage_id: stageId,
    status: 'open',
    limit: '100',
  });
  const r = await hl<{ opportunities?: Oportunidad[] }>(`/opportunities/search?${q}`);
  return r.opportunities ?? [];
}

// ── Contactos con una etiqueta (para la promo de acumulados) ──────────

export interface ContactoHL {
  id: string;
  firstName?: string | null;
  contactName?: string | null;
  phone?: string | null;
  tags?: string[];
}

/** Contactos que tienen una etiqueta (hasta 500, de 100 en 100). */
export async function contactosConEtiqueta(locationId: string, etiqueta: string) {
  const todos: ContactoHL[] = [];
  for (let pagina = 1; pagina <= 5; pagina++) {
    const r = await hl<{ contacts?: ContactoHL[] }>('/contacts/search', {
      method: 'POST',
      body: {
        locationId,
        page: pagina,
        pageLimit: 100,
        filters: [{ field: 'tags', operator: 'eq', value: etiqueta }],
      },
    });
    const lote = r.contacts ?? [];
    todos.push(...lote);
    if (lote.length < 100) break;
  }
  // Por si el filtro de la API es aproximado: confirmar la etiqueta.
  return todos.filter((c) => (c.tags ?? []).some((t) => t.toLowerCase() === etiqueta.toLowerCase()));
}

/** Id del chat de un contacto (el más reciente), o null. */
export async function conversacionDeContacto(locationId: string, contactId: string) {
  const q = new URLSearchParams({ locationId, contactId, limit: '1' });
  const r = await hl<{ conversations?: Array<{ id: string; lastMessageDate?: number }> }>(
    `/conversations/search?${q}`,
    { version: '2021-04-15' },
  );
  return r.conversations?.[0] ?? null;
}

// ── Social Planner: publicar en Instagram (26/12/2026) ─────────────────
// La documentación dice 'v4', pero HighLevel responde «v4 is documented but not available yet. Use Version: v3» (26/12/2026).

export interface CuentaSocial {
  id: string;
  name: string;
  platform: string;
  type?: string;
  isExpired?: boolean;
  active?: boolean;
}

export async function cuentasSociales(locationId: string): Promise<CuentaSocial[]> {
  const r = await hl<{ results?: { accounts?: CuentaSocial[] } }>(`/social-media-posting/${locationId}/accounts`, {
    version: 'v3',
  });
  return r.results?.accounts ?? [];
}

/** Un usuario de la sub-cuenta (HighLevel lo pide para publicar, no para borradores). */
export async function usuarioDeLaSubcuenta(locationId: string): Promise<string | null> {
  try {
    const r = await hl<{ users?: Array<{ id: string; deleted?: boolean }> }>(
      `/users/?locationId=${encodeURIComponent(locationId)}`,
    );
    const u = (r.users ?? []).find((x) => !x.deleted);
    if (u?.id) return u.id;
  } catch {
    // Sin permiso para ver usuarios: se busca en las publicaciones anteriores.
  }
  try {
    const r = await hl<{ results?: { posts?: Array<{ createdBy?: string; userId?: string }> } }>(
      `/social-media-posting/${locationId}/posts/list`,
      { method: 'POST', body: { type: 'all', skip: '0', limit: '20', includeUsers: 'true' }, version: 'v3' },
    );
    const p = (r.results?.posts ?? []).find((x) => /^[a-f0-9]{24}$/i.test(x.createdBy ?? x.userId ?? ''));
    return p ? (p.createdBy ?? p.userId ?? null) : null;
  } catch {
    return null;
  }
}

export interface PublicacionSocial {
  accountIds: string[];
  summary: string;
  media: Array<{ url: string; type: 'image/jpeg' | 'image/png' }>;
  status: 'draft' | 'published';
  userId?: string;
}

/** Crea la publicación y devuelve su id en HighLevel. */
export async function crearPublicacionSocial(locationId: string, post: PublicacionSocial): Promise<string | null> {
  const r = await hl<{ results?: { post?: { _id?: string; id?: string } }; post?: { _id?: string; id?: string } }>(
    `/social-media-posting/${locationId}/posts`,
    { method: 'POST', body: { type: 'post', ...post }, version: 'v3' },
  );
  const p = r.results?.post ?? r.post;
  return p?._id ?? p?.id ?? null;
}

export async function borrarPublicacionSocial(locationId: string, postId: string) {
  await hl(`/social-media-posting/${locationId}/posts/${postId}`, { method: 'DELETE', version: 'v3' });
}
