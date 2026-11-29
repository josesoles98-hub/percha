// Función Edge: la pantalla "Chats" de Percha (atajo con el ícono $).
//
// Es WhatsApp liviano: lista los chats recientes, abre uno y responde, todo
// a través de HighLevel (la única que tiene la llave). La app la consulta
// cada pocos segundos mientras está abierta.
//
//   lista    → últimos chats de WhatsApp, con si hay respuesta del agente lista.
//   mensajes → los mensajes de un chat + la respuesta pendiente del agente.
//   enviar   → manda un texto por WhatsApp. Si había respuesta del agente
//              pendiente para ese chat, queda reemplazada (ya respondiste tú).
//
// La llama la app con la sesión de la usuaria; aquí se comprueba que sea
// miembro de la tienda conectada a HighLevel.

import { createClient } from 'npm:@supabase/supabase-js@2';

import { enviarWhatsApp, HighLevelError, marcarLeido, mensajesDelChat, chatsRecientes } from '../_shared/highlevel.ts';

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
  | { tipo: 'mensajes'; conversationId: string }
  | { tipo: 'enviar'; conversationId: string; contactId: string; texto: string }
  | { tipo: 'sugerir'; conversationId: string; contactId: string; nombre?: string; telefono?: string | null };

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
    .select('store_id, hl_location_id')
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
      const [chats, { data: pendientes }] = await Promise.all([
        chatsRecientes(ajustes.hl_location_id, 50),
        admin
          .from('agent_drafts')
          .select('hl_conversation_id')
          .eq('store_id', ajustes.store_id)
          .eq('status', 'pending'),
      ]);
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
        })),
      });
    }

    // ── Mensajes de un chat ───────────────────────────────────────────
    if (peticion.tipo === 'mensajes') {
      const [mensajes, { data: borrador }] = await Promise.all([
        mensajesDelChat(peticion.conversationId, 40),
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
      const r = await enviarWhatsApp(peticion.contactId, texto);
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
          },
        }),
      });
      const cuerpo = await r.json().catch(() => ({}));
      if (!r.ok || cuerpo?.error) return responder({ error: cuerpo?.error ?? 'El agente no pudo responder' }, 502);
      return responder({ ok: true });
    }

    return responder({ error: 'Petición desconocida' }, 400);
  } catch (e) {
    const status = e instanceof HighLevelError ? 502 : 500;
    return responder({ error: e instanceof Error ? e.message : String(e) }, status);
  }
});
