import Link from 'next/link';
import { redirect } from 'next/navigation';

import { FormSemanaAnuncios } from '@/components/FormSemanaAnuncios';
import {
  conclusiones,
  ETIQUETA_ORIGEN,
  resumirSemanas,
  sumarDias,
  ultimasSemanas,
  type FilaSemana,
  type Origen,
  type PedidoMin,
} from '@/lib/anuncios';
import { getMembresia } from '@/lib/data/tienda-activa';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const SEMANAS = 6;
const soles = (c: number) => `S/${(c / 100).toLocaleString('es-PE', { maximumFractionDigits: c % 100 ? 2 : 0 })}`;
const num = (n: number) => n.toLocaleString('es-PE');

function etiqueta(semana: string) {
  const fin = sumarDias(semana, 6);
  const f = (s: string) => {
    const [, m, d] = s.split('-').map(Number);
    return `${d}/${m}`;
  };
  return `${f(semana)} – ${f(fin)}`;
}

/**
 * Anuncios vs ventas: cuánto se gastó en Meta, cuánta gente entró, cuántos
 * clientes nuevos compraron y cuántos dicen que vinieron por un anuncio.
 * Solo la dueña (los gastos son suyos).
 */
export default async function AnunciosPage({ searchParams }: { searchParams: Promise<{ semana?: string }> }) {
  const supabase = await createClient();
  const membresia = await getMembresia(supabase);
  if (!membresia) redirect('/bienvenida');
  const { storeId, store, role } = membresia;
  if (role !== 'owner') redirect('/mas');

  const tz = store.timezone;
  const semanas = ultimasSemanas(SEMANAS, new Date(), tz); // [actual, pasada, …]
  const { semana: pedida } = await searchParams;
  const elegida = pedida && semanas.includes(pedida) ? pedida : semanas[1]!;
  const desde = sumarDias(semanas[SEMANAS - 1]!, -7);

  const [{ data: filas }, { data: pedidos }, { data: ventas }] = await Promise.all([
    supabase.from('semana_anuncios').select('semana, gasto_meta_cents, unirme, miembros_grupo_anuncio, miembros_otros').eq('store_id', storeId).gte('semana', desde),
    todosLosPedidos(supabase, storeId),
    supabase.from('items').select('sold_at, sold_price_cents, price_cents').eq('store_id', storeId).eq('status', 'sold').gte('sold_at', `${desde}T00:00:00Z`),
  ]);

  const resumen = resumirSemanas(
    semanas,
    (filas ?? []) as FilaSemana[],
    (pedidos ?? []) as PedidoMin[],
    (ventas ?? []).map((v) => ({ sold_at: v.sold_at as string, cents: (v.sold_price_cents ?? v.price_cents ?? 0) as number })),
    tz,
  );
  const r = resumen.find((x) => x.semana === elegida)!;
  const fila = (filas ?? []).find((f) => f.semana === elegida) as FilaSemana | undefined;
  const anterior = (filas ?? []).find((f) => f.semana === sumarDias(elegida, -7)) as FilaSemana | undefined;
  const esActual = elegida === semanas[0];

  const origenes = (['anuncio', 'grupo', 'amigo', 'tiktok', 'otro', 'sin'] as const).map((o) => ({
    o,
    n: r.porOrigen[o as Origen | 'sin'],
  }));
  const maxOrigen = Math.max(1, ...origenes.map((x) => x.n));

  const camino = [
    r.gastoCents != null ? { valor: soles(r.gastoCents), texto: 'en anuncios', ancho: 100 } : null,
    r.unirme != null ? { valor: num(r.unirme), texto: 'tocaron «Unirme»', ancho: 92 } : null,
    r.crecieronGrupos != null ? { valor: `${r.crecieronGrupos >= 0 ? '+' : ''}${num(r.crecieronGrupos)}`, texto: 'crecieron tus grupos', ancho: 80 } : null,
    { valor: num(r.clientesNuevos), texto: 'clientes nuevos compraron', ancho: 34 },
    { valor: num(r.porOrigen.anuncio), texto: 'de ellos dijeron «Anuncio»', ancho: 20 },
  ].filter(Boolean) as { valor: string; texto: string; ancho: number }[];

  return (
    <main className="mx-auto max-w-3xl px-4 pt-safe pb-24">
      <header className="flex items-center gap-3 py-4">
        <Link href="/mas" className="tap text-label text-muted">
          ‹ Más
        </Link>
      </header>
      <h1 className="text-title">Anuncios vs ventas</h1>
      <p className="mt-1 text-label text-muted">
        Semana {etiqueta(elegida)}
        {esActual && ' · en curso'}
      </p>

      <nav className="mt-3 flex gap-2 overflow-x-auto pb-1">
        {[...semanas].reverse().map((s) => (
          <Link
            key={s}
            href={`/anuncios?semana=${s}`}
            className={`tap shrink-0 rounded-full border px-3 py-1.5 text-caption ${
              s === elegida ? 'border-accent bg-accent text-accent-ink' : 'border-line bg-surface'
            }`}
          >
            {etiqueta(s)}
          </Link>
        ))}
      </nav>

      <section className="mt-5">
        <h2 className="text-caption uppercase tracking-wide text-muted">El camino de la gente</h2>
        <div className="mt-2 space-y-1.5">
          {camino.map((c, i) => (
            <div key={c.texto} className="flex items-center gap-2">
              <div
                className="flex h-9 shrink-0 items-center rounded-[--radius-control] px-3 font-semibold text-white"
                style={{ width: `${c.ancho}%`, maxWidth: '100%', minWidth: '3.5rem', background: ['#111', '#333', '#555', '#7d7563', '#a69d84'][i] ?? '#a69d84' }}
              >
                {c.valor}
              </div>
              <span className="text-caption text-muted">{c.texto}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="mt-5 grid grid-cols-2 gap-2">
        <Dato etiqueta="Cada cliente nuevo te costó" valor={r.costoPorClienteCents != null ? soles(r.costoPorClienteCents) : '—'} fuerte />
        <Dato etiqueta="Cada cliente que dijo «Anuncio»" valor={r.costoPorClienteAnuncioCents != null ? soles(r.costoPorClienteAnuncioCents) : '—'} />
        <Dato etiqueta={`Ventas marcadas en Percha (${r.prendasVendidas})`} valor={soles(r.ventasCents)} />
        <Dato etiqueta="Por cada S/1 en anuncios" valor={r.vuelvenPorSol != null ? `S/${r.vuelvenPorSol}` : '—'} />
      </section>

      <section className="mt-5">
        <h2 className="text-caption uppercase tracking-wide text-muted">
          ¿Cómo nos conocieron? · {r.clientesNuevos} clientes nuevos
        </h2>
        <ul className="mt-2 space-y-1.5">
          {origenes.map(({ o, n }) => (
            <li key={o} className="flex items-center gap-2 text-label">
              <span className="w-40 shrink-0">{ETIQUETA_ORIGEN[o]}</span>
              <span
                className="h-3 rounded"
                style={{ width: `${(n / maxOrigen) * 55}%`, minWidth: n ? 6 : 0, background: o === 'anuncio' ? '#111' : o === 'sin' ? '#e5e2da' : '#c9c4b5' }}
              />
              <span className="text-muted">{n}</span>
            </li>
          ))}
        </ul>
        {r.porOrigen.sin === r.clientesNuevos && r.clientesNuevos > 0 && (
          <p className="mt-2 text-caption text-muted">
            La pregunta «¿Cómo nos conociste?» se agregó el 3/12: las respuestas empiezan a llegar desde esa fecha.
          </p>
        )}
      </section>

      <section className="mt-5 rounded-[--radius-card] bg-[#f3efe6] p-4 text-label text-[#3d3420]">
        <h2 className="mb-1 text-caption uppercase tracking-wide">En resumen</h2>
        {conclusiones(r).map((t) => (
          <p key={t} className="mt-1">
            {t}
          </p>
        ))}
      </section>

      <section className="mt-6">
        <FormSemanaAnuncios
          key={elegida}
          storeId={storeId}
          semana={elegida}
          etiquetaSemana={etiqueta(elegida)}
          fila={fila ?? null}
          anterior={anterior ?? null}
        />
      </section>
    </main>
  );
}

/** Todos los pedidos (de 1000 en 1000: la API corta en 1000 filas). */
async function todosLosPedidos(supabase: Awaited<ReturnType<typeof createClient>>, storeId: string) {
  const data: PedidoMin[] = [];
  for (let desde = 0; ; desde += 1000) {
    const { data: pagina } = await supabase
      .from('orders')
      .select('customer_id, created_at, origen')
      .eq('store_id', storeId)
      .neq('status', 'cancelled')
      .order('created_at')
      .range(desde, desde + 999);
    data.push(...((pagina ?? []) as PedidoMin[]));
    if (!pagina || pagina.length < 1000) break;
  }
  return { data };
}

function Dato({ etiqueta, valor, fuerte }: { etiqueta: string; valor: string; fuerte?: boolean }) {
  return (
    <div className={`rounded-[--radius-card] p-3 ${fuerte ? 'bg-ink text-bg' : 'bg-surface border border-line'}`}>
      <p className={`text-caption ${fuerte ? 'opacity-70' : 'text-muted'}`}>{etiqueta}</p>
      <p className="mt-0.5 text-title font-bold">{valor}</p>
    </div>
  );
}
