// Función Edge: lee el grupo interno «Registro» de WhatsApp y marca las
// prendas en Percha.
//
// El dueño, su novia y la trabajadora reenvían a ese grupo la foto de cada
// prenda separada o vendida, con un sticker SEPARADO / VENDIDO encima y
// abajo la talla y el precio. Un número secundario conectado a Whapi.Cloud
// está en el grupo; Whapi manda cada mensaje aquí (webhook).
//
// También recibe las fotos que se suben desde el ícono «Registro» del
// celular (/registro): {"subida": {"ruta"}} con la sesión de la persona.
//
// Por cada foto:
//   1. Claude lee el sticker (separado/vendido), la talla y el precio.
//   2. Busca candidatas en Percha: por la "huella" de la foto (la misma foto
//      que se publicó en los grupos) y por talla + precio.
//   3. Claude compara la foto con las candidatas y elige la misma prenda.
//   4. Si está seguro, la marca (vendida con ese precio y la hora de la foto,
//      o separada con S/10 y 5 días) y responde en el grupo. Si duda, no
//      toca nada y pregunta.
//
// En el grupo se puede corregir respondiendo a la foto (o a la respuesta):
//   «sí» → confirma la sugerida · «no» → deshace · «1090» → era esa prenda.
// Para elegir el grupo, alguien escribe «activar registro» en él.
//
// Se llama con ?clave=<registro_ajustes.clave> (el link que se pega en
// Whapi). Se despliega con --no-verify-jwt.
// Secretos: ANTHROPIC_API_KEY, WHAPI_TOKEN. SUPABASE_URL y
// SUPABASE_SERVICE_ROLE_KEY los pone Supabase.

import Anthropic from 'npm:@anthropic-ai/sdk@1.14.0';
import { createClient } from 'npm:@supabase/supabase-js@2';

import { distancia, huellaDeJpeg } from '../_shared/huella.ts';

declare const EdgeRuntime: { waitUntil(promesa: Promise<unknown>): void };

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const supabase = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const anthropic = new Anthropic();

const WHAPI = 'https://gate.whapi.cloud';
const FOTOS = 'item-photos';
const MINIATURAS_PUBLICAS = `${SUPABASE_URL}/storage/v1/object/public/item-thumbs/`;
const MODELO_POR_DEFECTO = 'claude-haiku-5-5';
/** Adelanto de una reserva (S/10; zapatillas S/30, como en el agente). */
const ADELANTO = 1000;
const ADELANTO_ZAPATILLAS = 3000;
const MAX_CANDIDATAS = 10;

interface Ajustes {
  store_id: string;
  activo: boolean;
  grupo_id: string | null;
  grupo_nombre: string | null;
  responder: boolean;
}

interface MensajeWhapi {
  id: string;
  from_me?: boolean;
  type: string;
  chat_id: string;
  chat_name?: string;
  timestamp?: number;
  from?: string;
  from_name?: string;
  text?: { body?: string };
  image?: { id?: string; link?: string; mime_type?: string; caption?: string };
  context?: { quoted_id?: string };
}

interface Lectura {
  estado: 'vendido' | 'separado' | 'ninguno';
  talla: string;
  precio_soles: number;
  prenda: string;
  marca: string;
  hora: string;
}

interface Prenda {
  id: string;
  code: string;
  name: string | null;
  brand_name: string | null;
  size_label: string | null;
  category_name: string | null;
  price_cents: number;
  effective_status: string;
  photos: Array<{ path: string; thumb?: string | null; position?: number }> | null;
}

type Imagen = { mediaType: 'image/jpeg' | 'image/png' | 'image/webp'; data: string };

const COLUMNAS_PRENDA =
  'id, code, name, brand_name, size_label, category_name, price_cents, effective_status, photos';

// ── Utilidades ──────────────────────────────────────────────────────────

function normalizar(texto: string) {
  return texto
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9#/\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function numeroDe(code: string) {
  return code.replace(/^[A-Z]+-0*/, '') || code;
}

function soles(cents: number) {
  const s = cents / 100;
  return `S/${Number.isInteger(s) ? s : s.toFixed(2)}`;
}

function fechaLima(iso: string) {
  return new Date(iso).toLocaleDateString('es-PE', { day: '2-digit', month: '2-digit', timeZone: 'America/Lima' });
}

function descripcion(p: Prenda) {
  const partes = [p.name || p.category_name, p.brand_name, p.size_label].filter(Boolean);
  return partes.join(' ') || 'prenda';
}

function aBase64(bytes: Uint8Array) {
  let binario = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binario += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binario);
}

function tipoDeImagen(tipo: string): Imagen['mediaType'] | null {
  return (['image/jpeg', 'image/png', 'image/webp'] as const).find((t) => tipo.startsWith(t)) ?? null;
}

/** Primeras fotos de la prenda: la miniatura pública si existe (más liviana), si no la original firmada. */
async function urlsDeFotos(p: Prenda, cuantas: number) {
  const fotos = [...(p.photos ?? [])].sort((a, b) => (a.position ?? 0) - (b.position ?? 0)).slice(0, cuantas);
  const urls: string[] = [];
  for (const f of fotos) {
    if (f.thumb) {
      urls.push(MINIATURAS_PUBLICAS + f.thumb);
    } else if (f.path) {
      const { data } = await supabase.storage.from(FOTOS).createSignedUrl(f.path, 60 * 60);
      if (data?.signedUrl) urls.push(data.signedUrl);
    }
  }
  return urls;
}

