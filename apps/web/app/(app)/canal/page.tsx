import Link from 'next/link';
import { redirect } from 'next/navigation';

import { CanalPosts, type PostVista } from '@/components/CanalPosts';
import { catalogoShopify, textoFinal, type PostCanal } from '@/lib/canal';
import { getMembresia } from '@/lib/data/tienda-activa';
import { createClient } from '@/lib/supabase/server';
import { temaDeTienda } from '@/lib/temas';

export const dynamic = 'force-dynamic';

/**
 * Canal de WhatsApp de La Visera: los posts programados (gorras, encuestas,
 * sorteos). Nada sale al canal si la dueña no le da ✅ aquí.
 */
export default async function CanalPage() {
  const supabase = await createClient();
  const membresia = await getMembresia(supabase);
  if (!membresia) redirect('/bienvenida');
  const { storeId } = membresia;

  if (temaDeTienda(storeId) !== 'visera' || membresia.role !== 'owner') {
    return (
      <main className="mx-auto max-w-3xl px-4 pt-safe">
        <header className="py-4">
          <Link href="/mas" className="tap text-label text-muted">
            ‹ Más
          </Link>
        </header>
        <p className="text-muted">El canal de WhatsApp es solo de La Visera. Cambia de tienda arriba para verlo.</p>
      </main>
    );
  }

  const [{ data: filas }, { data: tienda }, catalogo] = await Promise.all([
    supabase
      .from('canal_posts')
      .select('id, cuando, tipo, handle, texto, link_texto, titulo, opciones, estado, resultado, error')
      .eq('store_id', storeId)
      .order('cuando'),
    supabase.from('stores').select('canal_whatsapp_id, canal_whatsapp_numero').eq('id', storeId).single(),
    catalogoShopify(),
  ]);

  const numero = (tienda?.canal_whatsapp_numero as string | null) ?? '';
  const posts: PostVista[] = (filas ?? []).map((f) => {
    const post: PostCanal = {
      id: f.id,
      cuando: f.cuando,
      tipo: f.tipo,
      handle: f.handle,
      texto: f.texto,
      linkTexto: f.link_texto,
      titulo: f.titulo,
      opciones: f.opciones ?? [],
      estado: f.estado,
      resultado: f.resultado,
      error: f.error,
    };
    const gorra = post.handle ? catalogo.get(post.handle) : undefined;
    return {
      ...post,
      final: post.tipo === 'encuesta' ? '' : textoFinal(post, gorra, numero),
      foto: gorra?.foto ?? null,
      disponible: post.tipo !== 'imagen' || Boolean(gorra?.disponible),
    };
  });

  return (
    <main className="mx-auto max-w-5xl px-4 pt-safe pb-24">
      <header className="flex items-center gap-3 py-4">
        <Link href="/mas" className="tap text-label text-muted">
          ‹ Más
        </Link>
      </header>
      <h1 className="text-title">📢 Canal de WhatsApp</h1>
      <p className="mt-1 text-label text-muted">
        Los posts con ✅ salen solos a su hora en LA VISERA PRIVATE. Los pendientes y pausados no salen. Si una gorra
        se vende antes, no se publica.
      </p>
      <CanalPosts
        posts={posts}
        storeId={storeId}
        numero={numero}
        canalIdInicial={(tienda?.canal_whatsapp_id as string | null) ?? ''}
      />
    </main>
  );
}
