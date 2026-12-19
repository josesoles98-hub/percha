'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { formatMoney, type ItemStatus } from '@percha/core';

import { urlMediana } from '@/lib/fotos';
import type { PrendaConFoto } from '@/lib/data/prendas-con-foto';
import { createClient } from '@/lib/supabase/client';

const ETIQUETA: Record<ItemStatus, { texto: string; clase: string }> = {
  sold: { texto: 'Vendida', clase: 'bg-status-sold' },
  reserved: { texto: 'Separada', clase: 'bg-status-reserved' },
  available: { texto: 'Disponible', clase: 'bg-status-available' },
  hidden: { texto: 'Oculta', clase: 'bg-status-hidden' },
};

/** 'PR-000738' → '738', como en el inventario. */
const codigoCorto = (code: string) => code.replace(/^[A-Za-z]+-0*/, '');

const detalle = (p: PrendaConFoto) =>
  [p.tipo && p.tipo.charAt(0).toUpperCase() + p.tipo.slice(1), p.marca, p.talla]
    .filter(Boolean)
    .join(' · ');

/**
 * Cuadrícula de fotos grandes para reconocer la prenda en el colgador.
 * Tocar una la abre en grande.
 */
export function PrendasConFotoGrid({
  prendas,
  simbolo,
  conPrecio = false,
}: {
  prendas: PrendaConFoto[];
  simbolo: string;
  /** Muestra el precio (o «Sin precio») junto al código. */
  conPrecio?: boolean;
}) {
  const [grande, setGrande] = useState<PrendaConFoto | null>(null);
  // Foto normal (1280 px) de la prenda abierta. La mediana (540 px) se ve
  // borrosa a pantalla completa: se muestra solo mientras carga la buena.
  const [nitida, setNitida] = useState<{ id: string; url: string } | null>(null);

  useEffect(() => {
    if (!grande?.fotoPath) return;
    let vigente = true;
    void createClient()
      .storage.from('item-photos')
      .createSignedUrl(grande.fotoPath, 3600)
      .then(({ data }) => {
        if (vigente && data?.signedUrl) setNitida({ id: grande.id, url: data.signedUrl });
      });
    return () => {
      vigente = false;
    };
  }, [grande]);

  if (prendas.length === 0) return null;

  const urlGrande = grande
    ? (nitida?.id === grande.id ? nitida.url : null) ?? urlMediana(grande.thumbPath)
    : null;
  const precio = (p: PrendaConFoto) =>
    p.priceCents > 0 ? formatMoney(p.priceCents, { symbol: simbolo }) : null;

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
                  <p className="flex items-baseline justify-between gap-2">
                    <span className="text-lg font-semibold tabular-nums leading-tight">
                      #{codigoCorto(p.code)}
                    </span>
                    {conPrecio &&
                      (precio(p) ? (
                        <span className="font-semibold tabular-nums">{precio(p)}</span>
                      ) : (
                        <span className="rounded-full bg-status-reserved/15 px-2 py-0.5 text-caption font-medium text-ink">
                          Sin precio
                        </span>
                      ))}
                  </p>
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
            <p className="text-2xl font-semibold tabular-nums">
              #{codigoCorto(grande.code)}
              {conPrecio && precio(grande) ? ` · ${precio(grande)}` : ''}
            </p>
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
