// Función Edge: publica en el Instagram de la tienda por HighLevel (26/12/2026).
//
// Regla del dueño: solo prendas DISPONIBLES con foto de modelo + más fotos y
// de las marcas de la lista (_shared/instagram.ts). Carrusel con la foto de
// modelo primero y el texto tal como lo escribe él:
//     MARCA / TALLA: X / PRECIO X DM 📥 / (pie: «Primero sale por el club VIP…»)
// Una prenda nunca sale dos veces (índice único en ig_publicaciones).
//
// Quién la llama:
//   · pg_cron al minuto 2 de cada hora, si alguna tienda tiene el interruptor
//     prendido (ig_ajustes.activo). Publica una prenda si la hora de Lima está
//     en ig_ajustes.horas.
//   · la app (sesión del dueño): { accion: 'ahora' | 'borrador' | 'cuentas'
//     | 'monton', storeId, ... }. «borrador» deja el post en HighLevel sin
//     publicarlo (para probar), «monton» sube una foto montón aprobada.
//
// Secretos: HIGHLEVEL_TOKEN (el mismo del agente). Se despliega con
// verificación de JWT; adentro se distingue el reloj (clave de
// administración) del dueño (su sesión + ser miembro de la tienda).

import { createClient } from 'npm:@supabase/supabase-js@2';

import {
  borrarPublicacionSocial,
  crearPublicacionSocial,
  cuentasSociales,
  usuarioDeLaSubcuenta,
} from '../_shared/highlevel.ts';
import { PIE_POR_DEFECTO, marcaDe, textoDePublicacion } from '../_shared/instagram.ts';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const responder = (data: unknown, status = 200) => Response.json(data, { status, headers: CORS });

/** Instagram muestra hasta 10 fotos por carrusel. */
const MAX_FOTOS = 10;

interface Ajustes {
  store_id: string;
  activo: boolean;
  horas: number[];
  pie: string;
  hl_account_id: string | null;
  hl_user_id: string | null;
}

function esClaveDeAdministracion(cabecera: string) {
  const token = cabecera.replace(/^Bearer\s+/i, '');
  if (!token) return false;
  if (token === Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')) return true;
  try {
    const carga = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return carga?.role === 'service_role';
  } catch {
    return false;
  }
}

async function esMiembro(req: Request, storeId: string) {
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token || !storeId) return false;
  const { data } = await admin.auth.getUser(token);
  if (!data?.user) return false;
  const { data: miembro } = await admin
    .from('store_members')
    .select('role')
    .eq('store_id', storeId)
    .eq('user_id', data.user.id)
    .maybeSingle();
  return Boolean(miembro);
}

function horaLima(): number {
  return Number(
    new Intl.DateTimeFormat('en-US', { timeZone: 'America/Lima', hour: 'numeric', hourCycle: 'h23' }).format(new Date()),
  );
}

async function ajustesDe(storeId: string): Promise<Ajustes> {
  const columnas = 'store_id, activo, horas, pie, hl_account_id, hl_user_id';
  const { data } = await admin.from('ig_ajustes').select(columnas).eq('store_id', storeId).maybeSingle();
  if (data) return data as Ajustes;
  const { data: nueva, error } = await admin.from('ig_ajustes').insert({ store_id: storeId }).select(columnas).single();
  if (error) throw error;
  return nueva as Ajustes;
}

async function locationDe(storeId: string): Promise<string> {
  const { data } = await admin.from('agent_settings').select('hl_location_id').eq('store_id', storeId).maybeSingle();
  const loc = (data?.hl_location_id as string | null) ?? null;
  if (!loc) throw new Error('Falta conectar HighLevel en Agente → Ajustes');
  return loc;
}

/** La cuenta de Instagram en HighLevel y el usuario que firma; se guardan la primera vez. */
async function conexion(aj: Ajustes, loc: string, conUsuario: boolean) {
  let cuenta = aj.hl_account_id;
  if (!cuenta) {
    const cuentas = (await cuentasSociales(loc)).filter((c) => c.platform === 'instagram' && !c.isExpired);
    const elegida = cuentas.find((c) => /americanvintage/i.test(c.name)) ?? cuentas[0];
    if (!elegida) throw new Error('No hay un Instagram conectado en HighLevel (Social Planner)');
    cuenta = elegida.id;
    await admin.from('ig_ajustes').update({ hl_account_id: cuenta }).eq('store_id', aj.store_id);
  }
  let usuario = aj.hl_user_id;
  if (!usuario && conUsuario) {
    usuario = await usuarioDeLaSubcuenta(loc);
    if (usuario) await admin.from('ig_ajustes').update({ hl_user_id: usuario }).eq('store_id', aj.store_id);
  }
  return { cuenta, usuario };
}

