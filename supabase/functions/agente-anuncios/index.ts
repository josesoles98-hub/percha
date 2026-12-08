// Función Edge: el agente de anuncios (el «analista»).
//
// Tres formas de llamarla:
//   · {"tipo":"diario"}  → la llama pg_cron a las 8:30 de Lima (migración
//     20261207120000). Para cada tienda con el agente activo lee Meta y
//     Percha, escribe un informe y propone cambios.
//   · {"tipo":"ahora"}   → igual, pero desde el botón «Revisar ahora» de
//     /agente-anuncios (sesión de la dueña, solo su tienda).
//   · {"tipo":"decidir","id":"…","decision":"aprobar"|"rechazar"} → la dueña
//     aprueba o rechaza una recomendación. Solo al aprobar se toca Meta.
//
// Reglas de oro:
//   · NADA se aplica sin «Aprobar». El agente solo propone.
//   · Las acciones posibles salen de reglas fijas (este archivo), con los ids
//     reales de Meta. La IA solo elige cuáles mostrar y las explica en
//     palabras simples: no puede inventar una acción ni un id.
//   · Solo se tocan las campañas listadas en ajustes_agente_anuncios.campanas.
//
// Necesita el secreto META_TOKEN (usuario del sistema con ads_read y
// ads_management sobre la cuenta publicitaria).

import Anthropic from 'npm:@anthropic-ai/sdk@1.14.0';
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3';

