import Link from 'next/link';
import { redirect } from 'next/navigation';

import { PrendasConFotoGrid } from '@/components/ajustes/PrendasConFotoGrid';
import { claveDia } from '@/lib/anuncios';
import { DIAS_STOCK_NUEVO, listarStockNuevo } from '@/lib/data/stock-nuevo';
import { getMembresia } from '@/lib/data/tienda-activa';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/**
 * Stock nuevo: lo que entró a Percha, por día de ingreso, con foto y precio.
 * Por defecto abre el último día en que entró algo.
 */
export default async function AjustesStockNuevoPage({
  searchParams,
}: {
  searchParams: Promise<{ dia?: string; ver?: string }>;
}) {
  const supabase = await createClient();
  const membresia = await getMembresia(supabase);
  if (!membresia) redirect('/bienvenida');

  const { store, storeId } = membresia;
  const ahora = new Date();
  const [dias, { dia, ver }] = await Promise.all([
    listarStockNuevo(supabase, storeId, store.timezone, ahora),
    searchParams,
  ]);
  const hoy = claveDia(ahora, store.timezone);
  const ayer = claveDia(new Date(ahora.getTime() - 86_400_000), store.timezone);

  const elegido = dias.find((d) => d.clave === dia) ?? dias[0];
  const soloDisponibles = ver === 'disponibles';
  const disponibles = elegido?.prendas.filter((p) => p.estado === 'available') ?? [];
  const sinPrecio = disponibles.filter((p) => p.priceCents === 0).length;
  const mostradas = soloDisponibles ? disponibles : (elegido?.prendas ?? []);

  const nombre = (clave: string, corto = false) => nombreDelDia(clave, hoy, ayer, corto);
  const url = (d: string, v: string | undefined) =>
    `/ajustes/stock-nuevo?dia=${d}${v === 'disponibles' ? '&ver=disponibles' : ''}`;

  return (
    <main className="mx-auto max-w-3xl px-4 pt-safe">
      <header className="flex items-center gap-3 py-4">
        <Link href="/ajustes" className="tap text-label text-muted">
          ‹ Ajustes
        </Link>
        <h1 className="text-title">Stock nuevo</h1>
      </header>

      <p className="pb-3 text-caption text-muted">
        Las prendas que entraron a Percha, por día. Se ven las de los últimos {DIAS_STOCK_NUEVO}{' '}
        días.
      </p>

      {!elegido ? (
        <p className="py-16 text-center text-muted">
          No entró ninguna prenda en los últimos {DIAS_STOCK_NUEVO} días.
        </p>
      ) : (
        <>
          <nav aria-label="Día de ingreso" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-3">
            {dias.map((d) => {
              const activo = d === elegido;
              return (
                <Link
                  key={d.clave}
                  href={url(d.clave, ver)}
                  replace
                  scroll={false}
                  aria-current={activo ? 'page' : undefined}
                  className={`tap shrink-0 rounded-full border px-3 py-1.5 text-label ${
                    activo ? 'border-ink bg-ink text-bg' : 'border-line bg-surface'
                  }`}
                >
                  {nombre(d.clave, true)}
                  <span className={`ml-1.5 tabular-nums ${activo ? 'opacity-70' : 'text-muted'}`}>
                    {d.prendas.length}
                  </span>
                </Link>
              );
            })}
          </nav>

          <p className="font-medium">
            {nombre(elegido.clave)} entraron {elegido.prendas.length}{' '}
            {elegido.prendas.length === 1 ? 'prenda' : 'prendas'}.
          </p>
          <p className="pb-3 text-caption text-muted">
            {disponibles.length} {disponibles.length === 1 ? 'sigue disponible' : 'siguen disponibles'}
            {elegido.prendas.length > disponibles.length &&
              ` · ${elegido.prendas.length - disponibles.length} ya se separaron o vendieron`}
            {sinPrecio > 0 && ` · ${sinPrecio} sin precio`}
          </p>

          <div className="mb-3 inline-flex rounded-full border border-line bg-surface p-0.5 text-label">
            {[
              { v: undefined, texto: 'Todas' },
              { v: 'disponibles', texto: 'Solo disponibles' },
            ].map((op) => {
              const activo = (op.v === 'disponibles') === soloDisponibles;
              return (
                <Link
                  key={op.texto}
                  href={url(elegido.clave, op.v)}
                  replace
                  scroll={false}
                  aria-current={activo ? 'page' : undefined}
                  className={`tap rounded-full px-3 py-1 ${activo ? 'bg-ink text-bg' : 'text-muted'}`}
                >
                  {op.texto}
                </Link>
              );
            })}
          </div>

          <PrendasConFotoGrid prendas={mostradas} simbolo={store.currencySymbol} conPrecio />
        </>
      )}

      <div className="pb-10" />
    </main>
  );
}

/** «Hoy», «Ayer» o el día con su número («lun 15»); el largo lleva artículo. */
function nombreDelDia(clave: string, hoy: string, ayer: string, corto = false): string {
  if (clave === hoy) return 'Hoy';
  if (clave === ayer) return 'Ayer';
  const fecha = new Date(`${clave}T12:00:00Z`);
  const texto = new Intl.DateTimeFormat('es-PE', {
    weekday: corto ? 'short' : 'long',
    day: 'numeric',
    ...(corto ? {} : { month: 'long' }),
    timeZone: 'UTC',
  })
    .format(fecha)
    .replace('.', '')
    .replace(',', '');
  return corto ? texto : `El ${texto}`;
}
