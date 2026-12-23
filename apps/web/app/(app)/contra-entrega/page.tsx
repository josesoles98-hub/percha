import Link from 'next/link';
import { redirect } from 'next/navigation';

import { ContraEntrega } from '@/components/envios/ContraEntrega';
import { listarContraEntrega } from '@/lib/data/contraentrega';
import { getMembresia } from '@/lib/data/tienda-activa';
import { createClient } from '@/lib/supabase/server';
import { temaDeTienda } from '@/lib/temas';

export const dynamic = 'force-dynamic';

/** Contra entrega (solo La Visera): llegó → cobrar → pagó → mandar clave. */
export default async function ContraEntregaPage() {
  const supabase = await createClient();
  const membresia = await getMembresia(supabase);
  if (!membresia) redirect('/bienvenida');

  const esVisera = temaDeTienda(membresia.storeId) === 'visera';
  const { envios, error } = esVisera
    ? await listarContraEntrega(supabase, membresia.storeId)
    : { envios: [], error: null };

  return (
    <main className="mx-auto max-w-3xl px-4 pt-safe pb-24">
      <header className="py-4">
        <Link href="/mas" className="tap text-label text-muted">
          ‹ Más
        </Link>
      </header>
      <h1 className="text-title">💵 Contra entrega</h1>
      {!esVisera ? (
        <p className="mt-2 text-muted">Esta sección es solo de La Visera. Cambia de tienda arriba para verla.</p>
      ) : error ? (
        <p className="mt-2 text-status-sold">No se pudieron cargar los envíos. Vuelve a entrar en un momento.</p>
      ) : (
        <ContraEntrega envios={envios} />
      )}
    </main>
  );
}