const URL_SUPABASE = Deno.env.get('SUPABASE_URL')!;
const admin = createClient(URL_SUPABASE, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const anthropic = new Anthropic();
const MODELO = 'claude-opus-5-5';
const GRAPH = 'https://graph.facebook.com/v23.0';

webpush.setVapidDetails(
  Deno.env.get('VAPID_SUBJECT')!,
  Deno.env.get('VAPID_PUBLIC_KEY')!,
  Deno.env.get('VAPID_PRIVATE_KEY')!,
);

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

// ── Tipos ───────────────────────────────────────────────────────────────

interface Ajustes {
  store_id: string;
  activo: boolean;
  cuenta_anuncios: string;
  campanas: string[];
  costo_objetivo_cents: number;
  presupuesto_max_cents: number;
  subida_max_pct: number;
}

interface Accion {
  [k: string]: unknown;
}

interface Candidata {
  clave: string;
  tipo: 'presupuesto' | 'pausar_anuncio';
  titulo: string;
  porque: string;
  accion: Accion;
}

interface FilaInsight {
  campaign_id?: string;
  campaign_name?: string;
  ad_id?: string;
  ad_name?: string;
  date_start?: string;
  spend?: string;
  impressions?: string;
  reach?: string;
  frequency?: string;
  ctr?: string;
  actions?: { action_type: string; value: string }[];
}

// ── Meta ────────────────────────────────────────────────────────────────

class MetaError extends Error {}

async function graph<T>(
  ruta: string,
  params: Record<string, string> = {},
  metodo: 'GET' | 'POST' = 'GET',
): Promise<T> {
  const token = Deno.env.get('META_TOKEN');
  if (!token) throw new MetaError('Falta conectar Meta (secreto META_TOKEN).');
  const url = new URL(`${GRAPH}/${ruta}`);
  let cuerpo: string | undefined;
  if (metodo === 'GET') {
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  } else {
    cuerpo = new URLSearchParams(params).toString();
  }
  const res = await fetch(url, {
    method: metodo,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(cuerpo ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
    },
    body: cuerpo,
  });
  const datos = await res.json().catch(() => ({}));
  if (!res.ok || datos?.error) throw new MetaError(`Meta: ${datos?.error?.message ?? `HTTP ${res.status}`}`);
  return datos as T;
}

async function insights(
  cuenta: string,
  nivel: 'campaign' | 'ad',
  campanas: string[],
  extra: Record<string, string>,
): Promise<FilaInsight[]> {
  const filas: FilaInsight[] = [];
  let r = await graph<{ data: FilaInsight[]; paging?: { next?: string } }>(`act_${cuenta}/insights`, {
    level: nivel,
    fields:
      nivel === 'campaign'
        ? 'campaign_id,campaign_name,spend,impressions,reach,frequency,ctr,actions'
        : 'ad_id,ad_name,campaign_id,spend,impressions,frequency,ctr,actions',
    filtering: JSON.stringify([{ field: 'campaign.id', operator: 'IN', value: campanas }]),
    limit: '200',
    ...extra,
  });
  filas.push(...r.data);
  // Paginación (rara: pocas campañas y anuncios).
  for (let i = 0; i < 5 && r.paging?.next; i++) {
    const res = await fetch(r.paging.next, { headers: { Authorization: `Bearer ${Deno.env.get('META_TOKEN')}` } });
    r = await res.json();
    filas.push(...(r.data ?? []));
  }
  return filas;
}

/** Personas que tocaron «Unirme» (evento Lead del píxel). */
function leads(f: FilaInsight) {
  const a = f.actions ?? [];
  const v = (t: string) => Number(a.find((x) => x.action_type === t)?.value ?? 0);
  return Math.max(v('lead'), v('offsite_conversion.fb_pixel_lead'), v('onsite_web_lead'));
}

/** Compras avisadas a Meta (CAPI desde Percha). */
function compras(f: FilaInsight) {
  const a = f.actions ?? [];
  const v = (t: string) => Number(a.find((x) => x.action_type === t)?.value ?? 0);
  return Math.max(v('purchase'), v('offsite_conversion.fb_pixel_purchase'), v('omni_purchase'));
}

const soles = (s?: string | number) => Math.round(Number(s ?? 0) * 100) / 100;

// ── Percha ──────────────────────────────────────────────────────────────

function fechaLima(desplazamientoDias = 0) {
  return new Date(Date.now() + desplazamientoDias * 86_400_000).toLocaleDateString('en-CA', {
    timeZone: 'America/Lima',
  });
}

async function datosPercha(storeId: string) {
  const desde7 = `${fechaLima(-7)}T00:00:00-05:00`;
  const desdeAyer = `${fechaLima(-1)}T00:00:00-05:00`;
  const hoy = `${fechaLima(0)}T00:00:00-05:00`;

  const { data: pedidos } = await admin
    .from('orders')
    .select('id, customer_id, origen, created_at, status')
    .eq('store_id', storeId)
    .neq('status', 'cancelled')
    .gte('created_at', desde7)
    .lt('created_at', hoy);

  const clientes = [...new Set((pedidos ?? []).map((p) => p.customer_id).filter(Boolean))];
  // Primer pedido de cada cliente: así se sabe si es cliente nuevo.
  const primero = new Map<string, string>();
  for (let i = 0; i < clientes.length; i += 200) {
    const { data } = await admin
      .from('orders')
      .select('customer_id, created_at')
      .eq('store_id', storeId)
      .in('customer_id', clientes.slice(i, i + 200))
      .order('created_at', { ascending: true });
    for (const o of data ?? []) if (!primero.has(o.customer_id)) primero.set(o.customer_id, o.created_at);
  }
  const esNuevo = (p: { customer_id: string; created_at: string }) => primero.get(p.customer_id) === p.created_at;

  const origen: Record<string, number> = {};
  for (const p of pedidos ?? []) if (p.origen) origen[p.origen] = (origen[p.origen] ?? 0) + 1;

  const { data: vendidas } = await admin
    .from('items')
    .select('sold_price_cents, price_cents, sold_at')
    .eq('store_id', storeId)
    .eq('status', 'sold')
    .gte('sold_at', desde7)
    .lt('sold_at', hoy);

  const { count: comprasAvisadas } = await admin
    .from('meta_compras')
    .select('order_id', { count: 'exact', head: true })
    .eq('store_id', storeId)
    .gte('created_at', desde7);

  return {
    pedidos_7d: pedidos?.length ?? 0,
    clientes_nuevos_7d: (pedidos ?? []).filter(esNuevo).length,
    clientes_nuevos_ayer: (pedidos ?? []).filter((p) => esNuevo(p) && p.created_at >= desdeAyer).length,
    como_nos_conocieron_7d: origen,
    prendas_vendidas_7d: vendidas?.length ?? 0,
    ventas_7d_soles: Math.round((vendidas ?? []).reduce((s, v) => s + (v.sold_price_cents ?? v.price_cents ?? 0), 0) / 100),
    compras_avisadas_a_meta_7d: comprasAvisadas ?? 0,
  };
}

// ── Reglas: de aquí salen las únicas acciones posibles ─────────────────

async function analizar(aj: Ajustes) {
  const cuenta = await graph<{ account_status: number; disable_reason?: number; currency: string; name: string }>(
    `act_${aj.cuenta_anuncios}`,
    { fields: 'account_status,disable_reason,currency,name' },
  );

  const campanas = await Promise.all(
    aj.campanas.map((id) =>
      graph<{ id: string; name: string; daily_budget?: string; effective_status: string }>(id, {
        fields: 'id,name,daily_budget,effective_status',
      }),
    ),
  );

  const diarias = await insights(aj.cuenta_anuncios, 'campaign', aj.campanas, {
    date_preset: 'last_14d',
    time_increment: '1',
  });
  const anuncios = await insights(aj.cuenta_anuncios, 'ad', aj.campanas, { date_preset: 'last_7d' });

  const objetivo = aj.costo_objetivo_cents / 100;
  const candidatas: Candidata[] = [];
  const resumenCampanas = [];

  // Cambios de presupuesto aprobados en los últimos 3 días: no subir otra vez
  // tan pronto (Meta necesita unos días para acomodarse).
  const { data: recientes } = await admin
    .from('recomendaciones_anuncios')
    .select('accion, decidido_at')
    .eq('store_id', aj.store_id)
    .eq('tipo', 'presupuesto')
    .eq('estado', 'aplicada')
    .gte('decidido_at', new Date(Date.now() - 3 * 86_400_000).toISOString());
  const tocadasHace3 = new Set((recientes ?? []).map((r) => (r.accion as Accion)?.campaign_id as string));

  for (const c of campanas) {
    const dias = diarias
      .filter((d) => d.campaign_id === c.id)
      .map((d) => ({
        fecha: d.date_start!,
        gasto: soles(d.spend),
        unirme: leads(d),
        compras: compras(d),
        frecuencia: soles(d.frequency),
      }))
      .sort((a, b) => a.fecha.localeCompare(b.fecha));
    const ultimos3 = dias.slice(-3);
    const ultimos7 = dias.slice(-7);
    const suma = (arr: typeof dias, k: 'gasto' | 'unirme' | 'compras') => arr.reduce((s, d) => s + d[k], 0);
    const costo = (arr: typeof dias) => (suma(arr, 'unirme') ? suma(arr, 'gasto') / suma(arr, 'unirme') : null);
    const presupuesto = Number(c.daily_budget ?? 0);
    const frecuencia7 = soles(
      (await insights(aj.cuenta_anuncios, 'campaign', [c.id], { date_preset: 'last_7d' }))[0]?.frequency,
    );

    resumenCampanas.push({
      campaign_id: c.id,
      nombre: c.name,
      estado: c.effective_status,
      presupuesto_diario_soles: presupuesto / 100,
      ultimos_14_dias: dias,
      gasto_7d: Math.round(suma(ultimos7, 'gasto') * 100) / 100,
      unirme_7d: suma(ultimos7, 'unirme'),
      costo_por_unirme_7d: costo(ultimos7),
      compras_meta_7d: suma(ultimos7, 'compras'),
      frecuencia_7d: frecuencia7,
    });

    if (!presupuesto || c.effective_status !== 'ACTIVE') continue;

    const diasBuenos = ultimos3.filter((d) => d.gasto > 0 && d.unirme > 0 && d.gasto / d.unirme <= objetivo);
    const diasCaros = ultimos3.filter((d) => d.gasto > 0 && (d.unirme === 0 || d.gasto / d.unirme > objetivo));

    if (
      ultimos3.length === 3 &&
      diasBuenos.length === 3 &&
      frecuencia7 < 2.5 &&
      presupuesto < aj.presupuesto_max_cents &&
      !tocadasHace3.has(c.id)
    ) {
      const nuevo = Math.min(
        aj.presupuesto_max_cents,
        Math.round((presupuesto * (1 + aj.subida_max_pct / 100)) / 100) * 100,
      );
      if (nuevo > presupuesto) {
        candidatas.push({
          clave: `subir:${c.id}`,
          tipo: 'presupuesto',
          titulo: `Subir «${c.name}» de S/${presupuesto / 100} a S/${nuevo / 100} al día`,
          porque: `Los últimos 3 días costó S/${costo(ultimos3)?.toFixed(2)} por persona (objetivo ≤ S/${objetivo.toFixed(2)}) y la frecuencia de 7 días es ${frecuencia7}.`,
          accion: { campaign_id: c.id, de_cents: presupuesto, a_cents: nuevo },
        });
      }
    } else if (diasCaros.length >= 2 && !tocadasHace3.has(c.id)) {
      const nuevo = Math.max(1000, Math.round((presupuesto * 0.8) / 100) * 100);
      if (nuevo < presupuesto) {
        candidatas.push({
          clave: `bajar:${c.id}`,
          tipo: 'presupuesto',
          titulo: `Bajar «${c.name}» de S/${presupuesto / 100} a S/${nuevo / 100} al día`,
          porque: `${diasCaros.length} de los últimos 3 días costó más de S/${objetivo.toFixed(2)} por persona.`,
          accion: { campaign_id: c.id, de_cents: presupuesto, a_cents: nuevo },
        });
      }
    }
  }

  // Anuncios: caro con gasto suficiente y hay otros mejores → pausar.
  const porAnuncio = anuncios.map((a) => ({
    ad_id: a.ad_id!,
    nombre: a.ad_name ?? a.ad_id!,
    campaign_id: a.campaign_id,
    gasto_7d: soles(a.spend),
    unirme_7d: leads(a),
    compras_7d: compras(a),
    frecuencia_7d: soles(a.frequency),
    ctr_7d: soles(a.ctr),
    costo_por_unirme: leads(a) ? Math.round((soles(a.spend) / leads(a)) * 100) / 100 : null,
  }));
  const conGasto = porAnuncio.filter((a) => a.gasto_7d > 0);
  for (const a of conGasto) {
    const caro = a.gasto_7d >= 10 && (a.costo_por_unirme === null || a.costo_por_unirme > objetivo * 1.5);
    const hayMejores = conGasto.some(
      (o) => o.ad_id !== a.ad_id && o.costo_por_unirme !== null && o.costo_por_unirme <= objetivo,
    );
    if (caro && hayMejores) {
      candidatas.push({
        clave: `pausar:${a.ad_id}`,
        tipo: 'pausar_anuncio',
        titulo: `Pausar el anuncio «${a.nombre}»`,
        porque: `En 7 días gastó S/${a.gasto_7d} y costó ${a.costo_por_unirme === null ? 'sin resultados' : `S/${a.costo_por_unirme} por persona`}; otros anuncios de la campaña rinden mejor.`,
        accion: { ad_id: a.ad_id, nombre: a.nombre },
      });
    }
  }

  return {
    datos: {
      fecha: fechaLima(0),
      cuenta: { nombre: cuenta.name, estado: cuenta.account_status, motivo: cuenta.disable_reason ?? null },
      objetivo_costo_por_unirme_soles: objetivo,
      campanas: resumenCampanas,
      anuncios_7d: porAnuncio.sort((a, b) => b.gasto_7d - a.gasto_7d),
      percha: await datosPercha(aj.store_id),
    },
    candidatas,
  };
}

// ── La IA: explicar y priorizar ─────────────────────────────────────────

const ESQUEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['titular', 'resumen', 'acciones', 'consejos'],
  properties: {
    titular: { type: 'string', description: 'Una línea, máximo 90 caracteres, con lo más importante del día.' },
    resumen: {
      type: 'string',
      description: 'Entre 3 y 6 líneas en español simple de Perú, tuteando, sin palabras técnicas en inglés.',
    },
    acciones: {
      type: 'array',
      description: 'Las acciones candidatas que vale la pena proponer hoy, en orden de importancia.',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['clave', 'explicacion'],
        properties: {
          clave: { type: 'string', description: 'La clave exacta de una acción candidata.' },
          explicacion: { type: 'string', description: 'Por qué conviene, en 1 o 2 oraciones simples.' },
        },
      },
    },
    consejos: {
      type: 'array',
      description: 'Hasta 3 consejos que la dueña tiene que hacer ella (no son cambios automáticos).',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['titulo', 'explicacion'],
        properties: { titulo: { type: 'string' }, explicacion: { type: 'string' } },
      },
    },
  },
} as const;

