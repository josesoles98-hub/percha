// Cliente mínimo de la API Graph de Meta para los comentarios de los anuncios,
// las publicaciones y los reels.
//
// La llave es el token de un "usuario del sistema" del portfolio comercial
// (Configuración del negocio → Usuarios del sistema) con acceso a la página,
// al Instagram y a la cuenta publicitaria. Vive como secreto de las
// Funciones Edge: META_TOKEN. Nunca se guarda en la base de datos ni en el repo.
//
// Permisos que necesita: ads_read, pages_show_list, pages_read_engagement,
// pages_read_user_content,
// pages_manage_engagement, pages_messaging, instagram_basic,
// instagram_manage_comments, instagram_manage_messages, business_management.

const GRAPH = 'https://graph.facebook.com/v23.0';

export class MetaError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export function hayLlaveDeMeta() {
  return Boolean(Deno.env.get('META_TOKEN'));
}

async function graph<T>(
  ruta: string,
  opciones: { token?: string; params?: Record<string, string>; metodo?: 'GET' | 'POST'; cuerpo?: unknown } = {},
): Promise<T> {
  const token = opciones.token ?? Deno.env.get('META_TOKEN');
  if (!token) throw new MetaError('Falta la llave de Meta (secreto META_TOKEN)', 500);

  const url = new URL(`${GRAPH}/${ruta.replace(/^\//, '')}`);
  for (const [k, v] of Object.entries(opciones.params ?? {})) url.searchParams.set(k, v);

  const res = await fetch(url, {
    method: opciones.metodo ?? 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      ...(opciones.cuerpo ? { 'Content-Type': 'application/json' } : {}),
    },
    body: opciones.cuerpo ? JSON.stringify(opciones.cuerpo) : undefined,
  });
  const datos = await res.json().catch(() => ({}));
  if (!res.ok || datos?.error) {
    const msg = datos?.error?.message ?? `HTTP ${res.status}`;
    throw new MetaError(`Meta: ${msg}`, res.status);
  }
  return datos as T;
}

// ── Página e Instagram ─────────────────────────────────────────────────

const tokensDePagina = new Map<string, string>();

/** Token de la página (para responder en Facebook y mandar mensajes privados). */
export async function tokenDePagina(pageId: string) {
  const guardado = tokensDePagina.get(pageId);
  if (guardado) return guardado;
  const r = await graph<{ access_token?: string }>(pageId, { params: { fields: 'access_token' } });
  if (!r.access_token) throw new MetaError('La llave no tiene acceso a la página', 403);
  tokensDePagina.set(pageId, r.access_token);
  return r.access_token;
}

export async function usuarioDeInstagram(igUserId: string) {
  const r = await graph<{ username?: string }>(igUserId, { params: { fields: 'username' } });
  return r.username ?? '';
}

// ── Anuncios activos ───────────────────────────────────────────────────

export interface AnuncioActivo {
  id: string;
  nombre: string;
  /** Publicación de Facebook del anuncio ("idPagina_idPost"). */
  fbPostId: string | null;
  /** Medio de Instagram del anuncio. */
  igMediaId: string | null;
}

export async function cuentaPublicitaria(cuenta: string | null) {
  if (cuenta) return cuenta.replace(/^act_/, '');
  const r = await graph<{ data: { account_id: string }[] }>('me/adaccounts', {
    params: { fields: 'account_id', limit: '5' },
  });
  const primera = r.data?.[0]?.account_id;
  if (!primera) throw new MetaError('La llave no tiene acceso a ninguna cuenta publicitaria', 403);
  return primera;
}

export async function anunciosActivos(cuenta: string): Promise<AnuncioActivo[]> {
  const r = await graph<{
    data: {
      id: string;
      name: string;
      creative?: { effective_object_story_id?: string; effective_instagram_media_id?: string };
    }[];
  }>(`act_${cuenta}/ads`, {
    params: {
      fields: 'id,name,creative{effective_object_story_id,effective_instagram_media_id}',
      effective_status: JSON.stringify(['ACTIVE']),
      limit: '100',
    },
  });
  return (r.data ?? []).map((a) => ({
    id: a.id,
    nombre: a.name,
    fbPostId: a.creative?.effective_object_story_id ?? null,
    igMediaId: a.creative?.effective_instagram_media_id ?? null,
  }));
}

// ── Comentarios ────────────────────────────────────────────────────────

export interface ComentarioMeta {
  id: string;
  texto: string;
  autor: string;
  autorId: string | null;
  fecha: string;
  /** La tienda ya le respondió (desde Meta o desde aquí). */
  yaRespondido: boolean;
}

interface ComentarioFb {
  id: string;
  message?: string;
  created_time: string;
  from?: { id: string; name: string };
  comments?: { data: { from?: { id: string } }[] };
}
interface ComentarioIg {
  id: string;
  text?: string;
  timestamp: string;
  username?: string;
  from?: { id: string; username: string };
  replies?: { data: { username?: string }[] };
}

