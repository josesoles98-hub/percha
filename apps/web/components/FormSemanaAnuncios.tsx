'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

import { createClient } from '@/lib/supabase/client';
import type { FilaSemana } from '@/lib/anuncios';
import { useToast } from './Toast';

/**
 * Los números de la semana que Percha no puede leer solo: gasto en Meta y
 * «Unirme» (del Administrador de anuncios) y cuántos participantes tienen
 * los grupos (de WhatsApp). Toma 1 minuto, una vez por semana.
 */
export function FormSemanaAnuncios({
  storeId,
  semana,
  etiquetaSemana,
  fila,
  anterior,
}: {
  storeId: string;
  semana: string;
  etiquetaSemana: string;
  fila: FilaSemana | null;
  anterior: FilaSemana | null;
}) {
  const router = useRouter();
  const { mostrar } = useToast();
  const n = (v: number | null | undefined) => (v == null ? '' : String(v));
  const [gasto, setGasto] = useState(fila?.gasto_meta_cents != null ? String(fila.gasto_meta_cents / 100) : '');
  const [unirme, setUnirme] = useState(n(fila?.unirme));
  const [grupo, setGrupo] = useState(n(fila?.miembros_grupo_anuncio));
  const [otros, setOtros] = useState(n(fila?.miembros_otros ?? anterior?.miembros_otros));
  const [guardando, setGuardando] = useState(false);

  const entero = (s: string) => {
    const v = Number(s.replace(/[^\d]/g, ''));
    return s.trim() === '' || !Number.isFinite(v) ? null : v;
  };

  async function guardar() {
    setGuardando(true);
    const gastoNum = gasto.trim() === '' ? null : Number(gasto.replace(',', '.'));
    const { error } = await createClient()
      .from('semana_anuncios')
      .upsert({
        store_id: storeId,
        semana,
        gasto_meta_cents: gastoNum != null && Number.isFinite(gastoNum) ? Math.round(gastoNum * 100) : null,
        unirme: entero(unirme),
        miembros_grupo_anuncio: entero(grupo),
        miembros_otros: entero(otros),
        updated_at: new Date().toISOString(),
      });
    setGuardando(false);
    if (error) {
      mostrar('No se pudo guardar. Intenta de nuevo.');
      return;
    }
    mostrar('Guardado ✅');
    router.refresh();
  }

  const campo = (
    id: string,
    etiqueta: string,
    ayuda: string,
    valor: string,
    set: (v: string) => void,
    prefijo?: string,
    antes?: number | null,
  ) => (
    <div className="flex items-center justify-between gap-3 border-b border-line py-2.5 last:border-0">
      <label htmlFor={id} className="min-w-0">
        <span className="block text-label font-medium">{etiqueta}</span>
        <span className="block text-caption text-muted">
          {ayuda}
          {antes != null && ` · semana pasada: ${antes.toLocaleString('es-PE')}`}
        </span>
      </label>
      <div className="flex shrink-0 items-center gap-1">
        {prefijo && <span className="text-label text-muted">{prefijo}</span>}
        <input
          id={id}
          inputMode="decimal"
          value={valor}
          onChange={(e) => set(e.target.value)}
          className="tap w-24 rounded-[--radius-control] border border-line bg-surface px-3 py-2 text-right font-semibold outline-none focus:border-accent"
        />
      </div>
    </div>
  );

  return (
    <div className="rounded-[--radius-card] border border-line bg-surface p-4">
      <p className="text-label font-semibold">Tus números de la semana · {etiquetaSemana}</p>
      <p className="mt-0.5 text-caption text-muted">1 minuto, una vez por semana.</p>
      <div className="mt-2">
        {campo('gasto', 'Gasto en Meta', 'Administrador de anuncios → Importe gastado', gasto, setGasto, 'S/')}
        {campo('unirme', 'Tocaron «Unirme»', 'Administrador de anuncios → Resultados', unirme, setUnirme, undefined, anterior?.unirme)}
        {campo('grupo', 'Participantes del grupo del anuncio', 'WhatsApp → info del grupo', grupo, setGrupo, undefined, anterior?.miembros_grupo_anuncio)}
        {campo('otros', 'Participantes de los otros grupos (sumados)', 'Cambia poco: revísalo de vez en cuando', otros, setOtros, undefined, anterior?.miembros_otros)}
      </div>
      <button
        type="button"
        onClick={() => void guardar()}
        disabled={guardando}
        className="tap mt-3 w-full rounded-[--radius-control] bg-accent px-4 py-3 font-semibold text-accent-ink disabled:opacity-40"
      >
        {guardando ? 'Guardando…' : 'Guardar'}
      </button>
    </div>
  );
}