const INSTRUCCIONES = `Eres el analista de anuncios de Meta de AV Club (American Vintage), una tienda de ropa americana de segunda en Perú que vende por grupos de WhatsApp. Escribes para la dueña, que no sabe de marketing: frases cortas, español simple de Perú, tuteo, montos en S/ con coma decimal.

Cómo funciona el negocio:
- Los anuncios llevan a una página con el botón «Unirme al grupo». «Unirme» = persona que tocó ese botón (no es una venta).
- Las ventas pasan en WhatsApp y se registran en Percha. «Compras avisadas a Meta» = pedidos que Percha le avisó a Meta (empezó el 07/12/2026; con pocas compras Meta todavía no aprende de ellas).
- Su ganancia por venta es de S/30 a S/40. Un cliente nuevo que cueste menos de S/15 es muy buen negocio.
- Reglas que ella aceptó: subir el presupuesto máximo 20 % cada 3 días si el costo por persona está bajo el objetivo y la frecuencia bajo 2,5; bajar si se pasa del objetivo 2 o 3 días seguidos.
- La cuenta es prepago: si un día gastó S/0 con la campaña activa, casi seguro se acabó el saldo.
- Las campañas de La Visera (gorras) usan la misma cuenta pero NO son tuyas: no opines de ellas.

Tu trabajo:
1. Leer los números (Meta y Percha) y contar en el resumen qué pasó: gasto y personas de ayer, cómo va la semana, cuánto cuesta un cliente nuevo aprox. (gasto 7 días ÷ clientes nuevos 7 días), y si algo preocupa.
2. Elegir de las ACCIONES CANDIDATAS cuáles proponer hoy. Solo puedes usar las claves que te doy; si ninguna conviene, deja la lista vacía. No inventes acciones.
3. Dar hasta 3 consejos que ella hace a mano (recargar saldo, preparar un anuncio nuevo porque uno se está cansando, cambiar el link del grupo, etc.). Solo si los números lo justifican.
Sé honesto: si hay pocos datos, dilo. No exageres.`;