interface Candidata {
  id: string;
  code: string;
  marca: string;
  talla: string | null;
  rutas: string[];
}

/** La siguiente prenda que cumple la regla y nunca salió (la más nueva primero). */
async function siguientePrenda(storeId: string): Promise<Candidata | null> {
  const { data: yaSalieron } = await admin
    .from('ig_publicaciones')
    .select('item_id')
    .eq('store_id', storeId)
    .not('item_id', 'is', null);
  const fuera = new Set((yaSalieron ?? []).map((r) => r.item_id as string));

  const { data, error } = await admin
    .from('items')
    .select('id, code, brands(name), sizes(label), item_photos(position, storage_path, hd_path, status)')
    .eq('store_id', storeId)
    .eq('status', 'available')
    .eq('con_modelo', true)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .order('code', { ascending: false })
    .limit(1000);
  if (error) throw error;

  for (const it of data ?? []) {
    if (fuera.has(it.id as string)) continue;
    const marca = marcaDe((it.brands as unknown as { name: string } | null)?.name);
    if (!marca || marca.soloMonton) continue;
    const fotos = ((it.item_photos ?? []) as Array<{ position: number; storage_path: string; hd_path: string | null; status: string }>)
      .filter((f) => f.status !== 'failed' && f.storage_path)
      .sort((a, b) => a.position - b.position);
    if (fotos.length < 2) continue;
    return {
      id: it.id as string,
      code: it.code as string,
      marca: marca.nombre,
      talla: (it.sizes as unknown as { label: string } | null)?.label ?? null,
      rutas: fotos.slice(0, MAX_FOTOS).map((f) => f.hd_path ?? f.storage_path),
    };
  }
  return null;
}

async function firmar(rutas: string[]) {
  // HighLevel baja las fotos al publicar; un día de margen.
  const { data } = await admin.storage.from('item-photos').createSignedUrls(rutas, 24 * 3600);
  const urls = (data ?? []).map((f) => f.signedUrl).filter(Boolean) as string[];
  if (urls.length !== rutas.length) throw new Error('No pude preparar las fotos');
  return urls;
}

/** Publica (o deja en borrador) la siguiente prenda. */
async function publicarPrenda(aj: Ajustes, origen: 'auto' | 'a_mano', borrador = false) {
  const prenda = await siguientePrenda(aj.store_id);
  if (!prenda) return { ok: false, motivo: 'No queda ninguna prenda que cumpla la regla' };

  const loc = await locationDe(aj.store_id);
  const { cuenta, usuario } = await conexion(aj, loc, !borrador);
  if (!borrador && !usuario) throw new Error('HighLevel no dio un usuario para firmar la publicación');
  const texto = textoDePublicacion(prenda.marca, prenda.talla, aj.pie || PIE_POR_DEFECTO);
  const urls = await firmar(prenda.rutas);

  if (borrador) {
    const id = await crearPublicacionSocial(loc, {
      accountIds: [cuenta],
      summary: texto,
      media: urls.map((url) => ({ url, type: 'image/jpeg' as const })),
      status: 'draft',
    });
    return { ok: true, borrador: true, prenda: prenda.code, fotos: urls.length, texto, hl_post_id: id };
  }

  // Primero se aparta la prenda (índice único): dos corridas no la publican dos veces.
  const { data: fila, error } = await admin
    .from('ig_publicaciones')
    .insert({ store_id: aj.store_id, item_id: prenda.id, texto, fotos: urls.length, origen })
    .select('id')
    .single();
  if (error) throw new Error(error.code === '23505' ? 'Esa prenda ya se estaba publicando' : error.message);

  try {
    const id = await crearPublicacionSocial(loc, {
      accountIds: [cuenta],
      summary: texto,
      media: urls.map((url) => ({ url, type: 'image/jpeg' as const })),
      status: 'published',
      userId: usuario ?? undefined,
    });
    await admin
      .from('ig_publicaciones')
      .update({ estado: 'publicada', hl_post_id: id, publicada_at: new Date().toISOString() })
      .eq('id', fila.id);
    return { ok: true, prenda: prenda.code, fotos: urls.length, texto, hl_post_id: id };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await admin.from('ig_publicaciones').update({ estado: 'error', error: msg.slice(0, 500) }).eq('id', fila.id);
    throw e;
  }
}

