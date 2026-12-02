import Link from 'next/link';
import { redirect } from 'next/navigation';
import { formatMoney } from '@percha/core';

import { BotonYaPago } from '@/components/BotonYaPago';
import { getMembresia } from '@/lib/data/tienda-activa';
import {
  agruparPorPersona,
  fechaCorta,
  linkRecordatorio,
  mensajeRecordatorio,
  type FilaReserva,
} from '@/lib/recordatorios';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/**
 * Reservas por pagar: una fila por persona con sus prendas separadas, lo que
 * falta pagar y un botón «Recordar» que abre WhatsApp con el aviso ya escrito, y «Ya me pagó»
 * para marcar sus prendas como vendidas.
 * Se manda desde el celular de la dueña (wa.me), así llega aunque la persona
 * no haya escrito en las últimas 24 h.
 */
export default async function ReservasPage() {
  const supabase = await createClient();
  const membresia = await getMembresia(supabase);
  if (!membresia) redirect('/bienvenida');

  const { storeId, store } = membresia;
  const simbolo = store.currencySymbol;

  const { data } = await supabase
    .from('items_view')
    .select(
      'id, code, ai_tipo, brand_name, size_label, price_cents, reserved_for_name, reserved_for_phone, reserved_deposit_cents, reserve_expires_at',
    )
    .eq('store_id', storeId)
    .eq('status', 'reserved');

  const personas = agruparPorPersona((data ?? []) as FilaReserva[]);
  const totalFalta = personas.reduce((s, p) => s + p.faltaCents, 0);

  return (
    <main className="mx-auto max-w-3xl px-4 pt-safe pb-24">
      <header className="flex items-center gap-3 py-4">
        <Link href="/mas" className="tap text-label text-muted">
          ‹ Más
        </Link>
      </header>
      <h1 className="text-title">Reservas por pagar</h1>
      <p className="mt-1 text-label text-muted">
        {personas.length} {personas.length === 1 ? 'persona' : 'personas'} · falta cobrar{' '}
        {formatMoney(totalFalta, { symbol: simbolo })}
      </p>

      {personas.length === 0 && (
        <p className="mt-8 text-center text-muted">No hay prendas reservadas.</p>
      )}

      <ul className="mt-4 space-y-3">
        {personas.map((p) => {
          const texto = mensajeRecordatorio(p, store.name, simbolo, store.timezone);
          const link = linkRecordatorio(p, texto);
          return (
            <li key={p.clave} className="rounded-[--radius-card] border border-line bg-surface p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-semibold">{p.nombre}</p>
                  <p className="text-caption text-muted">
                    {p.telefono ?? 'Sin teléfono'}
                    {p.vence && (
                      <>
                        {' · '}
                        <span className={p.vencida ? 'text-status-sold' : undefined}>
                          {p.vencida ? 'venció' : 'vence'} el {fechaCorta(p.vence, store.timezone)}
                        </span>
                      </>
                    )}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="font-semibold">{formatMoney(p.faltaCents, { symbol: simbolo })}</p>
                  <p className="text-caption text-muted">falta pagar</p>
                </div>
              </div>

              <ul className="mt-2 space-y-0.5 text-label">
                {p.prendas.map((x) => (
                  <li key={x.code}>
                    <Link href={`/prenda/${x.code}`} className="tap underline-offset-4 hover:underline">
                      {x.code}
                    </Link>{' '}
                    <span className="text-muted">
                      · {formatMoney(x.price_cents ?? 0, { symbol: simbolo })}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-1 text-caption text-muted">
                Total {formatMoney(p.totalCents, { symbol: simbolo })} · separó con{' '}
                {formatMoney(p.separoCents, { symbol: simbolo })}
              </p>

              {link ? (
                <a
                  href={link}
                  target="_blank"
                  rel="noreferrer"
                  className="tap mt-3 block rounded-[--radius-control] bg-accent px-3 py-2.5 text-center text-label font-medium text-accent-ink"
                >
                  📲 Recordar por WhatsApp
                </a>
              ) : (
                <p className="mt-3 rounded-[--radius-control] border border-dashed border-line px-3 py-2 text-center text-caption text-muted">
                  Sin teléfono: agrégalo en la prenda para poder recordarle
                </p>
              )}
              <BotonYaPago nombre={p.nombre} prendas={p.prendas} />
            </li>
          );
        })}
      </ul>
    </main>
  );
}
