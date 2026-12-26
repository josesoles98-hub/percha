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

import {
  categoriaDeTipo,
  esSaturacion,
  generarConRespaldo,
  instruccion,
  proporcionDeLaPersona,
} from '../_shared/generador-modelo.ts';

const URL_SUPABASE = Deno.env.get('SUPABASE_URL')!;
const admin = createClient(URL_SUPABASE, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const REPLICATE_TOKEN = Deno.env.get('REPLICATE_API_TOKEN');

// Supabase corta la función a los 150 s; se deja margen para guardar.
const LIMITE_MS = 125_000;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function responder(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: CORS });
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
    proporcionDeLaPersona(admin, personaPath),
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
    urlResultado = await generarConRespaldo(entrada, inicio, LIMITE_MS);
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
