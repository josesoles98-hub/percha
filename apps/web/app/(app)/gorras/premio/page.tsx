import Link from 'next/link';
import { redirect } from 'next/navigation';

import { PremioGorras, type GorraPremio } from '@/components/PremioGorras';
import { getMembresia } from '@/lib/data/tienda-activa';
import { urlMediana } from '@/lib/fotos';
import { esGorra } from '@/lib/gorras';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/**
 * Premio del registro: la dueña elige qué gorras le aparecen al cliente al
 * terminar de registrar su compra, a un precio especial (S/49.90).
 */
export default async function PremioGorrasPage() {
  const supabase = await createClient();
  const membresia = await getMembresia(supabase);
  if (!membresia) redirect('/bienvenida');
  const { storeId, store } = membresia;

  const [{ data: tienda }, { data }] = await Promise.all([
    supabase.from('stores').select('premio_precio_cents').eq('id', storeId).single(),
    supabase
      .from('items')
      .select('id, code, ai_desc, price_cents, en_premio, brands(name)')
      .eq('store_id', storeId)
      .eq('ai_tipo', 'accesorio')
      .eq('status', 'available')
      .is('deleted_at', null)
      .order('code'),
  ]);

  type Fila = {
    id: string;
    code: string;
    ai_desc: string | null;
    price_cents: number | null;
    en_premio: boolean;
    brands: { name: string } | { name: string }[] | null;
  };
  const filas = ((data ?? []) as Fila[]).filter((g) => esGorra(g.ai_desc));

  const { data: fotos } = filas.length
    ? await supabase
        .from('item_photos')
        .select('item_id, thumb_path')
        .in('item_id', filas.map((g) => g.id))
        .eq('position', 1)
    : { data: [] };
  const portadaDe = new Map((fotos ?? []).map((f) => [f.item_id as string, f.thumb_path as string | null]));

  const gorras: GorraPremio[] = filas.map((g) => {
    const marca = Array.isArray(g.brands) ? g.brands[0]?.name : g.brands?.name;
    return {
      id: g.id,
      code: g.code,
      marca: marca ?? null,
      descripcion: g.ai_desc,
      precioCents: g.price_cents ?? 0,
      enPremio: g.en_premio,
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
      <h1 className="text-title">🎁 Premio del registro</h1>
      <p className="mt-1 text-label text-muted">
        Las gorras que marques le aparecen al cliente cuando termina de registrar su compra, a precio especial, para
        sumarla a su mismo paquete. Si una se vende o se reserva, sale sola del premio.
      </p>
      <PremioGorras
        gorras={gorras}
        storeId={storeId}
        simbolo={store.currencySymbol}
        precioInicialCents={(tienda?.premio_precio_cents as number | undefined) ?? 4990}
      />
    </main>
  );
}