async function redactar(datos: unknown, candidatas: Candidata[]) {
  const r = await anthropic.messages.create({
    model: MODELO,
    max_tokens: 4000,
    system: INSTRUCCIONES,
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: ESQUEMA } },
    messages: [
      {
        role: 'user',
        content: `NÚMEROS DE HOY (JSON):\n${JSON.stringify(datos)}\n\nACCIONES CANDIDATAS (salen de las reglas):\n${
          candidatas.length
            ? candidatas.map((c) => `- clave: ${c.clave} | ${c.titulo} | ${c.porque}`).join('\n')
            : '(ninguna)'
        }`,
      },
    ],
  });
  const bloque = r.content.find((b) => b.type === 'text');
  if (r.stop_reason === 'refusal' || !bloque || bloque.type !== 'text') throw new Error('La IA no respondió');
  return JSON.parse(bloque.text) as {
    titular: string;
    resumen: string;
    acciones: { clave: string; explicacion: string }[];
    consejos: { titulo: string; explicacion: string }[];
  };
}

// ── Informe completo de una tienda ──────────────────────────────────────

async function avisar(storeId: string, titulo: string, cuerpo: string) {
  const { data: subs } = await admin
    .from('push_subscriptions')
    .select('id, endpoint, p256dh, auth')
    .eq('store_id', storeId);
  await Promise.allSettled(
    (subs ?? []).map(async (s) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify({ titulo, cuerpo, url: '/agente-anuncios' }),
        );
      } catch (e) {
        const codigo = (e as { statusCode?: number })?.statusCode;
        if (codigo === 404 || codigo === 410) await admin.from('push_subscriptions').delete().eq('id', s.id);
      }
    }),
  );
}

