'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { buildWhatsAppUrl, formatDateTime, formatMoney, type StoreSettings } from '@percha/core';

import { useToast, vibrar } from '@/components/Toast';
import {
  borrarPedido,
  cambiarEstadoPedido,
  linkCompletarPedido,
  type EstadoPedido,
  type Pedido,
} from '@/lib/data/orders';
import { mensajeBoleta } from '@/lib/shipping/aviso-boleta';
import { createClient } from '@/lib/supabase/client';

const ETIQUETA: Record<EstadoPedido, string> = {
  draft: '📝 Borrador',
  confirmed: '✅ Confirmado',
  packed: '📦 Empacado',
  shipped: '🚚 Enviado',
  delivered: '🏠 Entregado',
  cancelled: '✖️ Cancelado',
};

const SIGUIENTES: Record<EstadoPedido, EstadoPedido[]> = {
  draft: ['confirmed', 'cancelled'],
  confirmed: ['shipped', 'cancelled'],
  packed: ['shipped', 'cancelled'],
  // 'confirmed' desde 'shipped' es para deshacer un envío marcado por error;
  // el trigger de prendas no hace nada en ese cambio, así que no descuadra nada.
  shipped: ['delivered', 'confirmed'],
  delivered: [],
  cancelled: ['draft'],
};

