'use client';

import { useState } from 'react';

import { urlMediana } from '@/lib/fotos';
import type { GorraDelPremio } from '@/lib/registrar';

const VISIBLES = 6;

export const dinero = (cents: number) => (cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2));

function marcasDe(gorras: GorraDelPremio[]): string | null {
  const conocidas = new Set<string>();
  for (const g of gorras) {
    const m = (g.marca ?? '').toLowerCase();
    if (m.includes('nike') || m.includes('jordan')) conocidas.add('Nike');
    else if (m.includes('adidas')) conocidas.add('Adidas');
    else return null;
  }
  return [...conocidas].sort((a, b) => b.localeCompare(a)).join(' o ') || null;
}

/**
 * Premio del registro, dentro del formulario y justo antes de «Registrar mi
 * pedido»: gorras elegidas por la dueña a precio especial. Es opcional; si el
 * cliente elige una, va en la nota del pedido y en su aviso por WhatsApp.
 * (Antes salía después de registrar, pero el cliente se iba a WhatsApp con el
 * aviso y muchos ya no volvían a verlo.)
 */
export function PremioGorra({
  gorras,
  elegida,
  onElegir,
}: {
  gorras: GorraDelPremio[];
  elegida: string | null;
  onElegir: (id: string | null) => void;
}) {
  const [verTodas, setVerTodas] = useState(false);

  if (gorras.length === 0) return null;

  const premio = gorras[0]!.premioCents;
  const simbolo = gorras[0]!.simbolo;
  const marcas = marcasDe(gorras);
  // La elegida siempre a la vista, aunque esté más abajo en la lista.
  const lista = verTodas
    ? gorras
    : [...gorras.slice(0, VISIBLES), ...gorras.slice(VISIBLES).filter((g) => g.id === elegida)];
  const gorra = gorras.find((g) => g.id === elegida) ?? null;

  return (
    <div className="relative w-full overflow-hidden rounded-[18px] bg-gradient-to-br from-[#111] to-[#2b2b2b] p-4 text-center text-white">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_85%_0%,#f5c54255_0,transparent_55%)]"
      />
      <div className="relative">
        <span className="inline-block rounded-full bg-[#f5c542] px-3 py-1 text-[11px] font-black tracking-wider text-[#111]">
          🎁 PREMIO POR TU COMPRA
        </span>
        <p className="mt-2 text-[20px] font-bold leading-tight">
          Agrega una gorra {marcas ? `${marcas} ` : ''}original a solo {simbolo}
          {dinero(premio)}
        </p>
        <p className="mt-1 text-[13px] text-[#cfd2da]">
          Va <strong className="text-white">en tu mismo paquete, sin pagar envío extra</strong>. Es opcional: si no
          quieres, sigue nomás.
        </p>

        <ul className="mt-3 grid grid-cols-3 gap-2">
          {lista.map((g) => {
            const marcada = elegida === g.id;
            const foto = urlMediana(g.thumbPath);
            return (
              <li key={g.id}>
                <button
                  type="button"
                  onClick={() => onElegir(marcada ? null : g.id)}
                  aria-pressed={marcada}
                  aria-label={`Gorra ${g.marca ?? ''} ${g.code}`}
                  className={`tap relative block w-full overflow-hidden rounded-[10px] bg-white text-[#111] ${
                    marcada ? 'outline outline-[3px] outline-[#f5c542]' : ''
                  }`}
                >
                  <div className="aspect-square bg-[#eee]">
                    {foto && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={foto} alt="" loading="lazy" className="h-full w-full object-cover" />
                    )}
                  </div>
                  {marcada && (
                    <span className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-[#f5c542] text-[12px] font-black">
                      ✓
                    </span>
                  )}
                  <div className="px-0.5 pb-1.5 pt-1 text-[11px] leading-tight">
                    {g.precioNormalCents > g.premioCents && (
                      <s className="block text-[10px] text-[#9aa0ad]">
                        {simbolo}
                        {dinero(g.precioNormalCents)}
                      </s>
                    )}
                    <strong className="block text-[13px] text-[#15803d]">
                      {simbolo}
                      {dinero(g.premioCents)}
                    </strong>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>

        {gorras.length > VISIBLES && !verTodas && (
          <button
            type="button"
            onClick={() => setVerTodas(true)}
            className="tap mt-2 text-[13px] font-semibold text-[#f5c542] underline"
          >
            Ver las {gorras.length} gorras
          </button>
        )}

        <div className="mt-3 flex justify-between text-[12px] font-bold text-[#f5c542]">
          <span>🔥 {gorras.length === 1 ? 'Queda 1' : `Quedan ${gorras.length}`}</span>
          <span>⏳ Solo al registrar tu pedido</span>
        </div>

        {gorra ? (
          <div className="mt-3 flex items-center gap-2 rounded-[12px] bg-[#f5c542] px-3 py-2.5 text-left text-[14px] font-bold leading-snug text-[#111]">
            <span className="flex-1">
              ✅ Agregaste la gorra {gorra.code.replace('PR-000', '#')}
              {gorra.marca ? ` (${gorra.marca})` : ''} a {simbolo}
              {dinero(gorra.premioCents)}
            </span>
            <button
              type="button"
              onClick={() => onElegir(null)}
              className="tap shrink-0 rounded-full border border-[#111]/30 px-2.5 py-1 text-[12px] font-semibold"
            >
              Quitar
            </button>
          </div>
        ) : (
          <p className="mt-3 text-[13px] font-semibold text-white">👆 Toca la gorra que quieras agregar</p>
        )}
        <p className="mt-2 text-[10px] text-[#9aa0ad]">1 por cliente · hasta agotar stock</p>
      </div>
    </div>
  );
}
