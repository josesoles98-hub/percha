'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { useToast, vibrar } from '@/components/Toast';
import { marcarEnviados, type BoletaPorAvisar } from '@/lib/data/orders';
import { armarNotaBoletas } from '@/lib/shipping/aviso-boleta';
import { createClient } from '@/lib/supabase/client';

/**
 * Los pedidos que ya tienen boleta y faltan avisar. La dueña prefiere
 * mandar los avisos desde la app Notas (una lista con ☐ que va tachando),
 * así que esto no manda nada: copia la nota lista para pegar y, cuando ya
 * avisó, marca los pedidos como enviados de una vez.
 */
export function PorAvisar({ avisos }: { avisos: BoletaPorAvisar[] }) {
  const router = useRouter();
  const { mostrar } = useToast();
  const [elegidos, setElegidos] = useState<Set<string>>(() => new Set(avisos.map((a) => a.orderId)));
  const [copiado, setCopiado] = useState(false);
  const [marcando, setMarcando] = useState(false);

  const lista = avisos.filter((a) => elegidos.has(a.orderId));
  const tiendas = [...new Set(avisos.map((a) => a.tienda))];
  const sinBoleta = avisos.filter((a) => !a.boletaUrl).length;

  function alternar(orderId: string) {
    setElegidos((antes) => {
      const despues = new Set(antes);
      if (despues.has(orderId)) despues.delete(orderId);
      else despues.add(orderId);
      return despues;
    });
    setCopiado(false);
  }

  async function copiarParaNotas() {
    const { html, texto } = armarNotaBoletas(lista);
    try {
      // Con HTML, Notas conserva cada nombre como link al pegar.
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([texto], { type: 'text/plain' }),
        }),
      ]);
    } catch {
      try {
        await navigator.clipboard.writeText(texto);
      } catch {
        mostrar('No se pudo copiar');
        return;
      }
    }
    setCopiado(true);
    vibrar();
    mostrar('Copiado: abre Notas, crea una nota y pega');
  }

  async function marcar() {
    if (!window.confirm(`¿Ya les avisaste? Se marcarán ${lista.length} pedidos como enviados.`)) return;
    setMarcando(true);
    const { error } = await marcarEnviados(
      createClient(),
      lista.map((a) => a.orderId),
    );
    setMarcando(false);
    if (error) {
      mostrar(`No se pudo marcar: ${error}`);
      return;
    }
    vibrar();
    mostrar(`${lista.length} pedidos marcados como enviados 🚚`);
    router.refresh();
  }

  return (
    <div>
      {tiendas.map((tienda) => {
        const deLaTienda = avisos.filter((a) => a.tienda === tienda);
        return (
          <div key={tienda} className="mb-3">
            <p className="mb-1.5 text-label font-medium">
              {tienda} ({deLaTienda.length})
            </p>
            <ul className="divide-y divide-line rounded-[--radius-card] border border-line bg-surface">
              {deLaTienda.map((a) => (
                <li key={a.orderId}>
                  <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5">
                    <input
                      type="checkbox"
                      checked={elegidos.has(a.orderId)}
                      onChange={() => alternar(a.orderId)}
                      className="size-5 shrink-0 accent-[--color-accent]"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-label">{a.cliente}</span>
                      <span className="block truncate text-caption text-muted">
                        {a.orderCode}
                        {a.agencia ? ` · ${a.agencia}` : ''}
                        {a.boletaUrl ? '' : ' · ⚠️ sin PDF'}
                        {a.telefono ? '' : ' · ⚠️ sin celular'}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </div>
        );
      })}

      {sinBoleta > 0 && (
        <p className="mb-2 text-caption text-status-reserved">
          ⚠️ {sinBoleta} sin PDF: su mensaje irá solo con el código.
        </p>
      )}

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={lista.length === 0}
          onClick={() => void copiarParaNotas()}
          className="tap rounded-[--radius-control] bg-accent px-3 py-3 font-medium text-accent-ink disabled:opacity-50"
        >
          {copiado ? '✅ Copiado' : `📋 Copiar para Notas (${lista.length})`}
        </button>
        <button
          type="button"
          disabled={lista.length === 0 || marcando}
          onClick={() => void marcar()}
          className="tap rounded-[--radius-control] border border-line bg-surface px-3 py-3 font-medium disabled:opacity-50"
        >
          {marcando ? 'Marcando…' : `🚚 Ya avisé: marcar enviados`}
        </button>
      </div>
      <p className="mt-2 text-caption text-muted">
        1) Copia · 2) En Notas, nota nueva y pega · 3) Toca cada nombre y envía · 4) Vuelve y marca
        enviados.
      </p>
    </div>
  );
}
