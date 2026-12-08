import Link from 'next/link';
import { redirect } from 'next/navigation';

import { AgenteAnuncios, type InformeVista } from '@/components/AgenteAnuncios';
import { getMembresia } from '@/lib/data/tienda-activa';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/**
 * Agente de anuncios: el informe que deja cada mañana (8:30) y sus
 * recomendaciones. Nada se aplica en Meta sin tocar «Aprobar».
 */
export default async function AgenteAnunciosPage() {
  const supabase = await createClient();
  const membresia = await getMembresia(supabase);
  if (!membresia) redirect('/bienvenida');
  if (membresia.role !== 'owner') redirect('/mas');

  const { data: informes } = await supabase
    .from('informes_anuncios')
    .select('id, fecha, titular, resumen, error, datos, created_at, recomendaciones_anuncios(*)')
    .eq('store_id', membresia.storeId)
    .order('created_at', { ascending: false })
    .limit(7);

  return (
    <main className="mx-auto max-w-3xl px-4 pt-safe pb-24">
      <header className="flex items-center gap-3 py-4">
        <Link href="/mas" className="tap text-label text-muted">
          ‹ Más
        </Link>
      </header>
      <h1 className="text-title">📊 Agente de anuncios</h1>
      <p className="mt-1 text-caption text-muted">
        Cada mañana a las 8:30 revisa tus anuncios de Meta y tus ventas en Percha. Propone cambios, pero nada se
        aplica hasta que tú tocas «Aprobar».
      </p>
      <AgenteAnuncios informes={(informes ?? []) as unknown as InformeVista[]} />
    </main>
  );
}
