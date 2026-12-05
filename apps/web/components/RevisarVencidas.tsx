'use client';

import { useState } from 'react';
import Link from 'next/link';

import { cambiarEstado } from '@/lib/data/mutations';
import { createClient } from '@/lib/supabase/client';
import { useToast, vibrar } from './Toast';

export type PorRevisar = {
  id: string;
  code: string;
  descripcion: string;
  precio: string;
  foto: string | null;
  quien: string | null;
  telefono: string | null;
  vencio: string;
  grupo: 'vencida' | 'liberada';
};

type Decision = 'vendida' | 'disponible';

/**
 * Lista de reservas vencidas: la dueña decide una por una si pagó (vendida)
 * o si vuelve a estar disponible. Nada vuelve solo al catálogo.
 */
export function RevisarVencidas({ prendas }: { prendas: PorRevisar[] }) {
  const [hechas, setHechas] = useState<Record<string, Decision>>({});
  const { mostrar } = useToast();

  async function decidir(p: PorRevisar, d: Decision) {
    const supabase = createClient();
    let error: string | null = null;
    if (d === 'vendida') {
      ({ error } = await cambiarEstado(supabase, p.id, 'sold'));
    } else if (p.grupo === 'vencida') {
      ({ error } = await cambiarEstado(supabase, p.id, 'available'));
    }
    if (!error && d === 'disponible') {
      const r = await supabase
        .from('items')
        .update({ reserva_revisada_at: new Date().toISOString() })
        .eq('id', p.id);
      error = r.error?.message ?? null;
    }
    if (error) {
      mostrar('No se pudo guardar. Intenta de nuevo.');
      return;
    }
    vibrar();
    setHechas((h) => ({ ...h, [p.id]: d }));
  }

  const pendientes = prendas.filter((p) => !hechas[p.id]).length;

  return (
    <>
      <p className="mt-1 text-label text-muted">
        {pendientes === 0 ? 'Todo revisado 🙌' : `${pendientes} por revisar`}
      </p>
      <ul className="mt-4 space-y-3">
        {prendas.map((p) => {
          const hecha = hechas[p.id];
          return (
            <li
              key={p.id}
              className={`flex gap-3 rounded-[--radius-card] border p-3 ${
                hecha ? 'border-line bg-bg opacity-60' : 'border-line bg-surface'
              }`}
            >
              <Link href={`/prenda/${p.code}`} className="block w-24 shrink-0">
                {p.foto ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.foto} alt="" loading="lazy" className="aspect-[3/4] w-full rounded-[--radius-control] object-cover" />
                ) : (
                  <div className="aspect-[3/4] w-full rounded-[--radius-control] bg-line/40" />
                )}
              </Link>
              <div className="min-w-0 flex-1">
                <p className="text-label font-semibold">
                  {p.code} · {p.precio}
                </p>
                <p className="truncate text-caption text-muted">{p.descripcion}</p>
                <p className="mt-1 text-caption">
                  👤 {p.quien ?? 'Sin nombre'}
                  {p.telefono && <span className="text-muted"> · {p.telefono}</span>}
                </p>
                <p className="text-caption text-muted">
                  {p.grupo === 'vencida' ? `Venció el ${p.vencio} · fuera del catálogo` : `Volvió sola al catálogo el ${p.vencio}`}
                </p>

                {hecha ? (
                  <p className="mt-2 text-label font-semibold">
                    {hecha === 'vendida' ? '✅ Marcada vendida' : '🔓 Queda disponible'}
                  </p>
                ) : (
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => void decidir(p, 'vendida')}
                      className="tap rounded-[--radius-control] bg-ink px-2 py-2 text-label font-semibold text-bg"
                    >
                      ✅ Pagó
                    </button>
                    <button
                      type="button"
                      onClick={() => void decidir(p, 'disponible')}
                      className="tap rounded-[--radius-control] border border-line px-2 py-2 text-label"
                    >
                      🔓 Disponible
                    </button>
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
