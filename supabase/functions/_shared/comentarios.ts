// Enviar la respuesta de un comentario: el mensaje privado y la respuesta
// pública. Lo usan `chats` (cuando la tienda toca Enviar) y
// `comentarios-anuncios` (cuando sale sola).

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

import { mensajePrivado, responderComentario } from './meta.ts';

export interface ComentarioGuardado {
  id: string;
  platform: 'facebook' | 'instagram';
  comment_id: string;
  /** Ya se le mandó el privado en un intento anterior. */
  final_private: string | null;
}

export async function enviarRespuesta(
  db: SupabaseClient,
  c: ComentarioGuardado,
  textos: { publica: string; privado: string },
  meta: { pageId: string; igUserId: string | null },
  opciones: { solo: boolean },
): Promise<{ ok: boolean; aviso: string | null }> {
  const { publica, privado } = textos;
  const avisos: string[] = [];
  let privadoEnviado = c.final_private;

  // Meta solo deja un privado por comentario: si ya salió, no se repite.
  if (privado && !privadoEnviado) {
    try {
      await mensajePrivado(c.platform, c.comment_id, privado, meta.pageId, meta.igUserId);
      privadoEnviado = privado;
      await db.from('ad_comments').update({ final_private: privado }).eq('id', c.id);
    } catch (e) {
      avisos.push(`El mensaje privado no salió: ${e instanceof Error ? e.message : e}`);
      // Sola no publica "te escribimos al DM" si el privado no salió.
      if (opciones.solo) {
        await db.from('ad_comments').update({ status: 'error', error: avisos[0] }).eq('id', c.id);
        return { ok: false, aviso: avisos[0] };
      }
    }
  }
  if (publica) {
    try {
      await responderComentario(c.platform, c.comment_id, publica, meta.pageId);
    } catch (e) {
      const error = [...avisos, e instanceof Error ? e.message : String(e)].join(' · ');
      await db.from('ad_comments').update({ status: 'error', error }).eq('id', c.id);
      return { ok: false, aviso: error };
    }
  }
  await db
    .from('ad_comments')
    .update({
      status: avisos.length && !publica ? 'error' : 'sent',
      final_public: publica || null,
      final_private: privadoEnviado,
      auto_sent: opciones.solo,
      error: avisos.join(' · ') || null,
      decided_at: new Date().toISOString(),
    })
    .eq('id', c.id);
  return { ok: true, aviso: avisos.join(' · ') || null };
}
