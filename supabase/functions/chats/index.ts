// Función Edge: la pantalla "Chats" de Percha (atajo con el ícono $).
//
// Es WhatsApp liviano: lista los chats recientes, abre uno y responde, todo
// a través de HighLevel (la única que tiene la llave). La app la consulta
// cada pocos segundos mientras está abierta.
//
//   lista    → últimos chats de WhatsApp (y de Instagram y Facebook si están
//              prendidos en Agente → Ajustes), con si hay respuesta del agente lista.
//   mensajes → los mensajes de un chat + la respuesta pendiente del agente.
//   enviar   → manda un texto por donde escribió el cliente. Si había respuesta del agente
//              pendiente para ese chat, queda reemplazada (ya respondiste tú).
//
// La llama la app con la sesión de la usuaria; aquí se comprueba que sea
// miembro de la tienda conectada a HighLevel.

import { createClient } from 'npm:@supabase/supabase-js@2';

import { enviarPorCanal, HighLevelError, marcarLeido, mensajesDelChat, chatsRecientes } from '../_shared/highlevel.ts';
import { aCanal, REDES } from '../_shared/canales.ts';
import { hayLlaveDeMeta, mensajePrivado, MetaError, responderComentario } from '../_shared/meta.ts';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function responder(cuerpo: unknown, status = 200) {
  return new Response(JSON.stringify(cuerpo), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

type Peticion =
  | { tipo: 'lista' }
  | { tipo: 'mensajes'; conversationId: string; canal?: string }
  | { tipo: 'enviar'; conversationId: string; contactId: string; texto: string; canal?: string }
  | { tipo: 'sugerir'; conversationId: string; contactId: string; nombre?: string; telefono?: string | null; canal?: string }
  | { tipo: 'comentarios' }
  | { tipo: 'comentario_enviar'; id: string; publica: string; privado: string }
  | { tipo: 'comentario_descartar'; id: string };

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });

  // ── ¿Quién llama y de qué tienda? ───────────────────────────────────
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: usuario } = await admin.auth.getUser(token);
  if (!usuario?.user) return responder({ error: 'Inicia sesión otra vez' }, 401);

  const { data: miembros } = await admin
    .from('store_members')
    .select('store_id')
    .eq('user_id', usuario.user.id);
  const tiendas = (miembros ?? []).map((m) => m.store_id);
  if (!tiendas.length) return responder({ error: 'No tienes acceso a ninguna tienda' }, 403);

  const { data: ajustes } = await admin
    .from('agent_settings')
    .select('store_id, hl_location_id, meta_page_id, meta_ig_user_id, comentarios_activo, redes_activo')
    .in('store_id', tiendas)
    .not('hl_location_id', 'is', null)
    .limit(1)
    .maybeSingle();
  if (!ajustes?.hl_location_id) {
    return responder({ error: 'Tu tienda aún no está conectada a HighLevel (Agente → Ajustes).' }, 400);
  }

  const peticion = (await req.json().catch(() => ({}))) as Peticion;

  try {
    // ── Lista de chats ────────────────────────────────────────────────
    if (peticion.tipo === 'lista') {
      const [chatsWhatsApp, chatsRedes, { data: pendientes }] = await Promise.all([
        chatsRecientes(ajustes.hl_location_id, 50),
        // Si Instagram o Facebook fallan, WhatsApp se sigue viendo igual.
        Promise.all(
          (ajustes.redes_activo ? REDES : []).map((canal) =>
            chatsRecientes(ajustes.hl_location_id, 30, canal).catch((e) => {
              console.error('No se pudieron leer los chats de', canal, e);
              return [];
            }),
          ),
        ),
        admin
          .from('agent_drafts')
          .select('hl_conversation_id')
          .eq('store_id', ajustes.store_id)
          .eq('status', 'pending'),
      ]);
      const chats = [...chatsWhatsApp, ...chatsRedes.flat()].sort((a, b) => b.lastMessageDate - a.lastMessageDate);
      const conBorrador = new Set((pendientes ?? []).map((p) => p.hl_conversation_id));
      return responder({
        chats: chats.map((c) => ({
          id: c.id,
          contactId: c.contactId,
          nombre: c.fullName || c.contactName || c.phone || 'Sin nombre',
          telefono: c.phone ?? null,
          ultimo: c.lastMessageBody ?? '',
          fecha: c.lastMessageDate,
          deCliente: c.lastMessageDirection === 'inbound',
          sinLeer: c.unreadCount ?? 0,
          borrador: conBorrador.has(c.id),
          canal: c.canal ?? 'whatsapp',
        })),
      });
    }

    // ── Mensajes de un chat ───────────────────────────────────────────
    if (peticion.tipo === 'mensajes') {
      const [mensajes, { data: borrador }] = await Promise.all([
        mensajesDelChat(peticion.conversationId, 40, aCanal(peticion.canal)),
        admin
          .from('agent_drafts')
          .select('*')
          .eq('store_id', ajustes.store_id)
          .eq('hl_conversation_id', peticion.conversationId)
          .in('status', ['pending', 'error'])
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);
      // Que en HighLevel deje de figurar como no leído (si falla, no importa).
      marcarLeido(peticion.conversationId).catch(() => {});
      return responder({
        mensajes: mensajes.map((m) => ({
          id: m.id,
          de: m.direction === 'inbound' ? 'cliente' : 'tienda',
          texto: m.body ?? '',
          adjuntos: m.attachments ?? [],
          fecha: m.dateAdded,
        })),
        // La fila entera: la app arma con ella la misma tarjeta de /agente
        // (prendas reconocidas, "La separó" / "Pagó todo", buscar prenda…).
        borrador: borrador ?? null,
      });
    }

    // ── Enviar ────────────────────────────────────────────────────────
    if (peticion.tipo === 'enviar') {
      const texto = (peticion.texto ?? '').trim();
      if (!texto) return responder({ error: 'El mensaje está vacío' }, 400);
      const r = await enviarPorCanal(peticion.contactId, texto, aCanal(peticion.canal));
      // Ya respondiste tú: la sugerencia del agente para este chat queda vieja.
      await admin
        .from('agent_drafts')
        .update({ status: 'superseded', decided_at: new Date().toISOString() })
        .eq('store_id', ajustes.store_id)
        .eq('hl_conversation_id', peticion.conversationId)
        .eq('status', 'pending');
      return responder({ ok: true, messageId: r.messageId ?? null });
    }

    // ── Pedirle al agente una respuesta para este chat, ya ─────────────
    if (peticion.tipo === 'sugerir') {
      const r = await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/agente-whatsapp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`,
        },
        body: JSON.stringify({
          generar: {
            storeId: ajustes.store_id,
            conversationId: peticion.conversationId,
            contactId: peticion.contactId,
            nombre: peticion.nombre,
            telefono: peticion.telefono ?? null,
            canal: aCanal(peticion.canal),
          },
        }),
      });
      const cuerpo = await r.json().catch(() => ({}));
      if (!r.ok || cuerpo?.error) return responder({ error: cuerpo?.error ?? 'El agente no pudo responder' }, 502);
      return responder({ ok: true });
    }

    // ── Comentarios de los anuncios (Meta) ─────────────────────────────
    if (peticion.tipo === 'comentarios') {
      const { data } = await admin
        .from('ad_comments')
        .select('id, platform, ad_name, author_name, message, commented_at, responder, public_reply, private_message, note, status, error')
        .eq('store_id', ajustes.store_id)
        .in('status', ['pending', 'error', 'nuevo'])
        .order('commented_at', { ascending: false })
        .limit(60);
      return responder({
        comentarios: data ?? [],
        conectado: hayLlaveDeMeta(),
        activo: ajustes.comentarios_activo,
      });
    }

    if (peticion.tipo === 'comentario_enviar' || peticion.tipo === 'comentario_descartar') {
      const { data: c } = await admin
        .from('ad_comments')
        .select('id, platform, comment_id, status')
        .eq('store_id', ajustes.store_id)
        .eq('id', peticion.id)
        .maybeSingle();
      if (!c) return responder({ error: 'No encontré ese comentario' }, 404);
      if (c.status === 'sent') return responder({ ok: true });

      if (peticion.tipo === 'comentario_descartar') {
        await admin.from('ad_comments').update({ status: 'discarded', decided_at: new Date().toISOString() }).eq('id', c.id);
        return responder({ ok: true });
      }

      if (!ajustes.meta_page_id) return responder({ error: 'Falta conectar la página de Facebook' }, 400);
      const publica = (peticion.publica ?? '').trim();
      const privado = (peticion.privado ?? '').trim();
      if (!publica && !privado) return responder({ error: 'No hay nada que enviar' }, 400);

      // Primero el DM (si falla, no se publica nada y se puede reintentar).
      const avisos: string[] = [];
      if (privado) {
        try {
          await mensajePrivado(c.platform, c.comment_id, privado, ajustes.meta_page_id, ajustes.meta_ig_user_id);
        } catch (e) {
          // Meta solo deja un DM por comentario: si ya se mandó, se sigue con la respuesta pública.
          avisos.push(`El mensaje privado no salió: ${e instanceof Error ? e.message : e}`);
        }
      }
      if (publica) {
        try {
          await responderComentario(c.platform, c.comment_id, publica, ajustes.meta_page_id);
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          await admin.from('ad_comments').update({ status: 'error', error: [...avisos, msg].join(' · ') }).eq('id', c.id);
          return responder({ error: msg }, 502);
        }
      }
      await admin
        .from('ad_comments')
        .update({
          status: avisos.length && !publica ? 'error' : 'sent',
          final_public: publica || null,
          final_private: privado || null,
          error: avisos.join(' · ') || null,
          decided_at: new Date().toISOString(),
        })
        .eq('id', c.id);
      return responder({ ok: true, aviso: avisos.join(' · ') || null });
    }

    return responder({ error: 'Petición desconocida' }, 400);
  } catch (e) {
    const status = e instanceof HighLevelError || e instanceof MetaError ? 502 : 500;
    return responder({ error: e instanceof Error ? e.message : String(e) }, status);
  }
});
