'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { formatMoney, formatShortDate } from '@percha/core';

import { useToast } from '@/components/Toast';
import { urlMediana } from '@/lib/fotos';
import { restaurarDePapelera } from '@/lib/data/mutations';
import { borrarDefinitivo, type PrendaEnPapelera } from '@/lib/data/settings';
import { createClient } from '@/lib/supabase/client';

export function PapeleraList({
  prendas,
  simbolo,
  esDueno,
}: {
  prendas: PrendaEnPapelera[];
  simbolo: string;
  esDueno: boolean;
}) {
  const router = useRouter();
  const { mostrar } = useToast();
  const [ocupada, setOcupada] = useState<string | null>(null);
  const [grande, setGrande] = useState<PrendaEnPapelera | null>(null);

  async function restaurar(prenda: PrendaEnPapelera) {
    setOcupada(prenda.id);
    const { error } = await restaurarDePapelera(createClient(), prenda.id);
    setOcupada(null);

    if (error) {
      mostrar('No se pudo restaurar');
      return;
    }
    mostrar(`${prenda.code} restaurada`);
    router.refresh();
  }

  async function borrar(prenda: PrendaEnPapelera) {
    // Este SÍ pide confirmación: es la única acción irreversible de la app.
    if (
      !confirm(
        `¿Borrar ${prenda.code} para siempre? Se pierden sus fotos y su historial. No se puede deshacer.`,
      )
    )
      return;

    setOcupada(prenda.id);
    const { error } = await borrarDefinitivo(createClient(), prenda.id);
    setOcupada(null);

    if (error) {
      mostrar('No se pudo borrar');
      return;
    }
    mostrar(`${prenda.code} borrada definitivamente`);
    router.refresh();
  }

  if (prendas.length === 0) {
    return (
      <section className="flex flex-col items-center gap-3 py-24 text-center">
        <div className="text-5xl" aria-hidden>
          🗑
        </div>
        <h2 className="text-title">Papelera vacía</h2>
        <p className="max-w-xs text-muted">
          Las prendas eliminadas se guardan aquí 30 días antes de poder borrarse del todo.
        </p>
      </section>
    );
  }

  const urlGrande = grande ? urlMediana(grande.thumbPath) : null;

  return (
    <>
      <ul className="space-y-2 pb-8">
        {prendas.map((prenda) => {
          const foto = urlMediana(prenda.thumbPath);
          const detalle = [prenda.marca, prenda.talla].filter(Boolean).join(' · ');
          return (
            <li
              key={prenda.id}
              className="flex items-center gap-3 rounded-[--radius-card] border border-line bg-surface p-3"
            >
              <button
                type="button"
                onClick={() => foto && setGrande(prenda)}
                disabled={!foto}
                aria-label={foto ? `Ver foto de ${prenda.code}` : `${prenda.code} sin foto`}
                className="tap h-20 w-16 shrink-0 overflow-hidden rounded-[--radius-control] bg-bg"
              >
                {foto ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={foto} alt="" loading="lazy" className="h-full w-full object-cover" />
                ) : (
                  <span className="flex h-full w-full items-center justify-center text-caption text-muted">
                    sin foto
                  </span>
                )}
              </button>

              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{prenda.name ?? prenda.code}</p>
                {detalle && <p className="truncate text-caption text-muted">{detalle}</p>}
                <p className="text-caption text-muted">
                  {prenda.name ? `${prenda.code} · ` : ''}
                  {formatMoney(prenda.priceCents, { symbol: simbolo })} · eliminada el{' '}
                  {formatShortDate(prenda.deletedAt)}
                </p>
              </div>

              <div className="flex shrink-0 flex-col items-end gap-1">
                <button
                  type="button"
                  onClick={() => void restaurar(prenda)}
                  disabled={ocupada === prenda.id}
                  className="tap rounded-[--radius-control] border border-line bg-bg px-3 py-2 text-label disabled:opacity-40"
                >
                  Restaurar
                </button>

                {esDueno && (
                  <button
                    type="button"
                    onClick={() => void borrar(prenda)}
                    disabled={ocupada === prenda.id}
                    aria-label={`Borrar ${prenda.code} definitivamente`}
                    className="tap px-2 py-1 text-caption text-status-sold disabled:opacity-40"
                  >
                    Borrar
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {grande && urlGrande && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Foto de ${grande.code}`}
          onClick={() => setGrande(null)}
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-4 bg-black/90 p-6"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={urlGrande}
            alt={`Foto de ${grande.code}`}
            className="max-h-[70vh] max-w-full rounded-[--radius-card] object-contain"
          />
          <p className="text-center text-white">
            {grande.code}
            {grande.marca ? ` · ${grande.marca}` : ''}
            {grande.talla ? ` · ${grande.talla}` : ''}
          </p>
          <div className="flex gap-3" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => {
                const p = grande;
                setGrande(null);
                void restaurar(p);
              }}
              disabled={ocupada === grande.id}
              className="tap rounded-[--radius-control] bg-white px-4 py-2 text-label text-black disabled:opacity-40"
            >
              Restaurar
            </button>
            <button
              type="button"
              onClick={() => setGrande(null)}
              className="tap rounded-[--radius-control] border border-white/60 px-4 py-2 text-label text-white"
            >
              Cerrar
            </button>
          </div>
        </div>
      )}
    </>
  );
}
