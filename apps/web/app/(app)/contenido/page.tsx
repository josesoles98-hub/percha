import Link from 'next/link';
import { redirect } from 'next/navigation';

import { OficinaContenido, type PiezaVista, type TandaVista, type TendenciaVista } from '@/components/OficinaContenido';
import { getMembresia } from '@/lib/data/tienda-activa';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/**
 * Oficina de contenido: guiones de video, carruseles, memes e historias que
 * dejan los agentes (lunes, miércoles y viernes). Nada se publica solo.
 */
export default async function ContenidoPage() {
  const supabase = await createClient();
  const membresia = await getMembresia(supabase);
  if (!membresia) redirect('/bienvenida');
  if (membresia.role !== 'owner') redirect('/mas');

  const [{ data: piezas }, { data: tandas }, { data: tendencias }, { data: tienda }] = await Promise.all([
    supabase
      .from('piezas_contenido')
      .select('id, tanda_id, tipo, titulo, tendencia_id, datos, prendas, estado, created_at')
      .eq('store_id', membresia.storeId)
      .neq('estado', 'descartada')
      .order('created_at', { ascending: false })
      .limit(60),
    supabase
      .from('tandas_contenido')
      .select('id, resumen, notas, error, created_at')
      .eq('store_id', membresia.storeId)
      .order('created_at', { ascending: false })
      .limit(5),
    supabase
      .from('tendencias_contenido')
      .select('id, cuenta, url, formato, puntaje, vistas, likes, comentarios, analisis, publicado_at')
      .eq('store_id', membresia.storeId)
      .order('created_at', { ascending: false })
      .limit(30),
    supabase.from('ajustes_contenido').select('usuario_instagram').eq('store_id', membresia.storeId).maybeSingle(),
  ]);

  return (
    <main className="mx-auto max-w-3xl px-4 pt-safe pb-24">
      <header className="flex items-center gap-3 py-4">
        <Link href="/mas" className="tap text-label text-muted">
          ‹ Más
        </Link>
      </header>
      <h1 className="text-title">🎬 Oficina de contenido</h1>
      <p className="mt-1 text-caption text-muted">
        Lunes, miércoles y viernes tus agentes miran lo viral de tus referentes y te dejan guiones de video,
        carruseles, memes e historias con tus prendas. Nada se publica hasta que tú lo apruebas.
      </p>
      <OficinaContenido
        piezas={(piezas ?? []) as unknown as PiezaVista[]}
        tandas={(tandas ?? []) as unknown as TandaVista[]}
        tendencias={(tendencias ?? []) as unknown as TendenciaVista[]}
        firma={(tienda?.usuario_instagram as string | null | undefined) ?? ''}
      />
    </main>
  );
}
