'use client';

import { useEffect, useState } from 'react';
import { buildWhatsAppUrl } from '@percha/core';

import { urlMediana } from '@/lib/fotos';
import type { GorraDelPremio } from '@/lib/registrar';

const HORAS = 48;
const VISIBLES = 6;

const dinero = (cents: number) => (cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2));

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
 * Premio al terminar el registro: gorras elegidas por la dueña a precio
 * especial, para sumar al mismo paquete. Al tocar «¡Quiero mi gorra!» se abre
 * WhatsApp con la gorra elegida; la dueña la separa a mano.
 */
export function PremioGorra({
  gorras,
  nombre,
  codigo,
  whatsappNumber,
}: {
  gorras: GorraDelPremio[];
  nombre: string;
  codigo: string;
  whatsappNumber: string | null;
}) {
  const [elegida, setElegida] = useState<string | null>(null);
  const [verTodas, setVerTodas] = useState(false);
  const [pedirEleccion, setPedirEleccion] = useState(false);
  const [vence] = useState(() => Date.now() + HORAS * 3600 * 1000);
  const [ahora, setAhora] = useState(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setAhora(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  if (gorras.length === 0 || !whatsappNumber) return null;

  const premio = gorras[0]!.premioCents;
  const simbolo = gorras[0]!.simbolo;
  const marcas = marcasDe(gorras);
  const lista = verTodas ? gorras : gorras.slice(0, VISIBLES);

  const resta = Math.max(0, vence - ahora);
  const hh = String(Math.floor(resta / 3600000)).padStart(2, '0');
  const mm = String(Math.floor((resta % 3600000) / 60000)).padStart(2, '0');
  const ss = String(Math.floor((resta % 60000) / 1000)).padStart(2, '0');

  function quiero() {
    const g = gorras.find((x) => x.id === elegida);
    if (!g) {
      setPedirEleccion(true);
      return;
    }
    const texto =
      `¡Hola! Soy ${nombre}, registré mi pedido ${codigo} y quiero mi gorra de premio 🎁: ` +
      `${g.code}${g.marca ? ` (${g.marca})` : ''} a ${simbolo}${dinero(g.premioCents)}. ` +
      '¿Me la separas para mi mismo paquete?';
    window.open(buildWhatsAppUrl(texto, whatsappNumber!), '_blank', 'noopener');
  }

  return (
    <div className="relative mt-6 w-full overflow-hidden rounded-[18px] bg-gradient-to-br from-[#111] to-[#2b2b2b] p-4 text-center text-white">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_85%_0%,#f5c54255_0,transparent_55%)]"
      />
      <div className="relative">
        <span className="inline-block rounded-full bg-[#f5c542] px-3 py-1 text-[11px] font-black tracking-wider text-[#111]">
          🎁 PREMIO POR TU COMPRA
        </span>
        <p className="mt-2 text-[20px] font-bold leading-tight">
          ¡Desbloqueaste una gorra {marcas ? `${marcas} ` : ''}original a {simbolo}
          {dinero(premio)}!
        </p>
        <p className="mt-1 text-[13px] text-[#cfd2da]">
          Elige una y va <strong className="text-white">en tu mismo paquete, sin pagar envío extra</strong>.
        </p>

        <ul className="mt-3 grid grid-cols-3 gap-2">
          {lista.map((g) => {
            const marcada = elegida === g.id;
            const foto = urlMediana(g.thumbPath);
            return (
              <li key={g.id}>
                <button
                  type="button"
                  onClick={() => {
                    setElegida(g.id);
                    setPedirEleccion(false);
                  }}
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
          <span>
            ⏳ Vence en {hh}:{mm}:{ss}
          </span>
        </div>

        {pedirEleccion && <p className="mt-2 text-[13px] font-semibold text-[#f5c542]">👆 Primero toca la gorra que quieres</p>}

        <button
          type="button"
          onClick={quiero}
          className="tap mt-2.5 w-full rounded-[12px] bg-[#f5c542] px-4 py-3 text-[15px] font-black text-[#111]"
        >
          🧢 ¡QUIERO MI GORRA!
        </button>
        <p className="mt-2 text-[10px] text-[#9aa0ad]">1 por cliente · válido {HORAS} h o hasta agotar stock</p>
      </div>
    </div>
  );
}
