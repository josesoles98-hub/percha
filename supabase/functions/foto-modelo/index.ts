// Función Edge: genera la foto de MODELO de una prenda (18/12/2026).
//
// La dueña elige en Percha (/modelos) la foto de una persona y esta función
// le "pone" la prenda encima con Nano Banana Pro en Replicate — el mismo
// generador y casi la misma instrucción que su Probador Virtual
// (~/Desktop/virtual-tryon-app/backend/replicate_service.py, _build_prompt).
//
// NO guarda nada en la prenda: deja el resultado en Storage
// (item-photos/{tienda}/{prenda}/ia-{sello}.jpg) y devuelve su URL. La app lo
// muestra y, si a la dueña le gusta, lo guarda como foto 1 con la RPC
// poner_foto_de_modelo. Así «Otra vez» no ensucia la prenda.
//
// Secret: REPLICATE_API_TOKEN (supabase secrets set). Nunca vive en el repo.
// Se despliega con --no-verify-jwt: el usuario se comprueba acá mismo y la
// prenda se lee con SU sesión, así las políticas deciden si es de su tienda.

import { createClient } from 'npm:@supabase/supabase-js@2';

const URL_SUPABASE = Deno.env.get('SUPABASE_URL')!;
const admin = createClient(URL_SUPABASE, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const REPLICATE_TOKEN = Deno.env.get('REPLICATE_API_TOKEN');

const MODELO = 'google/nano-banana-pro';
// Respaldo si el Pro está saturado: mismo motor, capacidad aparte en Replicate.
const MODELO_RESPALDO = 'google/nano-banana';
// Supabase corta la función a los 150 s; se deja margen para guardar.
const LIMITE_MS = 125_000;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function responder(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: CORS });
}

type Categoria = 'upper_body' | 'lower_body' | 'dresses' | 'accessory';

function categoriaDeTipo(tipo: string | null): Categoria {
  const t = (tipo ?? '').toLowerCase();
  if (/vestido|enterizo/.test(t)) return 'dresses';
  if (/pantal|jean|short|falda|bermuda/.test(t)) return 'lower_body';
  if (/accesor|gorra|zapat/.test(t)) return 'accessory';
  return 'upper_body';
}

const ETIQUETA: Record<Categoria, string> = {
  upper_body: 'upper-body garment (top/jacket/shirt)',
  lower_body: 'lower-body garment (pants/skirt)',
  dresses: 'full-body garment (dress/jumpsuit)',
  accessory: 'accessory (cap, hat, shoes, bag or similar), placed on the person where it is normally worn',
};

/** Misma instrucción que el Probador Virtual, para una sola prenda. */
function instruccion(categoria: Categoria, descripcion: string, nota: string): string {
  const lineas = [
    "Dress the person from the first image in the garment shown in the second image. Keep the person's pose, face, body, hair, accessories, background and lighting exactly the same.",
    // 21/12: salían cuadradas y cortadas (piernas, pies). Mismo encuadre que la foto 1.
    "Keep the exact framing of the first image: same crop, same zoom and same position of the person in the frame. Do not zoom in, zoom out or crop: if the head, hands, legs or feet are visible in the first image, they must be fully visible in the result too.",
    `Image 2: ${ETIQUETA[categoria]}.${descripcion ? ` It is: ${descripcion}.` : ''}`,
    'The garment must be reproduced EXACTLY as in its reference photo: same fabric, same color, same fit, and any logos, brand marks or text must be copied precisely, sharp and legible, without inventing or altering them.',
    "Anatomy lock — critical: do not change the person's head, neck, shoulders or body proportions in any way. Neck length, neck width, head tilt, jawline, collarbones and shoulder width must stay identical to the first image. The neck must look anatomically natural — never stretched, elongated, thickened, twisted, or warped. Fully replace the person's original neckline/collar where the new garment goes (no double collars or leftover fabric).",
    "Collar and neckline: the garment's collar, neckline or hood must sit naturally around the person's real neck, following its actual width and angle, with the same height and shape as in the garment's reference photo. It must wrap around the neck with realistic thickness and a soft shadow underneath — not look flattened, stretched, or pasted on. For high collars or hoods, the neck is naturally covered by the fabric at correct proportions, never elongated.",
    "Fit and drape: the garment must hang on the person's body and pose according to gravity and its real fabric weight, with natural folds at the elbows, waist and shoulders and soft contact shadows where the fabric touches skin or other clothes. Keep the garment's real cut — oversized or loose pieces stay roomy, fitted pieces stay fitted — do not shrink-wrap or reshape it to the body. If the garment photo is creased from packing, wear it freshly steamed but keep the natural folds that the pose creates. Light the garment with the same light direction, color temperature and shadows as the person in the photo so it looks physically present in the scene, not pasted on.",
    "The result must look like an authentic, unedited photograph of a real person — not like an AI generation. Preserve real skin texture (pores, fine hair, natural blemishes), and reproduce the garment's real fabric microtexture (weave, knit, fleece pile, denim twill, stitching, seams, hems, ribbing) with natural slight imperfections — avoid flat, uniformly clean, vector-like or CGI-smooth fabric and perfectly symmetric folds. Keep the original photo's exact color temperature and dynamic range. Do NOT increase saturation, contrast, or sharpness beyond the original photo. Avoid any airbrushed, plastic, glossy, over-smoothed, HDR, or 'AI-generated' look. Match the grain, softness and exposure of the source photo exactly.",
  ];
  // 21/12: nota del dueño para esta prenda (ej. «short no tan corto»).
  if (nota) {
    lineas.push(
      `Extra notes from the shop owner about how this garment must look on the person (they may be written in Spanish; follow them, and they take priority over the rules above if they conflict): "${nota}".`,
    );
  }
  return lineas.join(' ');
}