const CAMPOS_FB = 'id,message,created_time,from{id,name},comments.limit(10){from{id}}';
const CAMPOS_IG = 'id,text,timestamp,username,from{id,username},replies{username}';

function deFacebook(lista: ComentarioFb[] | undefined, pageId: string): ComentarioMeta[] {
  return (lista ?? [])
    .filter((c) => c.from?.id !== pageId)
    .map((c) => ({
      id: c.id,
      texto: c.message ?? '',
      autor: c.from?.name ?? 'Alguien',
      autorId: c.from?.id ?? null,
      fecha: c.created_time,
      yaRespondido: (c.comments?.data ?? []).some((h) => h.from?.id === pageId),
    }));
}

function deInstagram(lista: ComentarioIg[] | undefined, miUsuario: string): ComentarioMeta[] {
  return (lista ?? [])
    .filter((c) => (c.username ?? c.from?.username) !== miUsuario)
    .map((c) => ({
      id: c.id,
      texto: c.text ?? '',
      autor: c.username ?? c.from?.username ?? 'alguien',
      autorId: c.from?.id ?? null,
      fecha: c.timestamp,
      yaRespondido: (c.replies?.data ?? []).some((h) => h.username === miUsuario),
    }));
}

export async function comentariosDeFacebook(postId: string, pageId: string): Promise<ComentarioMeta[]> {
  const token = await tokenDePagina(pageId);
  const r = await graph<{ data: ComentarioFb[] }>(`${postId}/comments`, {
    token,
    params: { fields: CAMPOS_FB, order: 'reverse_chronological', filter: 'toplevel', limit: '50' },
  });
  return deFacebook(r.data, pageId);
}

export async function comentariosDeInstagram(mediaId: string, miUsuario: string): Promise<ComentarioMeta[]> {
  const r = await graph<{ data: ComentarioIg[] }>(`${mediaId}/comments`, {
    params: { fields: CAMPOS_IG, limit: '50' },
  });
  return deInstagram(r.data, miUsuario);
}

// ── Publicaciones y reels ──────────────────────────────────────────────

export interface PublicacionConComentarios {
  id: string;
  texto: string;
  comentarios: ComentarioMeta[];
}

/** Cuántas publicaciones recientes se miran en cada red. Vienen con sus comentarios en una sola consulta. */
const PUBLICACIONES = '30';

export async function publicacionesDeFacebook(pageId: string): Promise<PublicacionConComentarios[]> {
  const token = await tokenDePagina(pageId);
  const r = await graph<{ data: { id: string; message?: string; comments?: { data: ComentarioFb[] } }[] }>(
    `${pageId}/published_posts`,
    {
      token,
      params: {
        fields: `id,message,comments.order(reverse_chronological).filter(toplevel).limit(30){${CAMPOS_FB}}`,
        limit: PUBLICACIONES,
      },
    },
  );
  return (r.data ?? []).map((p) => ({
    id: p.id,
    texto: p.message ?? '',
    comentarios: deFacebook(p.comments?.data, pageId),
  }));
}

export async function publicacionesDeInstagram(
  igUserId: string,
  miUsuario: string,
): Promise<PublicacionConComentarios[]> {
  const r = await graph<{ data: { id: string; caption?: string; comments?: { data: ComentarioIg[] } }[] }>(
    `${igUserId}/media`,
    { params: { fields: `id,caption,comments.limit(30){${CAMPOS_IG}}`, limit: PUBLICACIONES } },
  );
  return (r.data ?? []).map((p) => ({
    id: p.id,
    texto: p.caption ?? '',
    comentarios: deInstagram(p.comments?.data, miUsuario),
  }));
}

/** De qué cuenta de Instagram es un medio (para no contestar los anuncios de otra marca). */
export async function duenoDelMedio(mediaId: string) {
  const r = await graph<{ username?: string }>(mediaId, { params: { fields: 'username' } });
  return r.username ?? '';
}

// ── Responder ──────────────────────────────────────────────────────────

/** Respuesta pública debajo del comentario. */
export async function responderComentario(
  plataforma: 'facebook' | 'instagram',
  commentId: string,
  texto: string,
  pageId: string,
) {
  if (plataforma === 'facebook') {
    const token = await tokenDePagina(pageId);
    return graph<{ id: string }>(`${commentId}/comments`, { token, metodo: 'POST', cuerpo: { message: texto } });
  }
  return graph<{ id: string }>(`${commentId}/replies`, { metodo: 'POST', cuerpo: { message: texto } });
}

/**
 * Mensaje privado (DM) a quien comentó. Meta deja UNO por comentario y
 * dentro de los 7 días siguientes.
 */
export async function mensajePrivado(
  plataforma: 'facebook' | 'instagram',
  commentId: string,
  texto: string,
  pageId: string,
  igUserId: string | null,
) {
  const token = await tokenDePagina(pageId);
  const destino = plataforma === 'instagram' && igUserId ? `${igUserId}/messages` : `${pageId}/messages`;
  return graph<{ message_id?: string }>(destino, {
    token,
    metodo: 'POST',
    cuerpo: { recipient: { comment_id: commentId }, message: { text: texto } },
  });
}
