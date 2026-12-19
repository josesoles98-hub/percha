import Link from 'next/link';
import { redirect } from 'next/navigation';

import { PrendasConFotoGrid } from '@/components/ajustes/PrendasConFotoGrid';
import { listarSalidas } from '@/lib/data/salidas';
import { getMembresia } from '@/lib/data/tienda-activa';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/**
 * Vendidas y separadas: qué prendas salieron cada día, con foto, para que en
 * el almacén se pasen al colgador de «separadas y vendidas».
 */
export default async function AjustesVendidasPage({
  searchParams,
}: {
  searchParams: Promise<{ dia?: string }>;
}) {
  const supabase = await createClient();
  const membresia = await getMembresia(supabase);
  if (!membresia) redirect('/bienvenida');

  const timeZone = membresia.store.timezone;
  const dias = await listarSalidas(supabase, membresia.storeId, timeZone);

  const { dia } = await searchParams;
  // Por defecto, AYER: lo que hay que ordenar en la mañana.
  const elegido = dias.find((d) => d.clave === dia) ?? dias[1]!;
  const indice = dias.indexOf(elegido);
  const nombreDia = nombreDelDia(elegido.clave, indice);

  const vendidas = elegido.salieron.filter((p) => p.estado === 'sold').length;
  const separadas = elegido.salieron.length - vendidas;

  return (
    <main className="mx-auto max-w-3xl px-4 pt-safe">
      <header className="flex items-center gap-3 py-4">
        <Link href="/ajustes" className="tap text-label text-muted">
          ‹ Ajustes
        </Link>
        <h1 className="text-title">Vendidas y separadas</h1>
      </header>

      <p className="pb-3 text-caption text-muted">
        Prendas que salieron del catálogo cada día. Pásalas al colgador de separadas y vendidas.
      </p>

      <nav aria-label="Día" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-3">
        {dias.map((d, i) => {
          const activo = d === elegido;
          return (
            <Link
              key={d.clave}
              href={`/ajustes/vendidas?dia=${d.clave}`}
              replace
              scroll={false}
              aria-current={activo ? 'page' : undefined}
              className={`tap shrink-0 rounded-full border px-3 py-1.5 text-label ${
                activo ? 'border-ink bg-ink text-bg' : 'border-line bg-surface'
              }`}
            >
              {nombreDelDia(d.clave, i, true)}
              <span className={`ml-1.5 tabular-nums ${activo ? 'opacity-70' : 'text-muted'}`}>
                {d.salieron.length}
              </span>
            </Link>
          );
        })}
      </nav>

      <p className="pb-3 font-medium">
        {elegido.salieron.length === 0
          ? `${nombreDia} no salió ninguna prenda.`
          : `${nombreDia} salieron ${elegido.salieron.length} ${
              elegido.salieron.length === 1 ? 'prenda' : 'prendas'
            }: ${[
              vendidas && `${vendidas} ${vendidas === 1 ? 'vendida' : 'vendidas'}`,
              separadas && `${separadas} ${separadas === 1 ? 'separada' : 'separadas'}`,
            ]
              .filter(Boolean)
              .join(' y ')}.`}
      </p>

      <PrendasConFotoGrid prendas={elegido.salieron} simbolo={membresia.store.currencySymbol} />

      {elegido.volvieron.length > 0 && (
        <section className="mt-6">
          <h2 className="font-medium">
            Volvieron a disponibles · {elegido.volvieron.length}
          </h2>
          <p className="pb-3 text-caption text-muted">
            Se cancelaron o se liberaron. Regrésalas al colgador normal.
          </p>
          <PrendasConFotoGrid prendas={elegido.volvieron} simbolo={membresia.store.currencySymbol} />
        </section>
      )}

      <div className="pb-10" />
    </main>
  );
}

/** «Hoy», «Ayer» o el día de la semana con su número («mié 17»). */
function nombreDelDia(clave: string, indice: number, corto = false): string {
  if (indice === 0) return 'Hoy';
  if (indice === 1) return 'Ayer';
  const fecha = new Date(`${clave}T12:00:00Z`);
  const texto = new Intl.DateTimeFormat('es-PE', {
    weekday: corto ? 'short' : 'long',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(fecha);
  const limpio = texto.replace('.', '').replace(',', '');
  return corto ? limpio : `El ${limpio}`;
}