// ── WhatsApp (Whapi) ────────────────────────────────────────────────────

async function bajarFoto(imagen: NonNullable<MensajeWhapi['image']>): Promise<{ bytes: Uint8Array; tipo: Imagen['mediaType'] } | null> {
  const token = Deno.env.get('WHAPI_TOKEN');
  let res: Response | null = null;
  if (imagen.link) res = await fetch(imagen.link);
  if ((!res || !res.ok) && imagen.id && token) {
    res = await fetch(`${WHAPI}/media/${encodeURIComponent(imagen.id)}`, { headers: { Authorization: `Bearer ${token}` } });
  }
  if (!res || !res.ok) return null;
  const tipo = tipoDeImagen(res.headers.get('content-type') ?? imagen.mime_type ?? 'image/jpeg') ?? 'image/jpeg';
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (!bytes.length || bytes.length > 4_500_000) return null;
  return { bytes, tipo };
}

/** Responde en el grupo citando el mensaje. Devuelve el id del mensaje enviado. */
async function responder(aj: Ajustes, chatId: string | null, citado: string | null, texto: string): Promise<string | null> {
  const token = Deno.env.get('WHAPI_TOKEN');
  if (!chatId || !aj.responder || !token) return null;
  try {
    const r = await fetch(`${WHAPI}/messages/text`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ to: chatId, body: texto, ...(citado ? { quoted: citado } : {}) }),
    });
    const j = await r.json().catch(() => null);
    return (j?.message?.id as string | undefined) ?? null;
  } catch {
    return null;
  }
}

// ── Claude: leer la foto y elegir la prenda ─────────────────────────────

const ESQUEMA_LECTURA = {
  type: 'object',
  additionalProperties: false,
  required: ['estado', 'talla', 'precio_soles', 'prenda', 'marca', 'hora'],
  properties: {
    estado: {
      type: 'string',
      enum: ['vendido', 'separado', 'ninguno'],
      description:
        'vendido = sticker VENDIDO, AGOTADO o SOLD. separado = sticker SEPARADO, RESERVADO o APARTADO. ninguno = no hay sticker de esos.',
    },
    talla: { type: 'string', description: 'Talla escrita en la foto (S, M, L, XL, 32, 38…). Vacío si no hay.' },
    precio_soles: { type: 'number', description: 'Precio escrito en la foto, en soles (S/53 → 53). 0 si no hay.' },
    prenda: { type: 'string', description: 'Qué prenda es, corto: tipo, marca y color (ej. "polar Tommy Hilfiger beige").' },
    marca: { type: 'string', description: 'Marca de la prenda si se ve (logo, etiqueta o el texto). Vacío si no.' },
    hora: {
      type: 'string',
      description: 'Si es una captura de WhatsApp: la hora del mensaje con la talla y el precio, en 24 h "HH:MM" (3:42 p. m. → "15:42"). Vacío si no se ve.',
    },
  },
} as const;

async function leerFoto(modelo: string, foto: Imagen): Promise<Lectura> {
  const r = await anthropic.messages.create({
    model: modelo,
    max_tokens: 400,
    output_config: { effort: 'low', format: { type: 'json_schema', schema: ESQUEMA_LECTURA } },
    messages: [
      {
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: foto.mediaType, data: foto.data } },
          {
            type: 'text',
            text:
              'Foto del registro interno de una tienda de ropa americana usada. Puede ser (a) la foto de la prenda con un sticker encima y abajo la talla y el precio (ej. "M S/53"), o (b) una captura del chat de WhatsApp: dos fotos de la prenda, un sticker al costado (cartel naranja que dice RESERVADO, SEPARADO, VENDIDO o AGOTADO) y debajo un mensaje con marca, "Talla: M" y "Precio: S/131". Lee el sticker, la talla, el precio y la marca. Si hay varios precios, usa el que va junto a la talla.',
          },
        ],
      },
    ],
  });
  const bloque = r.content.find((b) => b.type === 'text');
  if (r.stop_reason === 'refusal' || !bloque || bloque.type !== 'text') throw new Error('No pude leer la foto');
  const l = JSON.parse(bloque.text) as Lectura;
  return {
    estado: l.estado,
    talla: (l.talla ?? '').trim().toUpperCase(),
    precio_soles: Number(l.precio_soles) > 0 ? Number(l.precio_soles) : 0,
    prenda: (l.prenda ?? '').trim(),
    marca: (l.marca ?? '').trim(),
    hora: /^\d{1,2}:\d{2}$/.test((l.hora ?? '').trim()) ? l.hora.trim() : '',
  };
}

const ESQUEMA_ELECCION = {
  type: 'object',
  additionalProperties: false,
  required: ['numero', 'seguridad'],
  properties: {
    numero: { type: 'integer', description: 'Número de la candidata que es la MISMA prenda. 0 si ninguna.' },
    seguridad: { type: 'string', enum: ['alta', 'media', 'baja'] },
  },
} as const;