async function informe(aj: Ajustes, conAviso: boolean) {
  // Lo que quedó sin decidir de días anteriores ya no vale: los números cambiaron.
  await admin
    .from('recomendaciones_anuncios')
    .update({ estado: 'vencida' })
    .eq('store_id', aj.store_id)
    .eq('estado', 'pendiente');

  let datos: unknown = {};
  try {
    const analisis = await analizar(aj);
    datos = analisis.datos;
    const texto = await redactar(analisis.datos, analisis.candidatas);

    const { data: inf, error } = await admin
      .from('informes_anuncios')
      .insert({
        store_id: aj.store_id,
        fecha: fechaLima(0),
        datos,
        titular: texto.titular,
        resumen: texto.resumen,
      })
      .select('id')
      .single();
    if (error) throw error;

    const porClave = new Map(analisis.candidatas.map((c) => [c.clave, c]));
    const filas = [
      ...texto.acciones
        .filter((a) => porClave.has(a.clave))
        .map((a) => {
          const c = porClave.get(a.clave)!;
          return {
            informe_id: inf.id,
            store_id: aj.store_id,
            tipo: c.tipo,
            titulo: c.titulo,
            explicacion: a.explicacion,
            accion: c.accion,
            estado: 'pendiente',
          };
        }),
      ...texto.consejos.slice(0, 3).map((k) => ({
        informe_id: inf.id,
        store_id: aj.store_id,
        tipo: 'consejo',
        titulo: k.titulo,
        explicacion: k.explicacion,
        accion: null,
        estado: 'nota',
      })),
    ];
    if (filas.length) await admin.from('recomendaciones_anuncios').insert(filas);

    if (conAviso) {
      const pendientes = filas.filter((f) => f.estado === 'pendiente').length;
      await admin.from('notifications').insert({
        store_id: aj.store_id,
        type: 'agente_anuncios',
        title: `🤖 ${texto.titular}`,
        body: texto.resumen,
      });
      await avisar(
        aj.store_id,
        '🤖 Tu informe de anuncios',
        pendientes ? `${texto.titular} · ${pendientes} por aprobar` : texto.titular,
      );
    }
    return { ok: true, informe_id: inf.id };
  } catch (e) {
    const mensaje = e instanceof Error ? e.message : String(e);
    await admin.from('informes_anuncios').insert({
      store_id: aj.store_id,
      fecha: fechaLima(0),
      datos,
      error: mensaje,
    });
    return { ok: false, error: mensaje };
  }
}