// Proporciones que acepta Nano Banana (Pro y normal) en Replicate.
const PROPORCIONES = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9'] as const;

/**
 * La proporción permitida más parecida a la foto del modelo. Con
 * 'match_input_image' y dos fotos, el generador tomaba la de la prenda
 * (cuadrada): la persona salía cortada y más chica.
 */
function proporcionMasCercana(ancho: number, alto: number): string {
  const objetivo = Math.log(ancho / alto);
  let mejor: string = '3:4';
  let distancia = Infinity;
  for (const p of PROPORCIONES) {
    const [a, b] = p.split(':').map(Number);
    const d = Math.abs(Math.log(a / b) - objetivo);
    if (d < distancia) {
      distancia = d;
      mejor = p;
    }
  }
  return mejor;
}

/** Ancho y alto de un JPEG leyendo su cabecera (marcador SOF). */
function medidasJpeg(b: Uint8Array): { ancho: number; alto: number } | null {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) {
      i += 1;
      continue;
    }
    const marca = b[i + 1];
    if (marca === 0xd8 || marca === 0x01 || (marca >= 0xd0 && marca <= 0xd7) || marca === 0xff) {
      i += marca === 0xff ? 1 : 2;
      continue;
    }
    const largo = (b[i + 2] << 8) | b[i + 3];
    const esSof = marca >= 0xc0 && marca <= 0xcf && marca !== 0xc4 && marca !== 0xc8 && marca !== 0xcc;
    if (esSof) {
      const alto = (b[i + 5] << 8) | b[i + 6];
      const ancho = (b[i + 7] << 8) | b[i + 8];
      return ancho > 0 && alto > 0 ? { ancho, alto } : null;
    }
    i += 2 + largo;
  }
  return null;
}

/** Proporción de la foto del modelo; si no se puede leer, vertical 3:4 (como las tarjetas). */
async function proporcionDeLaPersona(personaPath: string): Promise<string> {
  try {
    const { data } = await admin.storage.from('item-photos').download(personaPath);
    if (!data) return '3:4';
    const medidas = medidasJpeg(new Uint8Array(await data.arrayBuffer()));
    return medidas ? proporcionMasCercana(medidas.ancho, medidas.alto) : '3:4';
  } catch {
    return '3:4';
  }
}

interface Prediccion {
  id: string;
  status: 'starting' | 'processing' | 'succeeded' | 'failed' | 'canceled';
  output: unknown;
  error: unknown;
  urls?: { get?: string };
}

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

function esSaturacion(error: unknown): boolean {
  return /high demand|overloaded|unavailable|capacity|E003|E004|try again later/i.test(String(error ?? ''));
}

/** Corre una generación en Replicate y devuelve la URL de la imagen. */
async function generar(modelo: string, entrada: Record<string, unknown>, hasta: number): Promise<string> {
  const crear = await fetch(`https://api.replicate.com/v1/models/${modelo}/predictions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${REPLICATE_TOKEN}`,
      'Content-Type': 'application/json',
      Prefer: 'wait=55',
    },
    body: JSON.stringify({ input: entrada }),
  });
  if (!crear.ok) {
    const texto = await crear.text();
    throw new Error(crear.status === 429 || crear.status >= 500 ? `saturado: ${texto}` : texto);
  }
  let p = (await crear.json()) as Prediccion;

  while (p.status === 'starting' || p.status === 'processing') {
    if (Date.now() > hasta) throw new Error('Tardó demasiado. Prueba otra vez.');
    await esperar(2500);
    const r = await fetch(p.urls?.get ?? `https://api.replicate.com/v1/predictions/${p.id}`, {
      headers: { Authorization: `Bearer ${REPLICATE_TOKEN}` },
    });
    if (r.ok) p = (await r.json()) as Prediccion;
  }

  if (p.status !== 'succeeded') throw new Error(String(p.error ?? 'No se pudo generar'));
  const salida = Array.isArray(p.output) ? p.output[0] : p.output;
  if (typeof salida !== 'string') throw new Error('El generador no devolvió imagen');
  return salida;
}

