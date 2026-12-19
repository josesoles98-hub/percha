import Link from 'next/link';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { formatMoney } from '@percha/core';

import { InventarioPorTipo, type SeccionDeTipo } from '@/components/InventarioPorTipo';
import { InventoryGrid } from '@/components/InventoryGrid';
import { SearchAndFilters } from '@/components/SearchAndFilters';
import { COOKIE_VISTA, SelectorVista, type VistaInventario } from '@/components/SelectorVista';
import { TIPOS_PRENDA } from '@/lib/data/agente';
import { getCatalogos, listarPrendas, resumenPorTipo, urlsDePortada } from '@/lib/data/inventory';
import { getMembresia } from '@/lib/data/tienda-activa';
import { claveFiltros, contarFiltrosActivos, filtrosDesdeParams, type ParamsPlanos } from '@/lib/filtros-url';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/** Prendas que muestra cada fila de la vista "Por tipo". */
const POR_FILA = 12;

/**
 * Inventario · pantalla de inicio.
 *
 * Sin búsqueda ni filtros entra ordenado POR TIPO de prenda (una fila por
 * tipo, con su conteo); con filtros, o si se elige "Todo junto", es la
 * cuadrícula corrida. La primera página se resuelve en el servidor para que
 * aparezca ya pintada; a partir de ahí la paginación la lleva el cliente.
 * Los filtros viven en la URL, así que esta pantalla es la misma vista
 * tanto si entras de cero como si vuelves atrás desde una ficha.
 */
export default async function InventarioPage({
  searchParams,
}: {
  searchParams: Promise<ParamsPlanos>;
}) {
  const supabase = await createClient();

  const membresia = await getMembresia(supabase);
  if (!membresia) redirect('/bienvenida');

  const { storeId, store, role } = membresia;
  const filtros = filtrosDesdeParams(await searchParams);
  const buscando = Boolean(filtros.q) || contarFiltrosActivos(filtros) > 0;

  const preferida = (await cookies()).get(COOKIE_VISTA)?.value;
  const vista: VistaInventario = preferida === 'todo' ? 'todo' : 'tipos';
  const porTipo = !buscando && vista === 'tipos';

  // Todo lo que no depende de lo demás sale a la vez: cada consulta que
  // espera a otra es un viaje más a la base antes de pintar la pantalla.
  const [catalogos, stats, resumen] = await Promise.all([
    getCatalogos(supabase, storeId),
    supabase.rpc('dashboard_stats', { p_store_id: storeId }),
    resumenPorTipo(supabase, storeId),
  ]);
  const tallas = catalogos.sizes.map((s) => s.label);

  const totales = (stats.data ?? {}) as { total?: number; inventory_value?: number };
  const puedeVerTotales = role === 'owner' || store.sellersSeeTotals;

  let contenido: React.ReactNode;
  let cuenta: React.ReactNode;

  if (porTipo && resumen.length > 0) {
    const porClave = new Map(resumen.map((r) => [r.tipo, r]));
    const tipos = [
      ...TIPOS_PRENDA.map((t) => ({ tipo: t.tipo as string, etiqueta: `${t.emoji} ${t.etiqueta}` })),
      { tipo: 'otro', etiqueta: '🏷️ Otras' },
    ].filter((t) => (porClave.get(t.tipo)?.total ?? 0) > 0);

    const paginas = await Promise.all(
      tipos.map((t) => listarPrendas(supabase, { storeId, limit: POR_FILA, filtros: { tipo: t.tipo } })),
    );
    const urls = await urlsDePortada(supabase, paginas.flatMap((p) => p.items));

    const secciones: SeccionDeTipo[] = tipos.map((t, i) => {
      const r = porClave.get(t.tipo)!;
      return {
        tipo: t.tipo,
        etiqueta: t.etiqueta,
        total: r.total,
        disponibles: r.disponibles,
        porCompletar: r.porCompletar,
        items: paginas[i]!.items,
      };
    });

    contenido = <InventarioPorTipo secciones={secciones} urls={urls} simbolo={store.currencySymbol} />;
    cuenta = (
      <>
        {totales.total ?? 0} {totales.total === 1 ? 'prenda' : 'prendas'}
        {puedeVerTotales && totales.inventory_value !== undefined && (
          <> · {formatMoney(totales.inventory_value, { symbol: store.currencySymbol })}</>
        )}
      </>
    );
  } else {
    const primeraPagina = await listarPrendas(supabase, { storeId, limit: 30, filtros, tallas });
    const urls = await urlsDePortada(supabase, primeraPagina.items);

    /*
      La `key` remonta la cuadrícula cuando cambian los filtros: sin ella
      conservaría el estado de la búsqueda anterior y mezclaría resultados
      al paginar.
    */
    contenido = (
      <InventoryGrid
        key={claveFiltros(filtros)}
        storeId={storeId}
        simbolo={store.currencySymbol}
        itemsIniciales={primeraPagina.items}
        cursorInicial={primeraPagina.nextCursor}
        offsetInicial={primeraPagina.nextOffset}
        urlsIniciales={urls}
        filtros={filtros}
        tallas={tallas}
        hayFiltros={buscando}
      />
    );
    cuenta = buscando ? (
      <>
        {primeraPagina.items.length}
        {primeraPagina.nextCursor || primeraPagina.nextOffset ? '+' : ''}{' '}
        {primeraPagina.items.length === 1 ? 'resultado' : 'resultados'}
      </>
    ) : (
      <>
        {totales.total ?? 0} {totales.total === 1 ? 'prenda' : 'prendas'}
        {puedeVerTotales && totales.inventory_value !== undefined && (
          <> · {formatMoney(totales.inventory_value, { symbol: store.currencySymbol })}</>
        )}
      </>
    );
  }

  return (
    <main className="mx-auto max-w-6xl px-4">
      <SearchAndFilters
        filtros={filtros}
        catalogos={catalogos}
        simbolo={store.currencySymbol}
        resumen={resumen}
      />

      <div className="mt-3 flex gap-2">
        <Link
          href="/vender"
          className="tap flex flex-1 items-center justify-center gap-2 rounded-[--radius-control] bg-accent px-4 py-3 font-medium text-accent-ink"
        >
          ⚡ Venta rápida
        </Link>
        {/* Las prendas que todavía no tienen foto de modelo (18/12/2026). */}
        <Link
          href="/modelos"
          className="tap flex items-center justify-center gap-1.5 rounded-[--radius-control] border border-line bg-surface px-4 py-3 text-label font-medium"
        >
          📸 Falta modelo
        </Link>
      </div>

      <div className="flex items-center justify-between gap-3 py-3">
        <p className="text-caption text-muted">{cuenta}</p>
        {!buscando && <SelectorVista vista={vista} />}
      </div>

      {contenido}
    </main>
  );
}