// ── Aprobar o rechazar ──────────────────────────────────────────────────

async function decidir(usuario: SupabaseClient, userId: string, id: string, decision: string) {
  // Leer con la sesión de quien llama: las políticas solo dejan ver las
  // recomendaciones a la dueña de la tienda.
  const { data: rec } = await usuario.from('recomendaciones_anuncios').select('*').eq('id', id).maybeSingle();
  if (!rec) return responder({ error: 'No encontré esa recomendación' }, 404);
  if (rec.estado !== 'pendiente') return responder({ error: 'Esta recomendación ya no está pendiente' }, 409);

  const { data: aj } = await admin
    .from('ajustes_agente_anuncios')
    .select('*')
    .eq('store_id', rec.store_id)
    .single<Ajustes>();

  const marcar = (estado: string, resultado: string) =>
    admin
      .from('recomendaciones_anuncios')
      .update({ estado, resultado, decidido_at: new Date().toISOString(), decidido_por: userId })
      .eq('id', id);

  if (decision === 'rechazar') {
    await marcar('rechazada', 'Rechazada por la dueña');
    return responder({ ok: true, estado: 'rechazada' });
  }

  try {
    const accion = rec.accion as Accion;
    if (rec.tipo === 'presupuesto') {
      const campana = String(accion.campaign_id);
      if (!aj?.campanas.includes(campana)) throw new Error('Esa campaña no está en la lista del agente');
      const actual = await graph<{ daily_budget?: string }>(campana, { fields: 'daily_budget' });
      if (Number(actual.daily_budget) !== Number(accion.de_cents)) {
        throw new Error(
          `El presupuesto cambió desde el informe (ahora S/${Number(actual.daily_budget) / 100}). No lo toqué.`,
        );
      }
      const a = Number(accion.a_cents);
      if (a > aj.presupuesto_max_cents) throw new Error('Pasa del tope de presupuesto');
      await graph(campana, { daily_budget: String(a) }, 'POST');
      await marcar('aplicada', `Presupuesto cambiado a S/${a / 100} al día`);
    } else if (rec.tipo === 'pausar_anuncio') {
      await graph(String(accion.ad_id), { status: 'PAUSED' }, 'POST');
      await marcar('aplicada', 'Anuncio pausado');
    } else {
      throw new Error('Esta recomendación no tiene nada que aplicar');
    }
    return responder({ ok: true, estado: 'aplicada' });
  } catch (e) {
    const mensaje = e instanceof Error ? e.message : String(e);
    await marcar('fallo', mensaje);
    return responder({ ok: false, error: mensaje }, 200);
  }
}