async function elegir(modelo: string, foto: Imagen, candidatas: Prenda[]) {
  const contenido: Anthropic.ContentBlockParam[] = [
    { type: 'text', text: 'Foto del registro (tiene un sticker y texto encima, ignóralos):' },
    { type: 'image', source: { type: 'base64', media_type: foto.mediaType, data: foto.data } },
  ];
  const conFoto: Prenda[] = [];
  for (const c of candidatas) {
    const urls = await urlsDeFotos(c, 2);
    if (!urls.length) continue;
    conFoto.push(c);
    contenido.push({
      type: 'text',
      text: `Candidata ${conFoto.length} (talla ${c.size_label ?? '?'}, ${soles(c.price_cents)}):`,
    });
    for (const url of urls) contenido.push({ type: 'image', source: { type: 'url', url } });
  }
  if (!conFoto.length) return { eleccion: null, comparadas: conFoto };
  contenido.push({
    type: 'text',
    text:
      'Cada prenda es única. ¿Cuál candidata es exactamente la misma prenda que la de la foto del registro (mismo diseño, estampado, logo, color y forma)? La foto del registro puede ser la foto con modelo o la de la prenda sola, y estar recortada. El precio puede ser distinto: no lo uses para decidir. Si ninguna es de verdad la misma, responde 0.',
  });

  const r = await anthropic.messages.create({
    model: modelo,
    max_tokens: 300,
    output_config: { effort: 'low', format: { type: 'json_schema', schema: ESQUEMA_ELECCION } },
    messages: [{ role: 'user', content: contenido }],
  });
  const bloque = r.content.find((b) => b.type === 'text');
  if (r.stop_reason === 'refusal' || !bloque || bloque.type !== 'text') return { eleccion: null, comparadas: conFoto };
  const { numero, seguridad } = JSON.parse(bloque.text) as { numero: number; seguridad: 'alta' | 'media' | 'baja' };
  const prenda = numero > 0 ? conFoto[numero - 1] : undefined;
  return { eleccion: prenda ? { prenda, seguridad } : null, comparadas: conFoto };
}

// ── Candidatas ──────────────────────────────────────────────────────────

/** Huella de la foto guardada (miniatura de 320 px, igual que huellas-fotos). */
async function huellaDe(ruta: string) {
  const { data } = await supabase.storage.from(FOTOS).download(ruta, {
    transform: { width: 320, height: 320, resize: 'contain', quality: 70, format: 'origin' },
  });
  return data ? huellaDeJpeg(new Uint8Array(await data.arrayBuffer())) : null;
}

async function buscarCandidatas(storeId: string, lectura: Lectura, huella: string | null) {
  const elegidas = new Map<string, Prenda>();
  const distancias = new Map<string, number>();

  // 1. Por la foto: la del registro es la misma que se publicó en los grupos,
  //    solo que con el sticker encima (la huella se mueve un poco).
  if (huella) {
    for (let desde = 0; ; desde += 1000) {
      const { data } = await supabase
        .from('item_photos')
        .select('item_id, huella')
        .eq('store_id', storeId)
        .not('huella', 'is', null)
        .neq('huella', 'x')
        .range(desde, desde + 999);
      for (const f of data ?? []) {
        const d = distancia(huella, f.huella);
        if (d < (distancias.get(f.item_id) ?? Infinity)) distancias.set(f.item_id, d);
      }
      if (!data || data.length < 1000) break;
    }
    const masCerca = [...distancias.entries()]
      .filter(([, d]) => d < 32)
      .sort((a, b) => a[1] - b[1])
      .slice(0, 8)
      .map(([id]) => id);
    if (masCerca.length) {
      const { data } = await supabase.from('items_view').select(COLUMNAS_PRENDA).eq('store_id', storeId).in('id', masCerca);
      const porId = new Map(((data ?? []) as Prenda[]).map((p) => [p.id, p]));
      for (const id of masCerca) {
        const p = porId.get(id);
        if (p && elegidas.size < 6) elegidas.set(id, p);
      }
    }
  }

  // 2. Por talla y precio (precio aproximado: a veces se vende con descuento).
  const precio = Math.round(lectura.precio_soles * 100);
  const busquedas: Array<{ talla: boolean; rango: boolean }> = [
    { talla: true, rango: true },
    { talla: true, rango: false },
    { talla: false, rango: true },
  ];
  for (const b of busquedas) {
    if (elegidas.size >= MAX_CANDIDATAS) break;
    if (b.talla && !lectura.talla) continue;
    if (b.rango && !precio) continue;
    let q = supabase
      .from('items_view')
      .select(COLUMNAS_PRENDA)
      .eq('store_id', storeId)
      .in('effective_status', ['available', 'reserved'])
      .order('created_at', { ascending: false })
      .limit(MAX_CANDIDATAS);
    if (b.talla) q = q.ilike('size_label', lectura.talla);
    if (b.rango) q = q.gte('price_cents', Math.floor(precio * 0.6)).lte('price_cents', Math.ceil(precio * 1.4));
    if (lectura.marca && !b.talla) q = q.ilike('brand_name', `%${lectura.marca}%`);
    const { data } = await q;
    const filas = ((data ?? []) as Prenda[]).sort((x, y) => Math.abs(x.price_cents - precio) - Math.abs(y.price_cents - precio));
    for (const p of filas) {
      if (elegidas.size >= MAX_CANDIDATAS) break;
      if (!elegidas.has(p.id)) elegidas.set(p.id, p);
    }
  }

  return { candidatas: [...elegidas.values()], distancias };
}