/** Sube una foto montón ya aprobada, con el texto que escribió el dueño. */
async function publicarMonton(aj: Ajustes, montonId: string, texto: string) {
  const { data: m } = await admin
    .from('montones')
    .select('id, store_id, estado, resultado_path')
    .eq('id', montonId)
    .eq('store_id', aj.store_id)
    .maybeSingle();
  if (!m || m.estado !== 'aprobada' || !m.resultado_path) return { ok: false, motivo: 'Primero aprueba la foto' };

  const loc = await locationDe(aj.store_id);
  const { cuenta, usuario } = await conexion(aj, loc, true);
  if (!usuario) throw new Error('HighLevel no dio un usuario para firmar la publicación');
  const urls = await firmar([m.resultado_path as string]);
  const { data: fila, error } = await admin
    .from('ig_publicaciones')
    .insert({ store_id: aj.store_id, monton_id: m.id, texto, fotos: 1, origen: 'a_mano' })
    .select('id')
    .single();
  if (error) throw new Error(error.code === '23505' ? 'Esa foto ya se publicó' : error.message);
  try {
    const id = await crearPublicacionSocial(loc, {
      accountIds: [cuenta],
      summary: texto,
      media: urls.map((url) => ({ url, type: 'image/jpeg' as const })),
      status: 'published',
      userId: usuario,
    });
    await admin
      .from('ig_publicaciones')
      .update({ estado: 'publicada', hl_post_id: id, publicada_at: new Date().toISOString() })
      .eq('id', fila.id);
    return { ok: true, hl_post_id: id };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await admin.from('ig_publicaciones').update({ estado: 'error', error: msg.slice(0, 500) }).eq('id', fila.id);
    throw e;
  }
}

/** El reloj: una prenda por tienda si esta hora de Lima está en su lista. */
async function vueltaDelReloj() {
  const hora = horaLima();
  const { data } = await admin
    .from('ig_ajustes')
    .select('store_id, activo, horas, pie, hl_account_id, hl_user_id')
    .eq('activo', true);
  const resultados: Record<string, unknown> = {};
  for (const aj of (data ?? []) as Ajustes[]) {
    if (!aj.horas.includes(hora)) {
      resultados[aj.store_id] = `no toca (${hora} h)`;
      continue;
    }
    // Si ya salió una automática en los últimos 50 minutos, no se repite la hora.
    const { count } = await admin
      .from('ig_publicaciones')
      .select('id', { count: 'exact', head: true })
      .eq('store_id', aj.store_id)
      .eq('origen', 'auto')
      .gte('created_at', new Date(Date.now() - 50 * 60_000).toISOString());
    if ((count ?? 0) > 0) {
      resultados[aj.store_id] = 'ya salió esta hora';
      continue;
    }
    try {
      resultados[aj.store_id] = await publicarPrenda(aj, 'auto');
    } catch (e) {
      resultados[aj.store_id] = { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
  return resultados;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const cuerpo = (await req.json().catch(() => ({}))) as {
      accion?: string;
      storeId?: string;
      montonId?: string;
      texto?: string;
      postId?: string;
    };

    if (esClaveDeAdministracion(req.headers.get('Authorization') ?? '')) {
      // El reloj, o una prueba hecha desde la base con la clave de administración.
      if (!cuerpo.accion) return responder({ ok: true, resultados: await vueltaDelReloj() });
    } else if (!(await esMiembro(req, cuerpo.storeId ?? ''))) {
      return responder({ ok: false, motivo: 'No autorizado' }, 401);
    }

    const storeId = cuerpo.storeId ?? '';
    const aj = await ajustesDe(storeId);
    switch (cuerpo.accion) {
      case 'cuentas': {
        const loc = await locationDe(storeId);
        const cuentas = await cuentasSociales(loc);
        return responder({
          ok: true,
          cuentas: cuentas.map((c) => ({ id: c.id, nombre: c.name, red: c.platform, tipo: c.type, vencida: c.isExpired ?? false })),
          elegida: aj.hl_account_id,
        });
      }
      case 'borrador':
        return responder(await publicarPrenda(aj, 'a_mano', true));
      case 'borrar-borrador': {
        if (!cuerpo.postId) return responder({ ok: false, motivo: 'Falta postId' }, 400);
        await borrarPublicacionSocial(await locationDe(storeId), cuerpo.postId);
        return responder({ ok: true });
      }
      case 'ahora':
        return responder(await publicarPrenda(aj, 'a_mano'));
      case 'monton': {
        const texto = (cuerpo.texto ?? '').trim().slice(0, 2000);
        if (!cuerpo.montonId || !texto) return responder({ ok: false, motivo: 'Falta la foto o el texto' }, 400);
        return responder(await publicarMonton(aj, cuerpo.montonId, texto));
      }
      default:
        return responder({ ok: false, motivo: 'Acción desconocida' }, 400);
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error('instagram-publicar', msg);
    return responder({ ok: false, error: msg }, 500);
  }
});