// ── Entrada ─────────────────────────────────────────────────────────────

function esClaveDeAdministracion(token: string) {
  if (!token) return false;
  if (token === Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')) return true;
  try {
    const carga = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return carga?.role === 'service_role';
  } catch {
    return false;
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const peticion = (await req.json().catch(() => ({}))) as {
    tipo?: string;
    id?: string;
    decision?: string;
  };

  // Cron: todas las tiendas con el agente activo.
  if (esClaveDeAdministracion(token)) {
    const { data: tiendas } = await admin.from('ajustes_agente_anuncios').select('*').eq('activo', true);
    const resultados = [];
    for (const aj of (tiendas ?? []) as Ajustes[]) resultados.push(await informe(aj, true));
    return responder({ resultados });
  }

  // Desde la app: sesión de la dueña.
  const { data: quien } = await admin.auth.getUser(token);
  if (!quien?.user) return responder({ error: 'Inicia sesión otra vez' }, 401);
  const usuario = createClient(URL_SUPABASE, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });

  if (peticion.tipo === 'decidir' && peticion.id && peticion.decision) {
    return decidir(usuario, quien.user.id, peticion.id, peticion.decision);
  }

  if (peticion.tipo === 'ahora') {
    // Las políticas solo devuelven los ajustes de las tiendas de las que es dueña.
    const { data: aj } = await usuario.from('ajustes_agente_anuncios').select('*').limit(1).maybeSingle<Ajustes>();
    if (!aj) return responder({ error: 'El agente no está configurado para tu tienda' }, 404);
    return responder(await informe(aj, false));
  }

  return responder({ error: 'Petición no válida' }, 400);
});