// ── Marcar en Percha ────────────────────────────────────────────────────

interface Fila {
  id: string;
  store_id: string;
  chat_id: string | null;
  mensaje_id: string;
  enviado_at: string;
  foto_path: string | null;
  estado_leido: Lectura['estado'] | null;
  precio_cents: number | null;
  item_id: string | null;
  sugerida_id: string | null;
  accion: string;
  despues_status: string | null;
  deshecho_at: string | null;
}

const COLUMNAS_ANTES =
  'status, price_cents, reserved_at, reserve_days_snapshot, reserved_for_name, reserved_for_phone, reserved_deposit_cents, sold_at, sold_price_cents';

/**
 * Marca la prenda según lo leído y responde en el grupo. Nunca cambia una
 * prenda ya vendida, ni vuelve a separar una que ya está separada.
 */
async function marcar(aj: Ajustes, fila: Fila, prenda: Prenda, citado: string | null) {
  const { data: antes } = await supabase.from('items').select(COLUMNAS_ANTES).eq('id', prenda.id).single();
  if (!antes) throw new Error('No encontré la prenda');
  const numero = numeroDe(prenda.code);
  const desc = descripcion(prenda);
  const precio = fila.precio_cents && fila.precio_cents > 0 ? fila.precio_cents : null;

  const yaEstaba = antes.status === 'sold' || (fila.estado_leido === 'separado' && antes.status === 'reserved');
  if (yaEstaba) {
    const como = antes.status === 'sold' ? 'vendida' : 'separada';
    await supabase
      .from('registro_whatsapp')
      .update({ item_id: prenda.id, accion: 'ya_estaba', detalle: `Ya estaba ${como}`, antes: null, despues_status: null })
      .eq('id', fila.id);
    const id = await responder(aj, fila.chat_id, citado, `ℹ️ #${numero} · ${desc} ya estaba ${como}. No cambié nada.`);
    if (id) await supabase.from('registro_whatsapp').update({ respuesta_id: id }).eq('id', fila.id);
    return;
  }

  let cambios: Record<string, unknown>;
  let despues: 'sold' | 'reserved';
  let texto: string;
  if (fila.estado_leido === 'vendido') {
    despues = 'sold';
    const vendidoEn = precio ?? antes.price_cents;
    cambios = { status: 'sold', sold_at: fila.enviado_at, sold_price_cents: vendidoEn };
    texto = `✅ #${numero} · ${desc} · vendida ${soles(vendidoEn)}`;
  } else {
    despues = 'reserved';
    const adelanto = /zapat/i.test(prenda.category_name ?? '') ? ADELANTO_ZAPATILLAS : ADELANTO;
    // El precio acordado queda como precio de la prenda (la venta no se puede
    // fijar antes de tiempo: el trigger la limpia mientras no esté vendida).
    cambios = { status: 'reserved', reserved_at: fila.enviado_at, reserved_deposit_cents: adelanto };
    if (precio && precio !== antes.price_cents) cambios.price_cents = precio;
    const vence = new Date(new Date(fila.enviado_at).getTime() + 5 * 86_400_000).toISOString();
    texto = `🟡 #${numero} · ${desc} · separada ${soles(precio ?? antes.price_cents)} · vence ${fechaLima(vence)}`;
  }

  // Solo si nadie la cambió mientras tanto.
  const { data: hecho, error } = await supabase
    .from('items')
    .update(cambios)
    .eq('id', prenda.id)
    .eq('status', antes.status)
    .select('id, reserve_expires_at');
  if (error || !hecho?.length) throw new Error(error?.message ?? 'La prenda cambió mientras la marcaba');
  if (despues === 'reserved' && hecho[0].reserve_expires_at) {
    texto = texto.replace(/vence .*$/, `vence ${fechaLima(hecho[0].reserve_expires_at)}`);
  }

  await supabase
    .from('registro_whatsapp')
    .update({
      item_id: prenda.id,
      accion: despues === 'sold' ? 'vendida' : 'separada',
      detalle: null,
      antes,
      despues_status: despues,
      deshecho_at: null,
    })
    .eq('id', fila.id);
  const id = await responder(aj, fila.chat_id, citado, texto);
  if (id) await supabase.from('registro_whatsapp').update({ respuesta_id: id }).eq('id', fila.id);
}

async function modeloDe(storeId: string) {
  const { data } = await supabase.from('agent_settings').select('model').eq('store_id', storeId).maybeSingle();
  return (data?.model as string | undefined) || MODELO_POR_DEFECTO;
}

/** Lee la foto y elige la prenda, sin marcar nada (también lo usa el modo prueba). */
async function reconocer(storeId: string, modelo: string, foto: Imagen, ruta: string) {
  const lectura = await leerFoto(modelo, foto);
  const vacio = { lectura, candidatas: [] as Prenda[], eleccion: null, distancias: new Map<string, number>() };
  if (lectura.estado === 'ninguno') return vacio;
  const huella = await huellaDe(ruta).catch(() => null);
  const { candidatas, distancias } = await buscarCandidatas(storeId, lectura, huella);
  if (!candidatas.length) return { ...vacio, distancias };
  const { eleccion, comparadas } = await elegir(modelo, foto, candidatas);
  return { lectura, candidatas: comparadas, eleccion, distancias };
}