export function FichaPedido({
  pedido,
  store,
  fotosCliente,
  boletaUrl,
  claveRecojo,
  saldoPorCobrar = null,
  faltaDecidirSaldo = false,
}: {
  pedido: Pedido;
  store: StoreSettings;
  fotosCliente: string[];
  boletaUrl: string | null;
  /** Clave de 4 dígitos que Shalom le pide al destinatario para recoger. */
  claveRecojo: string | null;
  /** Contra entrega sin pagar: el aviso va con el saldo y sin la clave. */
  saldoPorCobrar?: number | null;
  faltaDecidirSaldo?: boolean;
}) {
  const router = useRouter();
  const { mostrar } = useToast();
  const [ocupado, setOcupado] = useState(false);

  const simbolo = store.currencySymbol;
  const dinero = (cents: number) => formatMoney(cents, { symbol: simbolo });

  const faltanDatosEnvio =
    !pedido.customer?.docNumber || !pedido.customer?.phone || !pedido.envio?.destinyAgencyId;

  async function copiarLink() {
    try {
      await navigator.clipboard.writeText(linkCompletarPedido(pedido.id));
      mostrar('Link copiado');
    } catch {
      mostrar('No se pudo copiar');
    }
  }

  function enviarLinkPorWhatsApp() {
    const lineas = [
      `Hola ${pedido.customerName.split(' ')[0] ?? ''} 👋`,
      '',
      `Para enviarte tu pedido ${pedido.code} necesito unos datos tuyos.`,
      'Complétalos acá (toma un minuto):',
      linkCompletarPedido(pedido.id),
      '',
      `— ${store.name}`,
    ];
    window.open(buildWhatsAppUrl(lineas.join('\n'), pedido.customer?.phone ?? undefined), '_blank', 'noopener');
  }

  /**
   * Para el cliente que registró mal su pedido (sin foto, o con fotos que no
   * sirven para identificar las prendas). Lleva el mismo link de "completar"
   * porque ahí puede corregir sus datos y subir las fotos que faltan.
   */
  function avisarRegistroIncompleto() {
    const lineas = [
      `Hola ${pedido.customerName.split(' ')[0] ?? ''} 👋`,
      '',
      `Tu pedido ${pedido.code} quedó pendiente porque el registro no se completó correctamente.`,
      '',
      'Por favor revisa tus datos y asegúrate de subir las fotos de todas las prendas, para que podamos identificarlas y preparar tu pedido 🙏',
      '',
      'Puedes corregirlo aquí (toma un minuto):',
      linkCompletarPedido(pedido.id),
      '',
      `— ${store.name}`,
    ];
    window.open(buildWhatsAppUrl(lineas.join('\n'), pedido.customer?.phone ?? undefined), '_blank', 'noopener');
  }

  async function cambiar(estado: EstadoPedido) {
    if (estado === 'cancelled' && !confirm('¿Cancelar el pedido? Las prendas vuelven al inventario.')) {
      return;
    }

    setOcupado(true);
    const { error } = await cambiarEstadoPedido(createClient(), pedido.id, estado);
    setOcupado(false);

    if (error) {
      mostrar('No se pudo cambiar el estado');
      return;
    }

    vibrar();
    mostrar(ETIQUETA[estado]);
    router.refresh();
  }

  async function borrar() {
    if (!confirm(`¿Borrar el pedido ${pedido.code}? Esto no se puede deshacer.`)) return;

    setOcupado(true);
    const { error } = await borrarPedido(createClient(), pedido.id);
    setOcupado(false);

    if (error) {
      mostrar('No se pudo borrar');
      return;
    }

    vibrar();
    mostrar('Pedido borrado');
    router.push('/pedidos');
    router.refresh();
  }

  /**
   * Aviso al cliente. El mensaje se arma con lo que ya sabemos del envío,
   * para no tener que escribirlo a mano cada vez.
   */
  function avisarPorWhatsApp() {
    const mensaje = mensajeBoleta({
      nombre: pedido.customerName.split(' ')[0] ?? '',
      tienda: store.name,
      boletaUrl,
      codigo: pedido.envio?.trackingCode ?? null,
      clave: claveRecojo,
      saldoCents: saldoPorCobrar,
    });

    const url = buildWhatsAppUrl(mensaje, pedido.customer?.phone ?? undefined);
    window.open(url, '_blank', 'noopener');
  }

  return (
    <div className="mx-auto max-w-2xl px-4 pb-8 pt-safe">
      <header className="flex items-center gap-3 py-3">
        <button onClick={() => router.back()} className="tap text-label text-muted">
          ‹ Atrás
        </button>
      </header>

      <div className="flex items-baseline justify-between gap-3">
        <h1 className="text-title">{pedido.code}</h1>
        <p className="text-display tabular-nums">{dinero(pedido.totalCents)}</p>
      </div>
      <p className="mt-1 text-label text-muted">
        {ETIQUETA[pedido.status]} · {formatDateTime(pedido.createdAt)}
      </p>

      {pedido.notes && (
        <p className="mt-3 rounded-[--radius-card] border-2 border-amber-400 bg-amber-50 px-3 py-2 text-label font-semibold text-ink">
          {pedido.notes}
        </p>
      )}

      {/* ── Cliente ─────────────────────────────────────────────────── */}
      <section className="mt-6 rounded-[--radius-card] border border-line bg-surface p-4">
        <h2 className="text-caption font-medium uppercase tracking-wide text-muted">Cliente</h2>
        <p className="mt-1 font-medium">{pedido.customerName}</p>
        <p className="text-label text-muted">
          {pedido.customer?.docType} {pedido.customer?.docNumber ?? '— sin documento'}
        </p>
        {pedido.customer?.phone && (
          <p className="text-label text-muted">{pedido.customer.phone}</p>
        )}
      </section>

      {/* ── Link para que el cliente complete sus datos ────────────────── */}
      {pedido.status !== 'cancelled' && (
        <section className="mt-4 rounded-[--radius-card] border border-line bg-surface p-4">
          <h2 className="text-caption font-medium uppercase tracking-wide text-muted">
            Link para el cliente
          </h2>

          {pedido.customerDataSubmittedAt && (
            <p className="mt-1 text-label">
              ✅ El cliente completó sus datos el {formatDateTime(pedido.customerDataSubmittedAt)}
            </p>
          )}

          {fotosCliente.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {fotosCliente.map((url) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={url}
                  src={url}
                  alt="Foto de referencia del cliente"
                  className="aspect-[3/4] w-20 rounded-[--radius-card] object-cover"
                />
              ))}
            </div>
          )}

          <p className="mt-1 text-label text-muted">
            {faltanDatosEnvio
              ? 'Mándale este link para que ponga su documento, teléfono y agencia.'
              : 'Mándale este link si necesita cambiar algún dato o agregar una foto.'}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void copiarLink()}
              className="tap inline-flex rounded-[--radius-control] border border-line bg-bg px-4 py-2.5 text-label"
            >
              🔗 Copiar link
            </button>
            <button
              type="button"
              onClick={enviarLinkPorWhatsApp}
              className="tap inline-flex rounded-[--radius-control] border border-line bg-bg px-4 py-2.5 text-label"
            >
              📤 Enviar por WhatsApp
            </button>
          </div>

          <button
            type="button"
            onClick={avisarRegistroIncompleto}
            className="tap mt-3 w-full rounded-[--radius-control] border border-status-reserved/40 bg-status-reserved/10 px-4 py-3 text-left text-label font-medium"
          >
            ⚠️ Registro incompleto: avisarle por WhatsApp
            <span className="mt-0.5 block text-caption font-normal text-muted">
              Le pide que revise sus datos y suba las fotos de todas sus prendas.
            </span>
          </button>
        </section>
      )}

      {/* ── Prendas ─────────────────────────────────────────────────── */}
      <section className="mt-4">
        <h2 className="mb-2 text-caption font-medium uppercase tracking-wide text-muted">
          Prendas ({pedido.items.length})
        </h2>
        <ul className="divide-y divide-line overflow-hidden rounded-[--radius-card] border border-line bg-surface">
          {pedido.items.map((linea) => (
            <li key={linea.itemId}>
              <Link href={`/prenda/${linea.code}`} className="flex items-center gap-3 px-4 py-3">
                <span className="min-w-0 flex-1 truncate">{linea.name ?? linea.code}</span>
                <span className="tabular-nums">{dinero(linea.priceCents)}</span>
                <span className="text-muted" aria-hidden>
                  ›
                </span>
              </Link>
            </li>
          ))}
        </ul>

        {pedido.shippingCents > 0 && (
          <p className="mt-2 flex justify-between text-label">
            <span className="text-muted">Envío</span>
            <span className="tabular-nums">{dinero(pedido.shippingCents)}</span>
          </p>
        )}
        {pedido.paidCents > 0 && (
          <p className="mt-1 flex justify-between text-label">
            <span className="text-muted">Adelanto</span>
            <span className="tabular-nums">{dinero(pedido.paidCents)}</span>
          </p>
        )}
      </section>

      {/* ── Envío ───────────────────────────────────────────────────── */}
      {pedido.envio && (
        <section className="mt-4 rounded-[--radius-card] border border-line bg-surface p-4">
          <h2 className="text-caption font-medium uppercase tracking-wide text-muted">Envío</h2>
          <p className="mt-1">
            {pedido.envio.originAgencyName} → <strong>{pedido.envio.destinyAgencyName}</strong>
          </p>
          <p className="text-label text-muted">
            {pedido.envio.packageType} · {pedido.envio.packagesCount}{' '}
            {pedido.envio.packagesCount === 1 ? 'bulto' : 'bultos'}
          </p>
          <p className="mt-1 text-label">
            {pedido.envio.status === 'pending' && '⏳ Pendiente de registrar en Shalom'}
            {pedido.envio.status === 'exported' && '📄 En un archivo generado, falta subirlo'}
            {pedido.envio.status === 'registered' && '✅ Registrado en Shalom'}
            {pedido.envio.status === 'in_transit' && '🚚 En tránsito'}
            {pedido.envio.status === 'delivered' && '🏠 Entregado'}
          </p>
          {pedido.envio.trackingCode && (
            <p className="mt-1 text-label">Código: {pedido.envio.trackingCode}</p>
          )}
          {pedido.envio.trackingCode && !boletaUrl && (
            <p className="mt-1 text-caption text-muted">
              No hay PDF de la boleta guardado: súbelo de nuevo desde Envíos.
            </p>
          )}

          <div className="mt-3 flex flex-wrap gap-2">
            {boletaUrl && (
              <a
                href={boletaUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="tap inline-flex rounded-[--radius-control] border border-line bg-bg px-4 py-2.5 text-label"
              >
                📄 Ver boleta (PDF)
              </a>
            )}
            <Link
              href={`/pedidos/${pedido.code}/rotulo`}
              className="tap inline-flex rounded-[--radius-control] border border-line bg-bg px-4 py-2.5 text-label"
            >
              🏷️ Imprimir rótulo
            </Link>
            {pedido.envio.status === 'pending' && (
              <Link
                href="/envios"
                className="tap inline-flex rounded-[--radius-control] border border-line bg-bg px-4 py-2.5 text-label"
              >
                Ir a envíos
              </Link>
            )}
          </div>
        </section>
      )}

      {/* ── Acciones ────────────────────────────────────────────────── */}
      <section className="mt-6 space-y-2">
        {SIGUIENTES[pedido.status].map((estado) => (
          <button
            key={estado}
            type="button"
            onClick={() => void cambiar(estado)}
            disabled={ocupado}
            className={`tap w-full rounded-[--radius-control] px-4 py-3 font-medium disabled:opacity-40 ${
              estado === 'cancelled'
                ? 'border border-line bg-surface text-status-sold'
                : estado === 'confirmed' && pedido.status === 'shipped'
                  ? 'border border-line bg-surface'
                  : 'bg-accent text-accent-ink'
            }`}
          >
            {estado === 'confirmed' &&
              (pedido.status === 'shipped'
                ? '↩️ Se marcó enviado por error: volver a confirmado'
                : 'Confirmar pedido (marca las prendas vendidas)')}
            {estado === 'shipped' && 'Marcar como enviado'}
            {estado === 'delivered' && 'Marcar como entregado'}
            {estado === 'cancelled' && 'Cancelar pedido'}
            {estado === 'draft' && 'Reabrir pedido'}
          </button>
        ))}

        {(saldoPorCobrar !== null || faltaDecidirSaldo) && pedido.status !== 'cancelled' && (
          <Link
            href="/contra-entrega"
            className="tap block w-full rounded-[--radius-control] border border-status-reserved/40 bg-status-reserved/10 px-4 py-3 text-label font-medium"
          >
            {saldoPorCobrar !== null
              ? `💵 Contra entrega: debe ${dinero(saldoPorCobrar)}. El aviso va sin la clave ›`
              : '❓ Falta decir si debe saldo. Mientras tanto, el aviso va sin la clave ›'}
          </Link>
        )}

        {pedido.customer?.phone && pedido.status !== 'cancelled' && (
          <button
            type="button"
            onClick={avisarPorWhatsApp}
            className="tap w-full rounded-[--radius-control] border border-line bg-surface px-4 py-3 font-medium"
          >
            📤 Avisar al cliente por WhatsApp
          </button>
        )}

        {(pedido.status === 'draft' || pedido.status === 'cancelled') && (
          <button
            type="button"
            onClick={() => void borrar()}
            disabled={ocupado}
            className="tap w-full rounded-[--radius-control] border border-line bg-surface px-4 py-3 font-medium text-status-sold disabled:opacity-40"
          >
            🗑 Borrar pedido
          </button>
        )}
      </section>
    </div>
  );
}
