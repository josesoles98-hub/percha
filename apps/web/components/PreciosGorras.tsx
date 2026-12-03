'use client';

import { useState } from 'react';
import Link from 'next/link';

import { actualizarPrenda, crearMarca } from '@/lib/data/mutations';
import { createClient } from '@/lib/supabase/client';

export type GorraFila = {
  id: string;
  code: string;
  marca: string | null;
  descripcion: string | null;
  precioCents: number;
  reservada: boolean;
  foto: string | null;
};

const RAPIDOS = [40, 50, 60, 70, 80, 90];

/**
 * Lista de gorras con su foto de adelante y un campo de precio. Se guarda al
 * tocar un precio rápido o «Guardar». Primero salen las que no tienen precio.
 */
export function PreciosGorras({
  gorras,
  simbolo,
  storeId,
  marcas,
}: {
  gorras: GorraFila[];
  simbolo: string;
  storeId: string;
  marcas: string[];
}) {
  const [filtro, setFiltro] = useState<'sin' | 'todas'>('sin');
  const [precios, setPrecios] = useState<Record<string, number>>(
    Object.fromEntries(gorras.map((g) => [g.id, g.precioCents])),
  );
  const sinPrecio = gorras.filter((g) => !precios[g.id]).length;
  const lista = filtro === 'sin' ? gorras.filter((g) => !g.precioCents) : gorras;

  return (
    <>
      <div className="mt-3 grid grid-cols-2 rounded-full border border-line bg-surface p-1 text-label">
        {(
          [
            ['sin', `Sin precio (${sinPrecio})`],
            ['todas', `Todas (${gorras.length})`],
          ] as const
        ).map(([v, t]) => (
          <button
            key={v}
            type="button"
            onClick={() => setFiltro(v)}
            className={`tap rounded-full py-1.5 ${filtro === v ? 'bg-ink font-semibold text-bg' : ''}`}
          >
            {t}
          </button>
        ))}
      </div>

      {lista.length === 0 && <p className="mt-8 text-center text-muted">Todas las gorras ya tienen precio 🙌</p>}

      <datalist id="marcas-gorras">
        {marcas.map((m) => (
          <option key={m} value={m} />
        ))}
      </datalist>

      <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {lista.map((g) => (
          <Tarjeta
            key={g.id}
            gorra={g}
            simbolo={simbolo}
            storeId={storeId}
            precioCents={precios[g.id] ?? 0}
            alGuardar={(c) => setPrecios((p) => ({ ...p, [g.id]: c }))}
          />
        ))}
      </ul>
    </>
  );
}

function Tarjeta({
  gorra: g,
  simbolo,
  storeId,
  precioCents,
  alGuardar,
}: {
  gorra: GorraFila;
  simbolo: string;
  storeId: string;
  precioCents: number;
  alGuardar: (cents: number) => void;
}) {
  const [texto, setTexto] = useState(precioCents ? String(precioCents / 100) : '');
  const [marca, setMarca] = useState(g.marca ?? '');
  const [marcaGuardada, setMarcaGuardada] = useState(g.marca ?? '');
  const [estado, setEstado] = useState<'quieto' | 'guardando' | 'ok' | 'error'>('quieto');

  /** Guarda el precio (si hay uno válido) y la marca (si cambió). */
  async function guardar(soles: number) {
    const supabase = createClient();
    const hayPrecio = Number.isFinite(soles) && soles > 0;
    const nuevaMarca = marca.trim();
    const cambiaMarca = nuevaMarca !== '' && nuevaMarca !== marcaGuardada;
    if (!hayPrecio && !cambiaMarca) return;
    setEstado('guardando');

    const cambios: { priceCents?: number; brandId?: string } = {};
    if (hayPrecio) {
      cambios.priceCents = Math.round(soles * 100);
      setTexto(String(soles));
    }
    if (cambiaMarca) {
      const { data: m, error: errMarca } = await crearMarca(supabase, storeId, nuevaMarca);
      if (errMarca || !m) {
        setEstado('error');
        return;
      }
      cambios.brandId = m.id;
      setMarca(m.name);
    }
    const { error } = await actualizarPrenda(supabase, g.id, cambios);
    if (error) {
      setEstado('error');
      return;
    }
    if (cambios.priceCents) alGuardar(cambios.priceCents);
    if (cambiaMarca) setMarcaGuardada(nuevaMarca);
    setEstado('ok');
  }

  return (
    <li className="overflow-hidden rounded-[--radius-card] border border-line bg-surface">
      <Link href={`/prenda/${g.code}`} className="block aspect-[3/4] bg-line/40">
        {g.foto && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={g.foto} alt="" loading="lazy" className="h-full w-full object-cover" />
        )}
      </Link>
      <div className="p-2.5">
        <p className="truncate text-label font-semibold">
          {g.code.replace('PR-000', '')}
        </p>
        {g.reservada && <p className="text-caption text-status-reserved">Reservada</p>}
        <input
          list="marcas-gorras"
          value={marca}
          onChange={(e) => {
            setMarca(e.target.value);
            setEstado('quieto');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void guardar(Number(texto.replace(',', '.')));
          }}
          placeholder="Marca"
          aria-label={`Marca de ${g.code}`}
          className="tap mt-1.5 w-full rounded-[--radius-control] border border-line bg-bg px-2 py-1.5 text-label outline-none focus:border-accent"
        />
        <div className="mt-2 flex items-center gap-1.5">
          <span className="text-label text-muted">{simbolo}</span>
          <input
            inputMode="decimal"
            value={texto}
            onChange={(e) => {
              setTexto(e.target.value);
              setEstado('quieto');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void guardar(Number(texto.replace(',', '.')));
            }}
            placeholder="0"
            aria-label={`Precio de ${g.code}`}
            className="tap w-full min-w-0 rounded-[--radius-control] border border-line bg-bg px-2 py-1.5 text-right font-semibold outline-none focus:border-accent"
          />
          <button
            type="button"
            onClick={() => void guardar(Number(texto.replace(',', '.')))}
            disabled={estado === 'guardando' || (!texto.trim() && marca.trim() === marcaGuardada)}
            className="tap shrink-0 rounded-[--radius-control] bg-accent px-2.5 py-1.5 text-label font-semibold text-accent-ink disabled:opacity-40"
          >
            {estado === 'guardando' ? '…' : estado === 'ok' ? '✓' : 'Guardar'}
          </button>
        </div>
        <div className="mt-2 flex flex-wrap gap-1">
          {RAPIDOS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => void guardar(s)}
              className={`tap rounded-full border px-2 py-0.5 text-caption ${
                precioCents === s * 100 ? 'border-accent bg-accent text-accent-ink' : 'border-line'
              }`}
            >
              {s}
            </button>
          ))}
        </div>
        {estado === 'ok' && <p className="mt-1 text-caption text-[#16a34a]">Guardado</p>}
        {estado === 'error' && <p className="mt-1 text-caption text-status-sold">No se guardó, intenta otra vez</p>}
      </div>
    </li>
  );
}