/** ¿Alcanza para marcar sola? Alta: sí. Media: solo si además la talla o la huella cuadran. */
function bastaParaMarcar(
  eleccion: { prenda: Prenda; seguridad: string } | null,
  lectura: Lectura,
  distancias: Map<string, number>,
) {
  if (!eleccion) return false;
  if (eleccion.seguridad === 'alta') return true;
  if (eleccion.seguridad !== 'media') return false;
  const talla = normalizar(eleccion.prenda.size_label ?? '');
  const tallaCuadra = !!lectura.talla && talla === normalizar(lectura.talla);
  const huellaCuadra = (distancias.get(eleccion.prenda.id) ?? Infinity) < 14;
  return tallaCuadra || huellaCuadra;
}

/** "15:42" de la captura → hoy a esa hora en Lima (o ayer, si todavía no llega esa hora). */
function horaDeLaCaptura(hora: string): string | null {
  const m = hora.match(/^(\d{1,2}):(\d{2})$/);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  const hoyLima = new Date(Date.now() - 5 * 3_600_000).toISOString().slice(0, 10);
  let t = new Date(`${hoyLima}T${m[1].padStart(2, '0')}:${m[2]}:00-05:00`);
  if (t.getTime() > Date.now() + 5 * 60_000) t = new Date(t.getTime() - 86_400_000);
  return t.toISOString();
}

/**
 * Lee una foto ya guardada en `ruta` y marca la prenda (o deja la duda).
 * `citado` es el mensaje del grupo al que se responde (null si se subió
 * desde el ícono: ahí no hay grupo).
 */
async function procesar(aj: Ajustes, fila: Fila, bytes: Uint8Array, tipo: Imagen['mediaType'], ruta: string, citado: string | null) {
  try {
    const foto: Imagen = { mediaType: tipo, data: aBase64(bytes) };
    const modelo = await modeloDe(aj.store_id);
    const { lectura, eleccion, distancias, candidatas } = await reconocer(aj.store_id, modelo, foto, ruta);
    const precioCents = lectura.precio_soles > 0 ? Math.round(lectura.precio_soles * 100) : null;
    await supabase
      .from('registro_whatsapp')
      .update({
        foto_path: ruta,
        estado_leido: lectura.estado,
        talla_leida: lectura.talla || null,
        precio_cents: precioCents,
        prenda_leida: lectura.prenda || null,
        candidatas: candidatas.slice(0, 6).map((c) => c.id),
      })
      .eq('id', fila.id);
    fila.estado_leido = lectura.estado;
    fila.precio_cents = precioCents;
    const horaCaptura = !fila.chat_id ? horaDeLaCaptura(lectura.hora) : null;
    if (horaCaptura) {
      fila.enviado_at = horaCaptura;
      await supabase.from('registro_whatsapp').update({ enviado_at: horaCaptura }).eq('id', fila.id);
    }

    if (lectura.estado === 'ninguno') {
      // Una foto sin sticker (o una captura cualquiera): no se responde.
      await supabase.from('registro_whatsapp').update({ accion: 'ignorada', detalle: 'Sin sticker de separado o vendido' }).eq('id', fila.id);
      return;
    }

    if (eleccion && bastaParaMarcar(eleccion, lectura, distancias)) {
      await marcar(aj, fila, eleccion.prenda, citado);
      return;
    }

    const datos = [lectura.prenda, lectura.talla, precioCents ? soles(precioCents) : ''].filter(Boolean).join(' · ');
    await supabase
      .from('registro_whatsapp')
      .update({ accion: 'duda', sugerida_id: eleccion?.prenda.id ?? null, detalle: 'No estuvo seguro' })
      .eq('id', fila.id);
    const pregunta = eleccion
      ? `❓ ¿Es la #${numeroDe(eleccion.prenda.code)} (${descripcion(eleccion.prenda)})? Respóndeme esta foto con *sí*, o con el número correcto.`
      : `❓ No encontré esta prenda en Percha (${datos}). Respóndeme esta foto con su número, ej. *1090*.`;
    const id = await responder(aj, fila.chat_id, citado, pregunta);
    if (id) await supabase.from('registro_whatsapp').update({ respuesta_id: id }).eq('id', fila.id);
  } catch (e) {
    const crudo = e instanceof Error ? e.message : String(e);
    // Sin saldo en Anthropic: que se entienda qué hacer, no el error en inglés.
    const detalle = /credit balance/i.test(crudo)
      ? 'La IA se quedó sin saldo (Anthropic). Recarga y vuelve a subir la foto.'
      : crudo.slice(0, 200);
    await supabase.from('registro_whatsapp').update({ accion: 'error', detalle }).eq('id', fila.id);
    const id = await responder(aj, fila.chat_id, citado, '⚠️ No pude leer esta foto. Márcala a mano en Percha, por favor.');
    if (id) await supabase.from('registro_whatsapp').update({ respuesta_id: id }).eq('id', fila.id);
  }
}

