import Link from 'next/link';
import { redirect } from 'next/navigation';
import { formatMoney } from '@percha/core';

import { RevisarVencidas, type PorRevisar } from '@/components/RevisarVencidas';
import { getMembresia } from '@/lib/data/tienda-activa';
import { urlMediana } from '@/lib/fotos';
import { fechaCorta } from '@/lib/recordatorios';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

type Fila = {
  id: string;
  code: string;
  ai_tipo: string | null;
  brand_name: string | null;
  size_label: string | null;
  price_cents: number | null;
  thumb_path: string | null;
  quien: string | null;
  telefono: string | null;
  vencio_at: string;
  grupo: 'vencida' | 'liberada';
};

/**
 * Reservas vencidas por revisar. Desde el 04/12/2026 una reserva vencida ya
 * no vuelve sola al catálogo: queda aquí hasta que la dueña decida.
 */
export default async function VencidasPage() {
  const supabase = await createClient();
  const membresia = await getMembresia(supabase);
  if (!membresia) redirect('/bienvenida');
  const { storeId, store } = membresia;

  const { data } = await supabase.rpc('reservas_por_revisar', { p_store: storeId });
  const prendas: PorRevisar[] = ((data ?? []) as Fila[]).map((f) => ({
    id: f.id,
    code: f.code,
    descripcion: [f.ai_tipo, f.brand_name, f.size_label ? `talla ${f.size_label}` : null].filter(Boolean).join(' · '),
    precio: formatMoney(f.price_cents ?? 0, { symbol: store.currencySymbol }),
    foto: urlMediana(f.thumb_path),
    quien: f.quien,
    telefono: f.telefono,
    vencio: fechaCorta(f.vencio_at, store.timezone),
    grupo: f.grupo,
  }));

  return (
    <main className="mx-auto max-w-3xl px-4 pt-safe pb-24">
      <header className="flex items-center gap-3 py-4">
        <Link href="/mas" className="tap text-label text-muted">
          ‹ Más
        </Link>
      </header>
      <h1 className="text-title">⏰ Reservas vencidas</h1>
      <p className="mt-1 text-caption text-muted">
        Ya no vuelven solas al catálogo. Marca cada una: ¿pagó o vuelve a estar disponible?
      </p>
      {prendas.length === 0 ? (
        <p className="mt-8 text-center text-muted">No hay reservas vencidas por revisar 🙌</p>
      ) : (
        <RevisarVencidas prendas={prendas} />
      )}
    </main>
  );
}
