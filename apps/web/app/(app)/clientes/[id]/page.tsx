import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { formatMoney, formatDateTime, formatRelative, formatShortDate } from '@percha/core';

import { FichaCrm } from '@/components/FichaCrm';
import { ETIQUETA_ORIGEN } from '@/lib/anuncios';
import {
  estadosDe,
  ETIQUETA_ESTADO,
  fotosCompradas,
  getClienteCrm,
  linkWhatsAppCliente,
  resumenCrm,
} from '@/lib/data/crm';
import { getMembresia } from '@/lib/data/tienda-activa';
import { obtenerHistorialCliente } from '@/lib/data/orders';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const ETIQUETA_PEDIDO: Record<string, string> = {
  draft: '📝 Borrador',
  confirmed: '✅ Confirmado',
  packed: '📦 Empacado',
  shipped: '🚚 Enviado',
  delivered: '🏠 Entregado',
  cancelled: '✖️ Cancelado',
};

/**
 * Ficha de un cliente: quién es, cuánto vuelve, qué se llevó y lo que el
 * dueño quiere recordar de él (etiquetas y nota).
 */
export default async function ClienteDetallePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();
  const membresia = await getMembresia(supabase);
  if (!membresia) redirect('/bienvenida');

  const cliente = await getClienteCrm(supabase, id);
  if (!cliente) notFound();

  const [{ pedidos, prendas }, fotos, resumen] = await Promise.all([
    obtenerHistorialCliente(supabase, membresia.storeId, id),
    fotosCompradas(supabase, membresia.storeId, id),
    resumenCrm(supabase, membresia.storeId),
  ]);
  const simbolo = membresia.store.currencySymbol;
  const dinero = (cents: number) => formatMoney(cents, { symbol: simbolo });

  const sinHistorial = pedidos.length === 0 && prendas.length === 0;
  const estados = estadosDe(cliente);
  const whatsapp = linkWhatsAppCliente(cliente.phone);

  return (
    <main className="mx-auto max-w-3xl px-4 pt-safe">
      <header className="flex items-center gap-3 py-4">
        <Link href="/clientes" className="tap text-label text-muted">
          ‹ Clientes
        </Link>
      </header>

      <section className="rounded-[--radius-card] border border-line bg-surface p-4">
        <h1 className="text-title">{cliente.fullName}</h1>
        <p className="mt-1 text-label text-muted">
          {cliente.docNumber ? `${cliente.docType} ${cliente.docNumber}` : 'Sin documento'}
          {cliente.phone ? ` · ${cliente.phone}` : ''}
        </p>

        {(estados.length > 0 || cliente.origen) && (
          <p className="mt-2 flex flex-wrap gap-1">
            {estados.map((e) => (
              <span key={e} className="rounded-full bg-accent-soft px-2 py-0.5 text-caption text-ink">
                {ETIQUETA_ESTADO[e]}
              </span>
            ))}
            {cliente.origen && (
              <span className="rounded-full bg-accent-soft px-2 py-0.5 text-caption text-ink">
                Llegó por: {ETIQUETA_ORIGEN[cliente.origen]}
              </span>
            )}
          </p>
        )}

        <div className="mt-4 grid grid-cols-3 gap-2 text-center">
          <Dato valor={String(cliente.pedidos)} texto={cliente.pedidos === 1 ? 'pedido' : 'pedidos'} />
          <Dato
            valor={cliente.primeraCompra ? formatShortDate(cliente.primeraCompra) : '—'}
            texto="primera compra"
          />
          <Dato
            valor={cliente.ultimaCompra ? formatRelative(cliente.ultimaCompra) : '—'}
            texto="última compra"
          />
        </div>

        {whatsapp && (
          <a
            href={whatsapp}
            target="_blank"
            rel="noreferrer"
            className="tap mt-4 flex w-full items-center justify-center gap-2 rounded-[--radius-control] bg-[#25d366] px-4 py-3 font-semibold text-black"
          >
            <span aria-hidden>💬</span> Escribirle por WhatsApp
          </a>
        )}
      </section>

      <FichaCrm
        clienteId={cliente.id}
        etiquetasIniciales={cliente.etiquetas}
        notaInicial={cliente.notes ?? ''}
        usadas={resumen.etiquetas}
      />

      {fotos.length > 0 && (
        <section className="mt-6">
          <h2 className="mb-2 text-caption font-medium uppercase tracking-wide text-muted">
            Lo que compró · {fotos.length} {fotos.length === 1 ? 'foto' : 'fotos'}
          </h2>
          <ul className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
            {fotos.map((foto) => (
              <li key={foto.url}>
                <a
                  href={foto.url}
                  target="_blank"
                  rel="noreferrer"
                  className="relative block aspect-[3/4] overflow-hidden rounded-[--radius-control] border border-line bg-surface"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={foto.url} alt={`Foto del pedido ${foto.pedido}`} loading="lazy" className="h-full w-full object-cover" />
                  <span className="absolute bottom-0 left-0 rounded-tr bg-black/60 px-1.5 py-0.5 text-[10px] text-white">
                    {foto.pedido.replace(/^PED-0*/, '#')}
                  </span>
                </a>
              </li>
            ))}
          </ul>
          <p className="mt-1.5 text-caption text-muted">Son las capturas que subió al registrar cada pedido.</p>
        </section>
      )}

      {sinHistorial && (
        <p className="mt-8 text-center text-label text-muted">
          Todavía no tiene pedidos, ventas ni reservas.
        </p>
      )}

      {pedidos.length > 0 && (
        <section className="mt-6">
          <h2 className="mb-2 text-caption font-medium uppercase tracking-wide text-muted">Pedidos</h2>
          <ul className="divide-y divide-line overflow-hidden rounded-[--radius-card] border border-line bg-surface">
            {pedidos.map((pedido) => (
              <li key={pedido.code}>
                <Link href={`/pedidos/${pedido.code}`} className="flex items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{pedido.code}</p>
                    <p className="text-caption text-muted">
                      {ETIQUETA_PEDIDO[pedido.status] ?? pedido.status}
                      {pedido.prendas > 0
                        ? ` · ${pedido.prendas} ${pedido.prendas === 1 ? 'prenda' : 'prendas'}`
                        : ''}{' '}
                      · {formatDateTime(pedido.createdAt)}
                    </p>
                  </div>
                  {pedido.totalCents > 0 ? (
                    <span className="tabular-nums">{dinero(pedido.totalCents)}</span>
                  ) : (
                    <span className="text-muted" aria-hidden>
                      ›
                    </span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {prendas.length > 0 && (
        <section className="mt-6">
          <h2 className="mb-2 text-caption font-medium uppercase tracking-wide text-muted">
            Ventas y reservas directas
          </h2>
          <ul className="divide-y divide-line overflow-hidden rounded-[--radius-card] border border-line bg-surface">
            {prendas.map((prenda) => (
              <li key={prenda.code}>
                <Link href={`/prenda/${prenda.code}`} className="flex items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{prenda.name ?? prenda.code}</p>
                    <p className="text-caption text-muted">
                      {prenda.status === 'sold' ? '🔴 Vendida' : '🟡 Reservada'} ·{' '}
                      {formatDateTime(prenda.fecha)}
                    </p>
                  </div>
                  <span className="tabular-nums">
                    {dinero(prenda.soldPriceCents ?? prenda.priceCents)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="h-10" />
    </main>
  );
}

function Dato({ valor, texto }: { valor: string; texto: string }) {
  return (
    <div className="rounded-[--radius-control] bg-bg px-2 py-2">
      <p className="font-semibold tabular-nums">{valor}</p>
      <p className="text-caption text-muted">{texto}</p>
    </div>
  );
}