/** Foto que llegó al grupo de WhatsApp. */
async function registrarFoto(aj: Ajustes, m: MensajeWhapi) {
  const enviado = m.timestamp ? new Date(m.timestamp * 1000).toISOString() : new Date().toISOString();
  // La fila única por mensaje evita procesar dos veces si Whapi reintenta.
  const { data: nueva, error } = await supabase
    .from('registro_whatsapp')
    .insert({
      store_id: aj.store_id,
      mensaje_id: m.id,
      chat_id: m.chat_id,
      autor: m.from_name ?? m.from ?? null,
      enviado_at: enviado,
    })
    .select('*')
    .single();
  if (error || !nueva) return;
  const fila = nueva as Fila;

  const bajada = await bajarFoto(m.image!).catch(() => null);
  if (!bajada) {
    await supabase.from('registro_whatsapp').update({ accion: 'error', detalle: 'No pude bajar la foto de WhatsApp' }).eq('id', fila.id);
    return;
  }
  const ruta = `${aj.store_id}/_registro/${fila.id}.jpg`;
  await supabase.storage.from(FOTOS).upload(ruta, bajada.bytes, { contentType: bajada.tipo, upsert: true });
  await procesar(aj, fila, bajada.bytes, bajada.tipo, ruta, m.id);
}

