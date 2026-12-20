// Función Edge: publica en el canal de WhatsApp de La Visera los posts
// APROBADOS cuya hora ya llegó (Más › Canal). La llama pg_cron cada 5 min
// (migración 20261219120000_canal_whatsapp.sql).
//
// - Solo sale lo que tiene estado 'aprobado'. Pendiente o pausado: nunca.
// - Antes de publicar una gorra mira la tienda Shopify (products.json): si ya
//   se vendió no sale, y el precio sale tal como está en la tienda.
// - Si un post se pasó más de 6 h (p. ej. el token no estaba), se salta para
//   que no salgan varios juntos de golpe.
// - Whapi.Cloud (no oficial) publica en el canal con el número secundario que
//   es administrador. WHAPI_TOKEN es un secreto de Supabase; el ID del canal
//   (…@newsletter) vive en stores.canal_whatsapp_id.

import { createClient } from 'npm:@supabase/supabase-js@2';

const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const WHAPI = 'https://gate.whapi.cloud';
const TIENDA_SHOPIFY = 'https://laviserape.com';
const SEIS_HORAS = 6 * 3600_000;

type Post = {
  id: string;
  store_id: string;
  cuando: string;
  tipo: 'imagen' | 'texto' | 'encuesta';
  handle: string | null;
  texto: string | null;
  link_texto: string | null;
  titulo: string | null;
  opciones: string[] | null;
};

type Gorra = { titulo: string; precio: string; foto: string; disponible: boolean };

async function catalogoShopify(): Promise<Map<string, Gorra>> {
  const mapa = new Map<string, Gorra>();
  for (let pagina = 1; pagina < 10; pagina++) {
    const r = await fetch(`${TIENDA_SHOPIFY}/products.json?limit=250&page=${pagina}`, {
      headers: { 'User-Agent': 'Percha canal La Visera' },
    });
    if (!r.ok) throw new Error(`La tienda respondió ${r.status}`);
    const { products } = (await r.json()) as { products: any[] };
    for (const p of products) {
      const variantes = p.variants ?? [];
      const precio = Number(variantes[0]?.price ?? 0);
      mapa.set(p.handle, {
        titulo: p.title,
        precio: Number.isInteger(precio) ? String(precio) : precio.toFixed(2),
        foto: p.images?.[0]?.src ?? '',
        disponible: variantes.some((v: any) => v.available),
      });
    }
    if (products.length < 250) break;
  }
  return mapa;
}

const link = (numero: string, texto: string) => `https://wa.me/${numero}?text=${encodeURIComponent(texto)}`;

async function whapi(ruta: string, cuerpo: unknown, token: string) {
  const r = await fetch(`${WHAPI}${ruta}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(cuerpo),
  });
  const texto = await r.text();
  if (!r.ok) throw new Error(`Whapi ${r.status}: ${texto.slice(0, 300)}`);
  return texto;
}

async function marcar(id: string, resultado: string, error: string | null = null) {
  await supabase
    .from('canal_posts')
    .update({ resultado, error, publicado_at: new Date().toISOString() })
    .eq('id', id);
}

Deno.serve(async () => {
  const token = Deno.env.get('WHAPI_TOKEN');
  const ahora = Date.now();

  const { data: posts, error } = await supabase
    .from('canal_posts')
    .select('id, store_id, cuando, tipo, handle, texto, link_texto, titulo, opciones')
    .eq('estado', 'aprobado')
    .is('resultado', null)
    .lte('cuando', new Date(ahora).toISOString())
    .order('cuando');
  if (error) return Response.json({ error: error.message }, { status: 500 });
  if (!posts?.length) return Response.json({ publicados: 0 });

  const { data: tiendas } = await supabase
    .from('stores')
    .select('id, canal_whatsapp_id, canal_whatsapp_numero')
    .in('id', [...new Set(posts.map((p) => p.store_id))]);
  const tiendaDe = new Map((tiendas ?? []).map((t) => [t.id as string, t]));

  let catalogo: Map<string, Gorra> | null = null;
  const informe: string[] = [];

  for (const post of posts as Post[]) {
    if (ahora - new Date(post.cuando).getTime() > SEIS_HORAS) {
      await marcar(post.id, 'saltado', 'Se pasó la hora por más de 6 h');
      informe.push(`${post.id}: saltado`);
      continue;
    }
    const tienda = tiendaDe.get(post.store_id);
    if (!token || !tienda?.canal_whatsapp_id) {
      // Aún sin conectar: se queda esperando (no se marca nada).
      informe.push(`${post.id}: falta conectar Whapi`);
      continue;
    }
    const numero = (tienda.canal_whatsapp_numero as string | null) ?? '';
    const canal = tienda.canal_whatsapp_id as string;

    try {
      if (post.tipo === 'imagen') {
        catalogo ??= await catalogoShopify();
        const g = catalogo.get(post.handle ?? '');
        if (!g || !g.disponible) {
          await marcar(post.id, 'vendida');
          informe.push(`${post.id}: vendida`);
          continue;
        }
        const pedido = post.link_texto || `Hola, me interesa la gorra ${g.titulo}`;
        const caption = (post.texto ?? '').replaceAll('{precio}', g.precio).replaceAll('{link}', link(numero, pedido));
        await whapi('/messages/image', { to: canal, media: g.foto, caption }, token);
      } else if (post.tipo === 'texto') {
        const pedido = post.link_texto || 'Hola, vengo del canal';
        await whapi('/messages/text', { to: canal, body: (post.texto ?? '').replaceAll('{link}', link(numero, pedido)) }, token);
      } else {
        await whapi('/messages/poll', { to: canal, title: post.titulo, options: post.opciones ?? [], count: 1 }, token);
      }
      await marcar(post.id, 'publicado');
      informe.push(`${post.id}: publicado`);
    } catch (e) {
      await marcar(post.id, 'error', String((e as Error).message ?? e));
      informe.push(`${post.id}: error`);
    }
    await new Promise((r) => setTimeout(r, 4000));
  }

  return Response.json({ informe });
});
