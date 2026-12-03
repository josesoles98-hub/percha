// Aviso «Compra» a Meta (API de conversiones) cuando un cliente registra su
// pedido. Así Meta sabe quién compró de verdad (no solo quién tocó «Unirme»)
// y puede mostrar los anuncios a gente parecida.
//
// Solo se manda si:
//   - la tienda lo activó (stores.meta_capi_activo = true) y tiene píxel, y
//   - existe el secreto META_CAPI_TOKEN (token del píxel, Administrador de
//     eventos → Configuración → API de conversiones → Generar token), o
//     META_TOKEN (usuario del sistema con acceso al píxel).
// El teléfono va cifrado con SHA-256, como pide Meta: Meta no lo ve tal cual.
// Cada pedido se manda una sola vez (tabla meta_compras).

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

const GRAPH = 'https://graph.facebook.com/v23.0';

/** Valor que se informa por compra: el promedio por prenda vendida (S/57, dic 2026). */
const VALOR_COMPRA_SOLES = 57;

async function sha256(texto: string) {
  const datos = new TextEncoder().encode(texto);
  const hash = await crypto.subtle.digest('SHA-256', datos);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** "987 654 321" → "51987654321" (formato E.164 sin +, como pide Meta). */
function telefonoNormalizado(tel: string) {
  const d = tel.replace(/\D/g, '');
  return d.length === 9 ? `51${d}` : d;
}

function separarNombre(nombre: string) {
  const partes = nombre.trim().toLowerCase().split(/\s+/);
  return { fn: partes[0] ?? '', ln: partes.slice(1).join(' ') };
}

export async function avisarCompraAMeta(
  supabase: SupabaseClient,
  datos: {
    storeId: string;
    orderId: string;
    telefono: string | null;
    nombre: string | null;
    fbp?: string | null;
    fbc?: string | null;
    ip?: string | null;
    userAgent?: string | null;
  },
) {
  try {
    const token = Deno.env.get('META_CAPI_TOKEN') ?? Deno.env.get('META_TOKEN');
    if (!token) return;

    const { data: tienda } = await supabase
      .from('stores')
      .select('meta_pixel_id, meta_capi_activo')
      .eq('id', datos.storeId)
      .maybeSingle();
    if (!tienda?.meta_capi_activo || !tienda.meta_pixel_id) return;

    // Una sola vez por pedido: si ya existe la fila, otro registro lo mandó.
    const { error: yaEnviado } = await supabase
      .from('meta_compras')
      .insert({ order_id: datos.orderId, store_id: datos.storeId, estado: 'enviando' });
    if (yaEnviado) return;

    const userData: Record<string, unknown> = {};
    if (datos.telefono) userData.ph = [await sha256(telefonoNormalizado(datos.telefono))];
    if (datos.nombre) {
      const { fn, ln } = separarNombre(datos.nombre);
      if (fn) userData.fn = [await sha256(fn)];
      if (ln) userData.ln = [await sha256(ln)];
    }
    userData.country = [await sha256('pe')];
    if (datos.fbp) userData.fbp = datos.fbp;
    if (datos.fbc) userData.fbc = datos.fbc;
    if (datos.ip) userData.client_ip_address = datos.ip;
    if (datos.userAgent) userData.client_user_agent = datos.userAgent;

    const evento = {
      event_name: 'Purchase',
      event_time: Math.floor(Date.now() / 1000),
      event_id: `pedido-${datos.orderId}`,
      action_source: 'website',
      user_data: userData,
      custom_data: { currency: 'PEN', value: VALOR_COMPRA_SOLES },
    };

    const respuesta = await fetch(`${GRAPH}/${tienda.meta_pixel_id}/events?access_token=${token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: [evento] }),
    });
    const cuerpo = await respuesta.json().catch(() => null);

    await supabase
      .from('meta_compras')
      .update({ estado: respuesta.ok ? 'ok' : 'error', respuesta: cuerpo })
      .eq('order_id', datos.orderId);
  } catch (e) {
    // Nunca debe romper el registro del pedido.
    console.error('avisarCompraAMeta', e);
  }
}

/** IP y navegador del cliente, para que Meta lo reconozca mejor. */
export function datosDelNavegador(req: Request) {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null;
  return { ip, userAgent: req.headers.get('user-agent') };
}
