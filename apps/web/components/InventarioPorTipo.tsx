import Link from 'next/link';
import type { Item } from '@percha/core';

import { ItemCard } from './ItemCard';

export interface SeccionDeTipo {
  tipo: string;
  etiqueta: string;
  total: number;
  disponibles: number;
  porCompletar: number;
  items: Item[];
}

/**
 * Inventario ordenado por tipo de prenda.
 *
 * Una fila por tipo (poleras, polos, shorts…) con sus prendas más nuevas y
 * el conteo: se ve todo el inventario de un vistazo y con un toque se abre
 * el tipo completo. Es la vista de entrada cuando no hay búsqueda ni filtros.
 */
export function InventarioPorTipo({
  secciones,
  urls,
  simbolo,
}: {
  secciones: SeccionDeTipo[];
  urls: Record<string, string>;
  simbolo: string;
}) {
  return (
    <div className="space-y-7 pb-24">
      {secciones.map((seccion) => {
        const enlace = `/?tipo=${seccion.tipo}`;
        const resto = seccion.total - seccion.items.length;
        return (
          <section key={seccion.tipo} aria-label={seccion.etiqueta}>
            <header className="mb-2 flex items-end justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-title">
                  {seccion.etiqueta}{' '}
                  <span className="text-label font-normal tabular-nums text-muted">{seccion.total}</span>
                </h2>
                <p className="text-caption text-muted">
                  {seccion.disponibles} {seccion.disponibles === 1 ? 'disponible' : 'disponibles'}
                  {seccion.porCompletar > 0 && (
                    <>
                      {' · '}
                      <Link href={`${enlace}&faltan=1`} className="underline underline-offset-2">
                        {seccion.porCompletar} sin precio o talla
                      </Link>
                    </>
                  )}
                </p>
              </div>
              <Link href={enlace} className="tap shrink-0 text-label font-medium text-accent">
                Ver todas ›
              </Link>
            </header>

            <ul className="sin-barra -mx-4 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 pb-2">
              {seccion.items.map((item) => (
                <li key={item.id} className="w-[42%] shrink-0 snap-start sm:w-44">
                  <ItemCard item={item} simbolo={simbolo} fotoUrl={urls[item.id] ?? null} />
                </li>
              ))}
              {resto > 0 && (
                <li className="w-[42%] shrink-0 snap-start sm:w-44">
                  <Link
                    href={enlace}
                    className="flex h-full min-h-40 flex-col items-center justify-center gap-1 rounded-[--radius-card] border border-dashed border-line bg-surface px-3 text-center"
                  >
                    <span className="text-title tabular-nums">+{resto}</span>
                    <span className="text-caption text-muted">Ver todas</span>
                  </Link>
                </li>
              )}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
