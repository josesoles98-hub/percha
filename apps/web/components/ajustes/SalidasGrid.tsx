'use client';

import Link from 'next/link';
import { useState } from 'react';

import { urlMediana } from '@/lib/fotos';
import type { PrendaSalida } from '@/lib/data/salidas';

const ETIQUETA: Record<PrendaSalida['estado'], { texto: string; clase: string }> = {
  sold: { texto: 'Vendida', clase: 'bg-status-sold' },
  reserved: { texto: 'Separada', clase: 'bg-status-reserved' },
  available: { texto: 'Disponible', clase: 'bg-status-available' },
};

/** 'PR-000738' → '738', como en el inventario. */
const codigoCorto = (code: string) => code.replace(/^[A-Za-z]+-0*/, '');

const detalle = (p: PrendaSalida) =>
  [p.tipo && p.tipo.charAt(0).toUpperCase() + p.tipo.slice(1), p.marca, p.talla]
    .filter(Boolean)
    .join(' · ');

/**
 * Cuadrícula de fotos grandes para reconocer la prenda en el colgador.
 * Tocar una la abre en grande.
 */
export function SalidasGrid({ prendas }: { prendas: PrendaSalida[] }) {
  const [grande, setGrande] = useState<PrendaSalida | null>(null);

  if (prendas.length === 0) return null;

  const urlGrande = grande ? urlMediana(grande.thumbPath) : null;

  return (
    <>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
        {prendas.map((p) => {
          const foto = urlMediana(p.thumbPath);
          const etiqueta = ETIQUETA[p.estado];
          return (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => setGrande(p)}
                aria-label={`Ver ${p.code} en grande`}
                className="tap block w-full overflow-hidden rounded-[--radius-card] border border-line bg-surface text-left shadow-card"
              >
                <div className="relative aspect-3/4 bg-line">
                  {foto ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={foto}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className="size-full object-cover"
                    />
                  ) : (
                    <div className="flex size-full items-center justify-center text-3xl text-muted" aria-hidden>
                      👕
                    </div>
                  )}
                  <span
                    className={`absolute left-2 top-2 rounded-full px-2 py-0.5 text-caption font-semibold text-white ${etiqueta.clase}`}
                  >
                    {etiqueta.texto}
                  </span>
                </div>
                <div className="p-2.5">
                  <p className="text-lg font-semibold tabular-nums leading-tight">#{codigoCorto(p.code)}</p>
                  <p className="truncate text-caption text-muted">{detalle(p) || ' '}</p>
                </div>
              </button>
            </li>
          );
        })}
      </ul>

      {grande && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Foto de ${grande.code}`}
          onClick={() => setGrande(null)}
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-4 bg-black/90 p-6"
        >
          {urlGrande ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={urlGrande}
              alt={`Foto de ${grande.code}`}
              className="max-h-[70vh] max-w-full rounded-[--radius-card] object-contain"
            />
          ) : (
            <p className="text-white/70">Sin foto</p>
          )}
          <div className="text-center text-white">
            <p className="text-2xl font-semibold tabular-nums">#{codigoCorto(grande.code)}</p>
            <p className="text-label text-white/80">
              {[ETIQUETA[grande.estado].texto, detalle(grande)].filter(Boolean).join(' · ')}
            </p>
          </div>
          <div className="flex gap-3" onClick={(e) => e.stopPropagation()}>
            <Link
              href={`/prenda/${grande.code}`}
              className="tap rounded-[--radius-control] bg-white px-4 py-2 text-label text-black"
            >
              Ver prenda
            </Link>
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