function sello(): string {
  return `${Date.now().toString(36)}${Math.floor(Math.random() * 46656).toString(36).padStart(3, '0')}`;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const inicio = Date.now();

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: quien } = await admin.auth.getUser(token);
  if (!quien?.user) return responder({ ok: false, error: 'Inicia sesión otra vez' }, 401);

  if (!REPLICATE_TOKEN) {
    return responder({ ok: false, faltaClave: true, error: 'Falta conectar el generador (clave de Replicate).' });
  }

  const { itemId, personaPath, nota: notaCruda, fotoPosicion } = (await req.json().catch(() => ({}))) as {
    itemId?: string;
    personaPath?: string;
    nota?: string;
    /** 23/12: cuál foto de la prenda usar (position); si no viene, la primera. */
    fotoPosicion?: number;
  };
  const nota = typeof notaCruda === 'string' ? notaCruda.replace(/\s+/g, ' ').replace(/"/g, "'").trim().slice(0, 200) : '';
  if (!itemId || !personaPath) return responder({ ok: false, error: 'Falta la prenda o la foto del modelo' }, 400);

  // Con la sesión de la dueña: si la prenda no es de su tienda, no la ve.
  const usuario = createClient(URL_SUPABASE, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: item } = await usuario
    .from('items')
    .select('id, store_id, ai_tipo, ai_desc, brands(name), item_photos(position, storage_path, hd_path)')
    .eq('id', itemId)
    .is('deleted_at', null)
    .maybeSingle();
  if (!item) return responder({ ok: false, error: 'No encontré la prenda' }, 404);

  const storeId = item.store_id as string;
  if (!personaPath.startsWith(`${storeId}/`)) {
    return responder({ ok: false, error: 'La foto del modelo no es de tu tienda' }, 403);
  }

  // La foto de la prenda: la que eligió la dueña o, si no eligió, la primera
  // (las que no tienen modelo empiezan con la prenda entera). La HD conserva
  // mejor logos y letras.
  const fotos = ((item.item_photos ?? []) as Array<{ position: number; storage_path: string; hd_path: string | null }>)
    .slice()
    .sort((a, b) => a.position - b.position);
  const general = fotos.find((f) => f.position === fotoPosicion) ?? fotos[0];
  if (!general) return responder({ ok: false, error: 'La prenda no tiene foto' });

  const [{ data: firmadas }, proporcion] = await Promise.all([
    admin.storage.from('item-photos').createSignedUrls([personaPath, general.hd_path ?? general.storage_path], 600),
    proporcionDeLaPersona(personaPath),
  ]);
  const urlPersona = firmadas?.[0]?.signedUrl;
  const urlPrenda = firmadas?.[1]?.signedUrl;
  if (!urlPersona || !urlPrenda) return responder({ ok: false, error: 'No pude leer alguna de las fotos' });

  const tipo = (item.ai_tipo as string | null) ?? null;
  const marca = (item.brands as { name: string } | null)?.name ?? '';
  const descripcion = [marca, (item.ai_desc as string | null) ?? tipo ?? ''].filter(Boolean).join(' — ').slice(0, 300);

  const entrada = {
    prompt: instruccion(categoriaDeTipo(tipo), descripcion, nota),
    image_input: [urlPersona, urlPrenda],
    aspect_ratio: proporcion,
    output_format: 'jpg',
    resolution: '2K',
  };

  let urlResultado: string;
  try {
    try {
      urlResultado = await generar(MODELO, entrada, inicio + LIMITE_MS);
    } catch (e) {
      if (!esSaturacion(e) || Date.now() > inicio + 60_000) throw e;
      const { resolution: _sinResolucion, ...sinResolucion } = entrada;
      urlResultado = await generar(MODELO_RESPALDO, sinResolucion, inicio + LIMITE_MS);
    }
  } catch (e) {
    console.error('foto-modelo', itemId, e);
    const texto = e instanceof Error ? e.message : String(e);
    return responder({
      ok: false,
      error: esSaturacion(texto)
        ? 'El generador está muy ocupado ahora. Prueba en un rato.'
        : /sensitive|flagged|safety/i.test(texto)
          ? 'El generador rechazó la foto. Prueba con otra foto del modelo.'
          : texto.startsWith('Tardó')
            ? texto
            : 'No se pudo generar. Prueba otra vez.',
    });
  }

  const descarga = await fetch(urlResultado);
  if (!descarga.ok) return responder({ ok: false, error: 'No pude bajar la foto generada' });
  const bytes = new Uint8Array(await descarga.arrayBuffer());

  const ruta = `${storeId}/${itemId}/ia-${sello()}.jpg`;
  const { error: subida } = await admin.storage
    .from('item-photos')
    .upload(ruta, bytes, { contentType: 'image/jpeg', upsert: false });
  if (subida) return responder({ ok: false, error: `No se pudo guardar: ${subida.message}` });

  const { data: firmada } = await admin.storage.from('item-photos').createSignedUrl(ruta, 3600);
  return responder({ ok: true, path: ruta, url: firmada?.signedUrl ?? null, segundos: Math.round((Date.now() - inicio) / 1000) });
});
