// Función Edge: genera la copia MEDIANA de las fotos que aún no la tienen.
//
// La llama pg_cron cada minuto (migración 20261128220000). La copia mediana
// (hasta 540×720, ~45 KB) es la que muestran la cuadrícula del inventario y
// el catálogo público: pesa cinco veces menos que la normal y vive en un
// bucket público, con URL fija, para que el celular la guarde en caché.
//
// No toca la foto normal ni la HD: solo las lee. La reducción la hace el
// propio Storage (la función no decodifica nada), así que no gasta CPU ni IA.

import { createClient } from 'npm:@supabase/supabase-js@2';

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
);

const LOTE = 120;
const EN_PARALELO = 8;
const ORIGEN = 'item-photos';
const DESTINO = 'item-thumbs';

/**
 * Foto ENTERA dentro de 540×720 (3:4, la proporción de las tarjetas). Con
 * 'contain' y ambos lados no recorta: una foto apaisada queda de 540×405.
 */
const MEDIANA = { width: 540, height: 720, resize: 'contain', quality: 72, format: 'origin' } as const;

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

/** 8 letras que cambian si cambia la foto de origen: la URL pública nunca queda vieja en caché. */
async function sufijo(texto: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(texto)));
  return Array.from(hash.slice(0, 4), (b) => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async (req) => {
  if (!esClaveDeAdministracion(req.headers.get('Authorization') ?? '')) {
    return new Response('No autorizado', { status: 401 });
  }

  const cuerpo = await req.json().catch(() => ({}));
  const lote = Math.min(LOTE, Math.max(1, Number(cuerpo?.lote) || LOTE));

  // Las más nuevas primero: son las que se están mirando ahora.
  const { data: fotos, error } = await supabase
    .from('item_photos')
    .select('id, store_id, item_id, storage_path')
    .is('thumb_path', null)
    .eq('status', 'ready')
    .order('created_at', { ascending: false })
    .limit(lote);
  if (error) return Response.json({ error: error.message }, { status: 500 });

  let listas = 0;
  let pendientes = 0;
  let fallidas = 0;
  const cola = [...(fotos ?? [])];
  await Promise.all(
    Array.from({ length: EN_PARALELO }, async () => {
      for (let f = cola.shift(); f; f = cola.shift()) {
        const { data, error: errorBajada } = await supabase.storage
          .from(ORIGEN)
          .download(f.storage_path, { transform: MEDIANA });

        if (!data) {
          // El archivo ya no existe: se marca para no reintentarlo siempre.
          // Cualquier otra falla (pasajera) se reintenta en la próxima vuelta.
          const noExiste = /not.?found|404/i.test(`${errorBajada?.message ?? ''} ${(errorBajada as { status?: number })?.status ?? ''}`);
          if (noExiste) {
            await supabase.from('item_photos').update({ thumb_path: 'x' }).eq('id', f.id).eq('storage_path', f.storage_path);
            fallidas++;
          } else pendientes++;
          continue;
        }

        const ruta = `${f.store_id}/${f.item_id}/${f.id}-${await sufijo(f.storage_path)}.jpg`;
        const { error: errorSubida } = await supabase.storage
          .from(DESTINO)
          .upload(ruta, new Uint8Array(await data.arrayBuffer()), {
            contentType: 'image/jpeg',
            // La ruta cambia si cambia la foto: se puede guardar en caché un año.
            cacheControl: '31536000',
            upsert: true,
          });
        if (errorSubida) {
          pendientes++;
          continue;
        }

        // Solo si la fila sigue apuntando a la misma foto (pudo cambiar mientras tanto).
        await supabase.from('item_photos').update({ thumb_path: ruta }).eq('id', f.id).eq('storage_path', f.storage_path);
        listas++;
      }
    }),
  );

  const { count } = await supabase
    .from('item_photos')
    .select('id', { count: 'exact', head: true })
    .is('thumb_path', null)
    .eq('status', 'ready');
  return Response.json({ listas, pendientes, fallidas, faltan: count ?? null });
});
