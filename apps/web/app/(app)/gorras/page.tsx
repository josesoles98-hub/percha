import Link from 'next/link';
import { redirect } from 'next/navigation';

import { PreciosGorras, type GorraFila } from '@/components/PreciosGorras';
import { getMembresia } from '@/lib/data/tienda-activa';
import { urlMediana } from '@/lib/fotos';
import { esGorra } from '@/lib/gorras';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/** Gorras: ver todas con su foto de adelante y ponerles precio rápido. */
export default async function GorrasPage() {
  const supabase = await createClient();
  const membresia = await getMembresia(supabase);
  if (!membresia) redirect('/bienvenida');
  const { storeId, store } = membresia;

  const { data } = await supabase
    .from('items_view')
    .select('id, code, brand_name, ai_desc, price_cents, status')
    .eq('store_id', storeId)
    .eq('ai_tipo', 'accesorio')
    .in('status', ['available', 'reserved'])
    .order('code');

  const filas = ((data ?? []) as Omit<Fila, 'item_photos'>[]).filter((g) => esGorra(g.ai_desc));
  const { data: fotos } = filas.length
    ? await supabase
        .from('item_photos')
        .select('item_id, position, thumb_path')
        .in('item_id', filas.map((g) => g.id))
        .eq('position', 1)
    : { data: [] };
  const { data: marcas } = await supabase.from('brands').select('name').eq('store_id', storeId).order('name');
  const portadaDe = new Map((fotos ?? []).map((f) => [f.item_id as string, f.thumb_path as string | null]));

  type Fila = {
    id: string;
    code: string;
    brand_name: string | null;
    ai_desc: string | null;
    price_cents: number | null;
    status: string;
    item_photos?: never;
  };

  const gorras: GorraFila[] = filas.map((g) => {
      return {
        id: g.id,
        code: g.code,
        marca: g.brand_name,
        descripcion: g.ai_desc,
        precioCents: g.price_cents ?? 0,
        reservada: g.status === 'reserved',
        foto: urlMediana(portadaDe.get(g.id)),
      };
    });

  return (
    <main className="mx-auto max-w-3xl px-4 pt-safe pb-24">
      <header className="flex items-center gap-3 py-4">
        <Link href="/mas" className="tap text-label text-muted">
          ‹ Más
        </Link>
      </header>
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-title">🧢 Gorras</h1>
        <Link
          href="/gorras/premio"
          className="tap rounded-full border-2 border-amber-400 bg-amber-50 px-3 py-1.5 text-label font-semibold text-ink"
        >
          🎁 Premio del registro
        </Link>
      </div>
      <p className="mt-1 text-label text-muted">
        {gorras.length} gorras · {gorras.filter((g) => !g.precioCents).length} sin precio
      </p>
      <PreciosGorras
        gorras={gorras}
        simbolo={store.currencySymbol}
        storeId={storeId}
        marcas={(marcas ?? []).map((m) => m.name as string)}
      />
    </main>
  );
}
