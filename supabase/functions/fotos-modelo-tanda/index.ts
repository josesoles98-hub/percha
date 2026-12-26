// Función Edge: fotos de modelo EN MASA (26/12/2026).
//
// La llama pg_cron cada minuto, solo si hay prendas en la cola que armó el
// dueño en /modelos (tabla fotos_modelo_cola). Toma dos, elige para cada una
// una persona del banco según sea de dama o de varón (la menos usada) y deja
// el resultado en Storage para que él lo apruebe. NUNCA toca la prenda.
//
// Se despliega CON verificación de JWT: solo entra la clave de administración.

import { createClient } from 'npm:@supabase/supabase-js@2';

import {
  categoriaDeTipo,
  esSaturacion,
  generarConRespaldo,
  instruccion,
  proporcionDeLaPersona,
} from '../_shared/generador-modelo.ts';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

const POR_CORRIDA = 2;
const LIMITE_MS = 120_000;
const MAX_INTENTOS = 3;

interface Fila {
  item_id: string;
  store_id: string;
  modelo_path: string | null;
  nota: string | null;
  intentos: number;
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

const cambiar = async (itemId: string, cambios: Record<string, unknown>) => {
  // Solo si sigue siendo nuestra: el dueño pudo pasarla a «A mano» mientras tanto.
  const { data, error } = await admin
    .from('fotos_modelo_cola')
    .update({ ...cambios, updated_at: new Date().toISOString() })
    .eq('item_id', itemId)
    .eq('modo', 'masiva')
    .eq('estado', 'generando')
    .select('item_id');
  if (error) throw error;
  return (data ?? []).length > 0;
};

/** La persona menos usada del banco (sin repetir la última de esta prenda). */
async function elegirPersona(storeId: string, genero: 'dama' | 'varon', anterior: string | null, turno: number) {
  const carpeta = `${storeId}/_modelos/${genero}`;
  const [{ data: archivos }, { data: usos }] = await Promise.all([
    admin.storage.from('item-photos').list(carpeta, { limit: 500 }),
    admin.from('fotos_modelo_cola').select('modelo_path').eq('store_id', storeId).not('modelo_path', 'is', null),
  ]);
  const rutas = (archivos ?? []).filter((f) => f.id).map((f) => `${carpeta}/${f.name}`);
  if (rutas.length === 0) return null;
  const cuenta = new Map<string, number>();
  for (const u of usos ?? []) cuenta.set(u.modelo_path as string, (cuenta.get(u.modelo_path as string) ?? 0) + 1);
  const opciones = rutas.length > 1 ? rutas.filter((r) => r !== anterior) : rutas;
  const ordenadas = opciones
    .map((ruta) => ({ ruta, usos: cuenta.get(ruta) ?? 0, azar: Math.random() }))
    .sort((a, b) => a.usos - b.usos || a.azar - b.azar);
  // Dos prendas de la misma corrida no caen en la misma persona.
  return ordenadas[turno % ordenadas.length].ruta;
}

async function procesar(fila: Fila, turno: number): Promise<string> {
  const inicio = Date.now();
  try {
    const { data: item } = await admin
      .from('items')
      .select('id, store_id, status, gender, con_modelo, deleted_at, ai_tipo, ai_desc, brands(name), item_photos(position, storage_path, hd_path)')
      .eq('id', fila.item_id)
      .maybeSingle();
    // Se vendió, se borró o ya tiene foto: no se gasta en ella.
    if (!item || item.deleted_at || item.con_modelo || item.status !== 'available') {
      await admin.from('fotos_modelo_cola').delete().eq('item_id', fila.item_id).eq('estado', 'generando');
      return 'salió';
    }
    if (!item.gender) {
      await cambiar(fila.item_id, { estado: 'error', error: 'Falta decir si es de mujer o de hombre' });
      return 'sin género';
    }
    const genero = item.gender === 'dama' ? 'dama' : 'varon';
    const persona = await elegirPersona(fila.store_id, genero, fila.modelo_path, turno);
    if (!persona) {
      await cambiar(fila.item_id, { estado: 'error', error: `Faltan fotos de modelos de ${genero === 'dama' ? 'mujer' : 'hombre'}` });
      return 'sin modelos';
    }

    const fotos = ((item.item_photos ?? []) as Array<{ position: number; storage_path: string; hd_path: string | null }>)
      .slice()
      .sort((a, b) => a.position - b.position)
      .slice(0, 2);
    if (fotos.length === 0) {
      await cambiar(fila.item_id, { estado: 'error', error: 'La prenda no tiene foto' });
      return 'sin foto';
    }

    const [{ data: firmadas }, proporcion] = await Promise.all([
      admin.storage.from('item-photos').createSignedUrls([persona, ...fotos.map((f) => f.hd_path ?? f.storage_path)], 900),
      proporcionDeLaPersona(admin, persona),
    ]);
    const urls = (firmadas ?? []).map((f) => f.signedUrl).filter(Boolean);
    if (urls.length !== fotos.length + 1) throw new Error('No pude leer alguna de las fotos');

    const tipo = (item.ai_tipo as string | null) ?? null;
    const marca = (item.brands as unknown as { name: string } | null)?.name ?? '';
    const descripcion = [marca, (item.ai_desc as string | null) ?? tipo ?? ''].filter(Boolean).join(' — ').slice(0, 300);
    const nota = (fila.nota ?? '').replace(/\s+/g, ' ').replace(/"/g, "'").trim();

    const url = await generarConRespaldo(
      {
        prompt: instruccion(categoriaDeTipo(tipo), descripcion, nota, fotos.length > 1),
        image_input: urls,
        aspect_ratio: proporcion,
        output_format: 'jpg',
        resolution: '2K',
      },
      inicio,
      LIMITE_MS,
    );
    const descarga = await fetch(url);
    if (!descarga.ok) throw new Error('No pude bajar la foto generada');
    const ruta = `${fila.store_id}/${fila.item_id}/ia-${crypto.randomUUID()}.jpg`;
    const { error: subida } = await admin.storage
      .from('item-photos')
      .upload(ruta, new Uint8Array(await descarga.arrayBuffer()), { contentType: 'image/jpeg', upsert: false });
    if (subida) throw subida;

    const sigue = await cambiar(fila.item_id, { estado: 'lista', resultado_path: ruta, modelo_path: persona, error: null, intentos: 0 });
    if (!sigue) await admin.storage.from('item-photos').remove([ruta]);
    return 'lista';
  } catch (e) {
    const texto = e instanceof Error ? e.message : String(e);
    console.error('fotos-modelo-tanda', fila.item_id, texto);
    if (/insufficient credit|payment required|"status":402/i.test(texto)) {
      // Sin saldo no tiene sentido seguir: toda la tanda se detiene.
      await admin
        .from('fotos_modelo_cola')
        .update({ estado: 'error', error: 'Se acabó el saldo de Replicate', intentos: 0, updated_at: new Date().toISOString() })
        .eq('store_id', fila.store_id)
        .eq('modo', 'masiva')
        .in('estado', ['en_cola', 'generando']);
      return 'sin saldo';
    }
    const reintenta = fila.intentos < MAX_INTENTOS && !/sensitive|flagged|safety/i.test(texto);
    await cambiar(fila.item_id, {
      estado: reintenta ? 'en_cola' : 'error',
      error: esSaturacion(texto)
        ? 'El generador está muy ocupado'
        : /sensitive|flagged|safety/i.test(texto)
          ? 'El generador rechazó la foto'
          : 'No se pudo generar',
    });
    return reintenta ? 'reintenta' : 'error';
  }
}

Deno.serve(async (req) => {
  if (!esClaveDeAdministracion(req.headers.get('Authorization') ?? '')) {
    return new Response('No autorizado', { status: 401 });
  }
  const { data, error } = await admin.rpc('tomar_fotos_modelo', { p_cuantas: POR_CORRIDA });
  if (error) return Response.json({ ok: false, error: error.message }, { status: 500 });
  const resultados = await Promise.all(((data ?? []) as Fila[]).map(procesar));
  return Response.json({ ok: true, resultados });
});