/** Respuesta a una foto (o a lo que respondió Percha): «sí», «no» o el número correcto. */
async function corregir(aj: Ajustes, m: MensajeWhapi, texto: string) {
  const citado = m.context!.quoted_id!;
  const { data: filas } = await supabase
    .from('registro_whatsapp')
    .select('*')
    .eq('store_id', aj.store_id)
    .or(`mensaje_id.eq."${citado.replace(/"/g, '')}",respuesta_id.eq."${citado.replace(/"/g, '')}"`)
    .limit(1);
  const fila = filas?.[0] as Fila | undefined;
  if (!fila) return;
  const t = normalizar(texto);
  const marcada = !!fila.despues_status && !fila.deshecho_at;

  const numero = t.match(/^#?\s*(\d{1,6})$/)?.[1] ?? t.match(/#\s*(\d{1,6})\b/)?.[1];
  if (numero) {
    const code = `PR-${numero.padStart(6, '0')}`;
    const { data: prenda } = await supabase
      .from('items_view')
      .select(COLUMNAS_PRENDA)
      .eq('store_id', aj.store_id)
      .eq('code', code)
      .maybeSingle();
    if (!prenda) {
      await responder(aj, m.chat_id, m.id, `No encontré la #${numero} en Percha.`);
      return;
    }
    if (!fila.estado_leido || fila.estado_leido === 'ninguno') {
      await responder(aj, m.chat_id, m.id, 'No sé si esta foto es separada o vendida. Márcala a mano en Percha, por favor.');
      return;
    }
    if (marcada) {
      const r = await supabase.rpc('registro_deshacer', { p_id: fila.id });
      if (r.data !== 'ok') {
        await responder(aj, m.chat_id, m.id, `No pude cambiarla: ${r.data ?? r.error?.message ?? 'error'}. Corrígela en Percha.`);
        return;
      }
    }
    await marcar(aj, fila, prenda as Prenda, fila.mensaje_id);
    return;
  }

  if (/^(si|sip|ok|okey|eso|esa|correcto|exacto)\b/.test(t) && fila.accion === 'duda' && fila.sugerida_id) {
    const { data: prenda } = await supabase.from('items_view').select(COLUMNAS_PRENDA).eq('id', fila.sugerida_id).maybeSingle();
    if (prenda) await marcar(aj, fila, prenda as Prenda, fila.mensaje_id);
    return;
  }

  if (/^(no|nop|deshacer|deshaz|mal|error|borra|borrar|equivocado)\b/.test(t)) {
    if (!marcada) {
      await responder(aj, m.chat_id, m.id, 'Ok, no marqué nada con esta foto.');
      return;
    }
    const r = await supabase.rpc('registro_deshacer', { p_id: fila.id });
    const { data: prenda } = await supabase.from('items').select('code').eq('id', fila.item_id!).maybeSingle();
    const n = prenda ? `#${numeroDe(prenda.code)}` : 'la prenda';
    await responder(
      aj,
      m.chat_id,
      m.id,
      r.data === 'ok'
        ? `↩️ Listo, deshice ${n}: volvió a como estaba. Si sabes cuál era, respóndeme la foto con su número.`
        : `No pude deshacerlo (${r.data ?? r.error?.message ?? 'error'}). Corrígela en Percha.`,
    );
  }
}

async function atender(aj: Ajustes, m: MensajeWhapi) {
  if (m.from_me || !m.id || !m.chat_id?.endsWith('@g.us')) return;
  const texto = (m.text?.body ?? '').trim();

  // Elegir el grupo: alguien escribe «activar registro» en él.
  if (m.type === 'text' && normalizar(texto) === 'activar registro') {
    await supabase
      .from('registro_ajustes')
      .update({ grupo_id: m.chat_id, grupo_nombre: m.chat_name ?? null, activo: true, updated_at: new Date().toISOString() })
      .eq('store_id', aj.store_id);
    await responder(
      { ...aj, responder: true },
      m.chat_id,
      m.id,
      '✅ Listo. Desde ahora leo las fotos de este grupo con sticker SEPARADO o VENDIDO y las marco en Percha.\n\nSi me equivoco, respóndeme la foto con *no* para deshacer, o con el número correcto de la prenda.',
    );
    return;
  }

  if (!aj.activo || !aj.grupo_id || m.chat_id !== aj.grupo_id) return;
  if (m.type === 'image' && m.image) return await registrarFoto(aj, m);
  if (m.type === 'text' && m.context?.quoted_id && texto) return await corregir(aj, m, texto);
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

/** Quién sube desde el ícono: su sesión de Percha, y que sea de esa tienda. */
async function personaDe(req: Request, storeId: string) {
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token || !storeId) return null;
  const { data } = await supabase.auth.getUser(token);
  const usuario = data?.user;
  if (!usuario) return null;
  const { data: miembro } = await supabase
    .from('store_members')
    .select('role')
    .eq('store_id', storeId)
    .eq('user_id', usuario.id)
    .maybeSingle();
  if (!miembro) return null;
  const { data: perfil } = await supabase.from('profiles').select('full_name').eq('id', usuario.id).maybeSingle();
  return { id: usuario.id, nombre: (perfil?.full_name as string | null) || usuario.email?.split('@')[0] || 'Percha' };
}

async function ajustesDe(storeId: string): Promise<Ajustes> {
  const columnas = 'store_id, activo, grupo_id, grupo_nombre, responder';
  const { data } = await supabase.from('registro_ajustes').select(columnas).eq('store_id', storeId).maybeSingle();
  if (data) return data as Ajustes;
  const { data: nueva } = await supabase.from('registro_ajustes').insert({ store_id: storeId }).select(columnas).single();
  return nueva as Ajustes;
}

const COLUMNAS_RESULTADO = 'id, accion, detalle, item_id, sugerida_id, despues_status';

/** Desde el ícono «Registro»: la foto ya está en el almacenamiento; se lee y se marca. */
async function subidaDesdeLaApp(req: Request, cuerpo: { storeId?: string; ruta?: string }) {
  const storeId = String(cuerpo.storeId ?? '');
  const ruta = String(cuerpo.ruta ?? '');
  const persona = await personaDe(req, storeId);
  if (!persona) return Response.json({ error: 'No autorizado' }, { status: 401, headers: CORS });
  if (!ruta.startsWith(`${storeId}/_registro/`) || ruta.includes('..')) {
    return Response.json({ error: 'Ruta inválida' }, { status: 400, headers: CORS });
  }
  const aj = await ajustesDe(storeId);
  const { data: nueva, error } = await supabase
    .from('registro_whatsapp')
    .insert({ store_id: storeId, mensaje_id: `app:${ruta}`, autor: persona.nombre, foto_path: ruta })
    .select('*')
    .single();
  if (error || !nueva) return Response.json({ error: 'Esta foto ya se subió' }, { status: 409, headers: CORS });
  const fila = nueva as Fila;

  const { data: archivo } = await supabase.storage.from(FOTOS).download(ruta);
  if (!archivo) {
    await supabase.from('registro_whatsapp').update({ accion: 'error', detalle: 'No encontré la foto subida' }).eq('id', fila.id);
  } else {
    const tipo = tipoDeImagen(archivo.type) ?? 'image/jpeg';
    await procesar(aj, fila, new Uint8Array(await archivo.arrayBuffer()), tipo, ruta, null);
  }
  const { data: final } = await supabase.from('registro_whatsapp').select(COLUMNAS_RESULTADO).eq('id', fila.id).single();
  return Response.json(final, { headers: CORS });
}

/** Desde el ícono: «era esta» (code) o «ninguna» (code vacío) para una foto con duda. */
async function confirmarDesdeLaApp(req: Request, cuerpo: { filaId?: string; code?: string | null }) {
  const { data: existe } = await supabase.from('registro_whatsapp').select('*').eq('id', String(cuerpo.filaId ?? '')).maybeSingle();
  const fila = existe as Fila | null;
  if (!fila) return Response.json({ error: 'No existe' }, { status: 404, headers: CORS });
  if (!(await personaDe(req, fila.store_id))) return Response.json({ error: 'No autorizado' }, { status: 401, headers: CORS });

  if (!cuerpo.code) {
    await supabase.from('registro_whatsapp').update({ accion: 'ignorada', detalle: 'Ninguna era: marcar a mano' }).eq('id', fila.id);
  } else {
    if (!fila.estado_leido || fila.estado_leido === 'ninguno') {
      return Response.json({ error: 'No sé si es separada o vendida' }, { status: 400, headers: CORS });
    }
    const { data: prenda } = await supabase
      .from('items_view')
      .select(COLUMNAS_PRENDA)
      .eq('store_id', fila.store_id)
      .eq('code', cuerpo.code)
      .maybeSingle();
    if (!prenda) return Response.json({ error: 'No encontré esa prenda' }, { status: 404, headers: CORS });
    if (fila.despues_status && !fila.deshecho_at) {
      const r = await supabase.rpc('registro_deshacer', { p_id: fila.id });
      if (r.data !== 'ok') return Response.json({ error: `No pude cambiarla: ${r.data ?? r.error?.message}` }, { status: 409, headers: CORS });
    }
    try {
      await marcar(await ajustesDe(fila.store_id), fila, prenda as Prenda, null);
    } catch (e) {
      return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 409, headers: CORS });
    }
  }
  const { data: final } = await supabase.from('registro_whatsapp').select(COLUMNAS_RESULTADO).eq('id', fila.id).single();
  return Response.json(final, { headers: CORS });
}

