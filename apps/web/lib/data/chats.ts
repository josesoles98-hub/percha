import type { SupabaseClient } from '@supabase/supabase-js';

import type { Canal } from '@/lib/canales';

/**
 * Pantalla "Chats" (atajo con el ícono $): WhatsApp liviano a través de la
 * Función Edge `chats`, que es la que habla con HighLevel.
 */

export interface ChatResumen {
  id: string;
  contactId: string;
  nombre: string;
  telefono: string | null;
  ultimo: string;
  fecha: number;
  /** El último mensaje lo escribió el cliente: espera respuesta. */
  deCliente: boolean;
  sinLeer: number;
  /** El agente ya dejó una respuesta lista para este chat. */
  borrador: boolean;
  /** Falta mientras la función publicada sea la anterior: cuenta como WhatsApp. */
  canal?: Canal;
}

export interface MensajeDeChat {
  id: string;
  de: 'cliente' | 'tienda';
  texto: string;
  adjuntos: string[];
  fecha: string;
  /** Recién enviado desde aquí, aún no confirmado por HighLevel. */
  enviando?: boolean;
}


async function llamar<T>(supabase: SupabaseClient, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('chats', { body });
  if (error) {
    const contexto = (error as { context?: Response }).context;
    let mensaje = 'Sin conexión. Reintentando…';
    try {
      const cuerpo = contexto ? await contexto.json() : null;
      if (cuerpo?.error) mensaje = cuerpo.error as string;
    } catch {
      // sin cuerpo legible
    }
    throw new Error(mensaje);
  }
  if (data?.error) throw new Error(data.error as string);
  return data as T;
}

export function listarChats(supabase: SupabaseClient) {
  return llamar<{ chats: ChatResumen[] }>(supabase, { tipo: 'lista' }).then((r) => r.chats);
}

export function mensajesDeChat(supabase: SupabaseClient, conversationId: string, canal?: Canal) {
  // `borrador` es la fila de agent_drafts tal cual: se convierte con aBorrador().
  return llamar<{ mensajes: MensajeDeChat[]; borrador: Record<string, unknown> | null }>(supabase, {
    tipo: 'mensajes',
    conversationId,
    canal,
  });
}

export function enviarMensaje(
  supabase: SupabaseClient,
  chat: { id: string; contactId: string; canal?: Canal },
  texto: string,
) {
  return llamar<{ ok: true }>(supabase, {
    tipo: 'enviar',
    conversationId: chat.id,
    contactId: chat.contactId,
    texto,
    canal: chat.canal,
  });
}

/** Le pide al agente que lea el chat ahora y deje su respuesta (nunca la envía solo). */
export function pedirAlAgente(supabase: SupabaseClient, chat: ChatResumen) {
  return llamar<{ ok: true }>(supabase, {
    tipo: 'sugerir',
    conversationId: chat.id,
    contactId: chat.contactId,
    nombre: chat.nombre,
    telefono: chat.telefono,
    canal: chat.canal,
  });
}

const MEDIOS_PAGO = 'Yape: Jose Soles 977815875\nPlin: Alexandra Aviles 938268470';

/** Respuestas de un toque, con las palabras que usa la dueña. */
export const RESPUESTAS_RAPIDAS: Array<{ etiqueta: string; texto: string }> = [
  { etiqueta: '✅ Disponible', texto: 'Aún disponible ✅ ¿Deseas reservar o pago completo?' },
  { etiqueta: '😥 Agotado', texto: 'Agotado 😥' },
  {
    etiqueta: '🟡 Reservar S/10',
    texto: [
      'Aún disponible ✅ Para separar tu prenda yapea *S/10* a:',
      '',
      MEDIOS_PAGO,
      '',
      '📸 Envíanos la captura del pago y la captura de tu prenda donde se vea el precio.',
      '',
      '⏱️ Tienes 5 minutos para enviar el pago; si no, la prenda pasa al siguiente interesado. Luego tienes 5 días para completar el pago total.',
    ].join('\n'),
  },
  {
    etiqueta: '💵 Pago completo',
    texto: ['Aún disponible ✅ Puedes pagarla completa 👇', '', MEDIOS_PAGO, '', 'Envíanos la captura del comprobante y te la confirmamos ✨'].join('\n'),
  },
  { etiqueta: '💳 Números', texto: MEDIOS_PAGO },
  { etiqueta: '🎉 Reserva confirmada', texto: '¡Reserva confirmada! ✅\nEnvíanos tu nombre completo para registrar tu reserva ✨' },
  { etiqueta: '🙌 Pago recibido', texto: '¡Gracias por tu pago! ✅ Tu compra está confirmada.' },
  {
    etiqueta: '📦 Formulario envío',
    texto: [
      '📦 Para programar tu envío, completa este formulario con tus datos:',
      '🔗 https://tienda-app-omega.vercel.app/registrar/dc922a00-e298-4314-8c37-70233f6f1893',
      '🎥 ¿Necesitas ayuda? Aquí tienes el tutorial paso a paso:',
      'https://drive.google.com/file/d/1J4pLyM_-Rdg20Ay2iBGtnUQcbpOpiugF/view?usp=drive_link',
      'Importante: Completa todos los datos correctamente para evitar retrasos en tu envío. ✨',
    ].join('\n'),
  },
  { etiqueta: '🚚 Días de envío', texto: 'Enviamos todos los martes y sábados por Shalom 📦' },
];

// ── Comentarios de los anuncios (Meta) ─────────────────────────────────

export interface ComentarioAnuncio {
  id: string;
  platform: 'facebook' | 'instagram';
  ad_name: string | null;
  author_name: string | null;
  message: string;
  commented_at: string;
  /** false: el agente sugiere no responder (etiquetas, spam, quejas). */
  responder: boolean;
  public_reply: string | null;
  private_message: string | null;
  note: string | null;
  status: 'nuevo' | 'pending' | 'error';
  error: string | null;
}

export function listarComentarios(supabase: SupabaseClient) {
  return llamar<{ comentarios: ComentarioAnuncio[]; conectado: boolean; activo: boolean }>(supabase, {
    tipo: 'comentarios',
  });
}

export function enviarComentario(supabase: SupabaseClient, id: string, publica: string, privado: string) {
  return llamar<{ ok: true; aviso?: string | null }>(supabase, { tipo: 'comentario_enviar', id, publica, privado });
}

export function descartarComentario(supabase: SupabaseClient, id: string) {
  return llamar<{ ok: true }>(supabase, { tipo: 'comentario_descartar', id });
}
