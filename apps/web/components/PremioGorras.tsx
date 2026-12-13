'use client';

import { useState } from 'react';

import { createClient } from '@/lib/supabase/client';

export type GorraPremio = {
  id: string;
  code: string;
  marca: string | null;
  descripcion: string | null;
  precioCents: number;
  enPremio: boolean;
  foto: string | null;
};

type Filtro = 'todas' | 'elegidas' | 'nike' | 'adidas';

const soles = (cents: number) => (cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2));

const sinTildes = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/**
 * Elegir las gorras del premio del registro: se toca la gorra y queda
 * marcada (se guarda al instante). Arriba, el precio especial.
 */
export function PremioGorras({
  gorras,
  storeId,
  simbolo,
  precioInicialCents,
}: {
  gorras: GorraPremio[];
  storeId: string;
  simbolo: string;
  precioInicialCents: number;
}) {
  const [elegidas, setElegidas] = useState<Set<string>>(
    () => new Set(gorras.filter((g) => g.enPremio).map((g) => g.id)),
  );
  const [guardando, setGuardando] = useState<Set<string>>(new Set());
  const [errorId, setErrorId] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<Filtro>(() => (gorras.some((g) => g.enPremio) ? 'elegidas' : 'todas'));

  const [precioCents, setPrecioCents] = useState(precioInicialCents);
  const [textoPrecio, setTextoPrecio] = useState(soles(precioInicialCents));
  const [estadoPrecio, setEstadoPrecio] = useState<'quieto' | 'guardando' | 'ok' | 'error'>('quieto');

  const deMarca = (g: GorraPremio, m: string) => sinTildes(`${g.marca ?? ''} ${g.descripcion ?? ''}`).includes(m);
  const lista = gorras.filter((g) =>
    filtro === 'elegidas'
      ? elegidas.has(g.id)
      : filtro === 'nike'
        ? deMarca(g, 'nike') || deMarca(g, 'jordan')
        : filtro === 'adidas'
          ? deMarca(g, 'adidas')
          : true,
  );

  async function alternar(g: GorraPremio) {
    if (guardando.has(g.id)) return;
    const nuevo = !elegidas.has(g.id);
    setErrorId(null);
    setElegidas((s) => {
      const n = new Set(s);
      if (nuevo) n.add(g.id);
      else n.delete(g.id);
      return n;
    });
    setGuardando((s) => new Set(s).add(g.id));
    const { error } = await createClient().from('items').update({ en_premio: nuevo }).eq('id', g.id);
    setGuardando((s) => {
      const n = new Set(s);
      n.delete(g.id);
      return n;
    });
    if (error) {
      // No se guardó: vuelve a como estaba.
      setElegidas((s) => {
        const n = new Set(s);
        if (nuevo) n.delete(g.id);
        else n.add(g.id);
        return n;
      });
      setErrorId(g.id);
    }
  }

  async function guardarPrecio() {
    const valor = Number(textoPrecio.replace(',', '.'));
    if (!Number.isFinite(valor) || valor <= 0) {
      setEstadoPrecio('error');
      return;
    }
    const cents = Math.round(valor * 100);
    setEstadoPrecio('guardando');
    const { error } = await createClient().from('stores').update({ premio_precio_cents: cents }).eq('id', storeId);
    if (error) {
      setEstadoPrecio('error');
      return;
    }
    setPrecioCents(cents);
    setTextoPrecio(soles(cents));
    setEstadoPrecio('ok');
  }

  const cuantas = elegidas.size;

  return (
    <>
      <div className="mt-4 rounded-[--radius-card] border-2 border-amber-400 bg-amber-50 p-4">
        <p className="text-label font-bold text-ink">
          {cuantas === 0
            ? 'Todavía no elegiste gorras: el premio no le aparece a nadie.'
            : `✅ ${cuantas} ${cuantas === 1 ? 'gorra elegida' : 'gorras elegidas'} — el premio está activo.`}
        </p>
        <div className="mt-3 flex items-center gap-2">
          <label htmlFor="precio-premio" className="text-label text-ink">
            Precio del premio
          </label>
          <span className="ml-auto text-label text-muted">{simbolo}</span>
          <input
            id="precio-premio"
            inputMode="decimal"
            value={textoPrecio}
            onChange={(e) => {
              setTextoPrecio(e.target.value);
              setEstadoPrecio('quieto');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void guardarPrecio();
            }}
            className="tap w-24 rounded-[--radius-control] border border-line bg-surface px-2 py-1.5 text-right font-semibold outline-none focus:border-accent"
          />
          <button
            type="button"
            onClick={() => void guardarPrecio()}
            disabled={estadoPrecio === 'guardando' || textoPrecio === soles(precioCents)}
            className="tap rounded-[--radius-control] bg-accent px-3 py-1.5 text-label font-semibold text-accent-ink disabled:opacity-40"
          >
            {estadoPrecio === 'guardando' ? '…' : estadoPrecio === 'ok' ? '✓' : 'Guardar'}
          </button>
        </div>
        {estadoPrecio === 'error' && (
          <p className="mt-1 text-caption text-status-sold">No se guardó el precio, revisa el número.</p>
        )}
        <p className="mt-2 text-caption text-muted">
          Toca una gorra para meterla o sacarla del premio. Se guarda al instante.
        </p>
      </div>

      <div className="mt-4 flex gap-1.5 overflow-x-auto text-label">
        {(
          [
            ['elegidas', `🎁 Elegidas (${cuantas})`],
            ['todas', `Todas (${gorras.length})`],
            ['nike', 'Nike'],
            ['adidas', 'Adidas'],
          ] as const
        ).map(([v, t]) => (
          <button
            key={v}
            type="button"
            onClick={() => setFiltro(v)}
            className={`tap shrink-0 rounded-full border px-3 py-1.5 ${
              filtro === v ? 'border-ink bg-ink font-semibold text-bg' : 'border-line bg-surface'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {lista.length === 0 && (
        <p className="mt-8 text-center text-muted">
          {filtro === 'elegidas' ? 'Todavía no elegiste ninguna. Toca «Todas» y marca las que quieras.' : 'No hay gorras aquí.'}
        </p>
      )}

      <ul className="mt-4 grid grid-cols-3 gap-2.5 sm:grid-cols-4">
        {lista.map((g) => {
          const marcada = elegidas.has(g.id);
          const sinDescuento = g.precioCents > 0 && g.precioCents <= precioCents;
          return (
            <li key={g.id}>
              <button
                type="button"
                onClick={() => void alternar(g)}
                aria-pressed={marcada}
                className={`tap relative block w-full overflow-hidden rounded-[--radius-card] border-2 bg-surface text-left ${
                  marcada ? 'border-amber-400 ring-2 ring-amber-300' : 'border-line'
                }`}
              >
                <div className="aspect-square bg-line/40">
                  {g.foto && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={g.foto} alt="" loading="lazy" className="h-full w-full object-cover" />
                  )}
                </div>
                {marcada && (
                  <span className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-amber-400 text-label font-black text-ink shadow">
                    ✓
                  </span>
                )}
                <div className="p-2">
                  <p className="truncate text-caption font-semibold">
                    {g.code.replace('PR-000', '#')} · {g.marca ?? 'Sin marca'}
                  </p>
                  <p className="text-caption text-muted">
                    {g.precioCents ? `${simbolo}${(g.precioCents / 100).toFixed(0)}` : 'Sin precio'}
                    {sinDescuento && ' · no es descuento'}
                  </p>
                  {errorId === g.id && <p className="text-caption text-status-sold">No se guardó</p>}
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}