/** Desde el ícono: volver a leer una foto que falló (la foto ya está guardada). */
async function reintentarDesdeLaApp(req: Request, cuerpo: { filaId?: string }) {
  const { data: existe } = await supabase.from('registro_whatsapp').select('*').eq('id', String(cuerpo.filaId ?? '')).maybeSingle();
  const fila = existe as Fila | null;
  if (!fila) return Response.json({ error: 'No existe' }, { status: 404, headers: CORS });
  if (!(await personaDe(req, fila.store_id))) return Response.json({ error: 'No autorizado' }, { status: 401, headers: CORS });
  if (fila.accion !== 'error' || !fila.foto_path || fila.despues_status) {
    return Response.json({ error: 'Esta foto no se puede reintentar' }, { status: 409, headers: CORS });
  }
  // Solo una a la vez: si otro toque ya la tomó, no se lee dos veces.
  const { data: tomada } = await supabase
    .from('registro_whatsapp')
    .update({ accion: 'procesando', detalle: null })
    .eq('id', fila.id)
    .eq('accion', 'error')
    .select('id');
  if (!tomada?.length) return Response.json({ error: 'Ya se está leyendo' }, { status: 409, headers: CORS });

  const { data: archivo } = await supabase.storage.from(FOTOS).download(fila.foto_path);
  if (!archivo) {
    await supabase.from('registro_whatsapp').update({ accion: 'error', detalle: 'No encontré la foto guardada' }).eq('id', fila.id);
  } else {
    const tipo = tipoDeImagen(archivo.type) ?? 'image/jpeg';
    await procesar(await ajustesDe(fila.store_id), fila, new Uint8Array(await archivo.arrayBuffer()), tipo, fila.foto_path, null);
  }
  const { data: final } = await supabase.from('registro_whatsapp').select(COLUMNAS_RESULTADO).eq('id', fila.id).single();
  return Response.json(final, { headers: CORS });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return new Response('ok');
  const clave = new URL(req.url).searchParams.get('clave') ?? '';

  // Desde el ícono «Registro» (con la sesión de Percha, sin clave).
  if (!clave) {
    const desdeApp = await req.json().catch(() => null);
    if (desdeApp?.subida) return await subidaDesdeLaApp(req, desdeApp.subida);
    if (desdeApp?.confirmar) return await confirmarDesdeLaApp(req, desdeApp.confirmar);
    if (desdeApp?.reintentar) return await reintentarDesdeLaApp(req, desdeApp.reintentar);
    return new Response('No autorizado', { status: 401, headers: CORS });
  }

  // Desde Whapi (grupo de WhatsApp) o el modo prueba: con la clave del link.
  if (clave.length < 32) return new Response('No autorizado', { status: 401 });
  const { data: aj } = await supabase
    .from('registro_ajustes')
    .select('store_id, activo, grupo_id, grupo_nombre, responder')
    .eq('clave', clave)
    .maybeSingle();
  if (!aj) return new Response('No autorizado', { status: 401 });

  const cuerpo = await req.json().catch(() => null);

  // Modo prueba: {"prueba": {"url": "<foto>"}} lee la foto y dice qué prenda
  // marcaría, SIN marcar nada ni responder en el grupo.
  if (typeof cuerpo?.prueba?.url === 'string') {
    const bajada = await bajarFoto({ link: cuerpo.prueba.url });
    if (!bajada) return Response.json({ error: 'No pude bajar la foto' }, { status: 400 });
    const ruta = `${aj.store_id}/_registro/prueba-${crypto.randomUUID()}.jpg`;
    await supabase.storage.from(FOTOS).upload(ruta, bajada.bytes, { contentType: bajada.tipo });
    try {
      const modelo = await modeloDe(aj.store_id);
      const foto: Imagen = { mediaType: bajada.tipo, data: aBase64(bajada.bytes) };
      const { lectura, candidatas, eleccion, distancias } = await reconocer(aj.store_id, modelo, foto, ruta);
      return Response.json({
        lectura,
        candidatas: candidatas.map((c) => ({ code: c.code, talla: c.size_label, precio: c.price_cents / 100, estado: c.effective_status, huella: distancias.get(c.id) ?? null })),
        eleccion: eleccion ? { code: eleccion.prenda.code, seguridad: eleccion.seguridad } : null,
        marcaria: bastaParaMarcar(eleccion, lectura, distancias),
      });
    } finally {
      await supabase.storage.from(FOTOS).remove([ruta]);
    }
  }

  const mensajes: MensajeWhapi[] = Array.isArray(cuerpo?.messages) ? cuerpo.messages : [];
  if (mensajes.length) {
    // Whapi espera respuesta rápida: se contesta ya y se trabaja después.
    EdgeRuntime.waitUntil(
      (async () => {
        for (const m of mensajes) {
          try {
            await atender(aj as Ajustes, m);
          } catch (e) {
            console.error('registro-whatsapp', m?.id, e);
          }
        }
      })(),
    );
  }
  return Response.json({ ok: true });
});
