// Función Edge: fotos «montón de marcas» para Instagram (26/12/2026).
//
// El dueño arma en /instagram una foto con 12–13 prendas de marca y un
// estilo (los dos que eligió de los ejemplos: «circulo» deportivo sobre
// cemento y «cuadricula» ordenada sobre cemento). Esta función toma las
// filas en cola de `montones`, le pasa a Nano Banana Pro la foto plana de
// cada prenda y deja el resultado en Storage, esperando su ✅.
//
// La llama pg_cron cada minuto (solo si hay algo en cola) y también la app
// justo después de crear una fila, para no esperar al reloj. No publica nada.

import { createClient } from 'npm:@supabase/supabase-js@2';

import { esSaturacion, generarConRespaldo } from '../_shared/generador-modelo.ts';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

const POR_CORRIDA = 2;
const LIMITE_MS = 120_000;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface Fila {
  id: string;
  store_id: string;
  estilo: 'circulo' | 'cuadricula';
  item_ids: string[];
  foto_ids: string[];
  intentos: number;
}

// Aprendido con los 4 ejemplos del 26/12: la IA repetía una prenda, juntaba
// dos en una e inventaba letras («NIKE» grande, «DRVIDSON»). Por eso se le
// insiste en una prenda por foto y en no escribir nada que no esté.
const COMUN =
  "Overhead flat-lay photo shot on an iPhone for a vintage clothing store's Instagram feed. " +
  'Use ONLY the garments shown in the reference images. Each reference image is a different garment: ' +
  'every one must appear exactly once (never duplicate a garment, never merge two garments into one) and be clearly recognizable, ' +
  'keeping its exact color, pattern, print, embroidery, length and proportions. ' +
  'Copy every logo and printed word exactly as in its reference; never invent or add logos, brand names or lettering on the garments, ' +
  'and leave small neck labels plain rather than writing made-up text. ' +
  'No other clothing besides the props named below, no text overlays, no watermark, no people. Realistic shadows, real fabric texture and folds. ';

// 26/12: «todas las fotos tienen que verse diferentes». Cada estilo guarda su
// idea (deportivo en montón / marcas ordenadas) pero el fondo, el acomodo, los
// accesorios y la luz van rotando (fondo 5, acomodo 4, accesorios 7, luz 3):
// no se repite la misma combinación en 420 fotos. Gorras y beanies van lisas,
// sin marca, para que no se confundan con lo que se vende.
interface Variantes {
  fondo: string[];
  acomodo: string[];
  accesorios: string[];
  luz: string[];
}

const ESTILO: Record<Fila['estilo'], Variantes> = {
  circulo: {
    fondo: [
      'a smooth grey concrete floor',
      'dark weathered asphalt',
      'a pale polished concrete floor with fine hairline cracks',
      'an outdoor basketball court surface with part of a painted white line',
      'black rubber gym flooring',
    ],
    acomodo: [
      'in a tight circular cluster, overlapping slightly',
      'in a spiral that starts at the center and winds outward',
      'in two loose concentric rings with an empty center',
      'in a dense heap that bursts outward from the center, sleeves spread',
    ],
    accesorios: [
      'white wired earphones, silver rings and a thin chain necklace, black sunglasses',
      'a plain black beanie, a thick silver Cuban chain necklace, a set of keys',
      'a plain white baseball cap, a small potted succulent, over-ear headphones',
      'a closed silver MacBook, a plain grey beanie, a beaded necklace',
      'a worn plain orange basketball, a pair of plain white socks, a silver chain necklace',
      'a plain navy dad cap, a small potted cactus, black sunglasses, silver rings',
      'a plain steel water bottle, a closed silver MacBook, a leather cord necklace',
    ],
    luz: [
      'Soft even daylight from above.',
      'Hard late-afternoon sun casting long crisp shadows.',
      'Cool overcast light with gentle shadows.',
    ],
  },
  cuadricula: {
    fondo: [
      'a raw grey concrete floor',
      'a warm light-oak wooden floor',
      'a wrinkled off-white linen sheet',
      'dark slate stone tiles',
      'a faded vintage Persian rug',
    ],
    acomodo: [
      'separately in a loose, organized grid',
      'in neat straight rows with equal spacing',
      'in two staggered columns, slightly overlapping like a collage',
      'around one hero jacket placed big in the center, the rest framing it',
    ],
    accesorios: [
      'a brown leather belt, an old film camera, wooden hangers, a black leather wallet',
      'a closed silver MacBook, a small potted plant, a ceramic coffee mug',
      'a plain cream knit beanie, a vintage steel wristwatch, aviator sunglasses',
      'a plain tan corduroy cap, a dried olive branch, brass keys',
      'a pearl necklace and a thin gold chain, a leather cardholder, a small potted fern',
      'a plain olive green beanie, an old film camera, a fabric measuring tape',
      'a plain washed black cap, a closed silver MacBook, a gold chain necklace',
    ],
    luz: [
      'Natural window light from one side with soft shadows.',
      'Bright even daylight from above.',
      'Warm golden-hour sun with long soft shadows.',
    ],
  },
};

function escena(estilo: Fila['estilo'], n: number): string {
  const v = ESTILO[estilo];
  const elegir = (lista: string[]) => lista[n % lista.length];
  const doblado =
    estilo === 'circulo'
      ? 'folded so that chest logos and prints face up'
      : 'tops and jackets folded neatly with logos visible, jeans and pants folded showing their back patch';
  return (
    `Arrange the garments ${elegir(v.acomodo)} on ${elegir(v.fondo)}, ${doblado}. ` +
    `Between them place a few unbranded props: ${elegir(v.accesorios)}. ${elegir(v.luz)}`
  );
}

const cambiar = (id: string, cambios: Record<string, unknown>) =>
  admin
    .from('montones')
    .update({ ...cambios, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('estado', 'generando');

async function procesar(fila: Fila): Promise<string> {
  const inicio = Date.now();
  try {
    const { data: fotos, error } = await admin
      .from('item_photos')
      .select('id, storage_path, hd_path')
      .in('id', fila.foto_ids);
    if (error) throw error;
    const porId = new Map((fotos ?? []).map((f) => [f.id as string, (f.hd_path ?? f.storage_path) as string]));
    // En el orden que eligió el dueño; las que se borraron se saltan.
    const rutas = fila.foto_ids.map((id) => porId.get(id)).filter((r): r is string => Boolean(r));
    if (rutas.length < 4) {
      await cambiar(fila.id, { estado: 'error', error: 'Faltan fotos de las prendas' });
      return 'sin fotos';
    }

    const { data: firmadas } = await admin.storage.from('item-photos').createSignedUrls(rutas, 900);
    const urls = (firmadas ?? []).map((f) => f.signedUrl).filter(Boolean);
    if (urls.length !== rutas.length) throw new Error('No pude leer alguna de las fotos');

    // Cuántas fotos de este estilo se hicieron antes: decide la escena.
    const { count } = await admin
      .from('montones')
      .select('id', { count: 'exact', head: true })
      .eq('store_id', fila.store_id)
      .eq('estilo', fila.estilo)
      .neq('id', fila.id);

    const url = await generarConRespaldo(
      {
        prompt: `${COMUN}There are exactly ${urls.length} garments. ${escena(fila.estilo, count ?? 0)}`,
        image_input: urls,
        // 3:4 como las fotos de las prendas: en el carrusel Instagram usa el
        // formato de la primera foto y así ninguna se corta (26/12).
        aspect_ratio: '3:4',
        output_format: 'jpg',
        resolution: '2K',
      },
      inicio,
      LIMITE_MS,
    );
    const descarga = await fetch(url);
    if (!descarga.ok) throw new Error('No pude bajar la foto generada');
    const ruta = `${fila.store_id}/_montones/${fila.id}-${crypto.randomUUID().slice(0, 8)}.jpg`;
    const { error: subida } = await admin.storage
      .from('item-photos')
      .upload(ruta, new Uint8Array(await descarga.arrayBuffer()), { contentType: 'image/jpeg', upsert: false });
    if (subida) throw subida;

    const { data: sigue } = await cambiar(fila.id, { estado: 'lista', resultado_path: ruta, error: null }).select('id');
    // La borró mientras se generaba: no se deja el archivo suelto.
    if (!sigue || sigue.length === 0) await admin.storage.from('item-photos').remove([ruta]);
    return 'lista';
  } catch (e) {
    const texto = e instanceof Error ? e.message : String(e);
    console.error('montones', fila.id, texto);
    const sinSaldo = /insufficient credit|payment required|"status":402/i.test(texto);
    const rechazo = /sensitive|flagged|safety/i.test(texto);
    const reintenta = !sinSaldo && !rechazo && fila.intentos < 2;
    await cambiar(fila.id, {
      estado: reintenta ? 'en_cola' : 'error',
      error: sinSaldo
        ? 'Se acabó el saldo de Replicate'
        : rechazo
          ? 'El generador rechazó la foto'
          : esSaturacion(texto)
            ? 'El generador está muy ocupado'
            : 'No se pudo generar',
    });
    return reintenta ? 'reintenta' : 'error';
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  // Se despliega con verificación de JWT: entra el reloj (clave de
  // administración) o la app con la sesión del dueño. Solo procesa la cola.
  const { data, error } = await admin.rpc('tomar_montones', { p_cuantos: POR_CORRIDA });
  if (error) return Response.json({ ok: false, error: error.message }, { status: 500, headers: CORS });
  const resultados = await Promise.all(((data ?? []) as Fila[]).map(procesar));
  return Response.json({ ok: true, resultados }, { headers: CORS });
});
