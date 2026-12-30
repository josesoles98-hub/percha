'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';

import { useToast, vibrar } from '@/components/Toast';
import { guardarEtiquetas, guardarNota, normalizarEtiqueta, sinRepetidas } from '@/lib/data/crm';
import { createClient } from '@/lib/supabase/client';

/** Sugerencias fijas para que marcar a un cliente sea un toque, no escribir. */
const SUGERIDAS = ['VIP', 'acumula', 'mayorista', 'talla S', 'talla M', 'talla L', 'talla XL', 'talla XXL'];

/**
 * Etiquetas y nota de un cliente. Se guardan al toque: sin botón "Guardar"
 * para las etiquetas, y la nota al salir del cuadro.
 */
export function FichaCrm({
  clienteId,
  etiquetasIniciales,
  notaInicial,
  usadas,
}: {
  clienteId: string;
  etiquetasIniciales: string[];
  notaInicial: string;
  /** Etiquetas que ya existen en la tienda, para proponerlas. */
  usadas: string[];
}) {
  const router = useRouter();
  const { mostrar } = useToast();
  const [etiquetas, setEtiquetas] = useState(etiquetasIniciales);
  const [nueva, setNueva] = useState('');
  const [nota, setNota] = useState(notaInicial);
  const [notaGuardada, setNotaGuardada] = useState(notaInicial);
  // Tocar «Guardar nota» también saca el foco del cuadro: sin esto se guardaría dos veces.
  const ultimaEnviada = useRef(notaInicial.trim());
  const [ocupado, setOcupado] = useState(false);

  async function cambiar(siguientes: string[], aviso: string) {
    const antes = etiquetas;
    setEtiquetas(siguientes);
    setOcupado(true);
    const { error } = await guardarEtiquetas(createClient(), clienteId, siguientes);
    setOcupado(false);
    if (error) {
      setEtiquetas(antes);
      mostrar('No se pudo guardar. Revisa tu conexión.');
      return;
    }
    vibrar();
    mostrar(aviso);
    router.refresh();
  }

  function agregar(texto: string) {
    const etiqueta = normalizarEtiqueta(texto);
    setNueva('');
    if (!etiqueta || tiene(etiqueta)) return;
    void cambiar([...etiquetas, etiqueta], `Etiqueta «${etiqueta}» puesta`);
  }

  async function guardarLaNota() {
    const texto = nota.trim();
    if (texto === ultimaEnviada.current) return;
    const anterior = ultimaEnviada.current;
    ultimaEnviada.current = texto;
    const { error } = await guardarNota(createClient(), clienteId, nota);
    if (error) {
      ultimaEnviada.current = anterior;
      mostrar('No se pudo guardar la nota.');
      return;
    }
    setNotaGuardada(nota);
    mostrar('Nota guardada');
  }

  const tiene = (e: string) => etiquetas.some((x) => x.toLowerCase() === e.toLowerCase());
  const porProponer = sinRepetidas([...usadas, ...SUGERIDAS]).filter((e) => !tiene(e));

  return (
    <section className="mt-4 rounded-[--radius-card] border border-line bg-surface p-4">
      <h2 className="text-caption font-medium uppercase tracking-wide text-muted">Etiquetas</h2>

      {etiquetas.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {etiquetas.map((e) => (
            <li key={e}>
              <button
                type="button"
                disabled={ocupado}
                onClick={() => cambiar(etiquetas.filter((x) => x !== e), `Etiqueta «${e}» quitada`)}
                aria-label={`Quitar etiqueta ${e}`}
                className="tap rounded-full bg-accent px-3 py-1.5 text-label font-medium text-accent-ink disabled:opacity-60"
              >
                🏷️ {e} <span aria-hidden>✕</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="-mx-4 mt-2 flex gap-1.5 overflow-x-auto px-4 pb-1">
        {porProponer.map((e) => (
          <button
            key={e}
            type="button"
            disabled={ocupado}
            onClick={() => agregar(e)}
            className="tap shrink-0 rounded-full border border-line px-3 py-1.5 text-label text-ink disabled:opacity-60"
          >
            + {e}
          </button>
        ))}
      </div>

      <form
        className="mt-2 flex gap-2"
        onSubmit={(ev) => {
          ev.preventDefault();
          agregar(nueva);
        }}
      >
        <input
          value={nueva}
          onChange={(ev) => setNueva(ev.target.value)}
          placeholder="Otra etiqueta…"
          aria-label="Etiqueta nueva"
          maxLength={30}
          enterKeyHint="done"
          className="tap min-w-0 flex-1 rounded-[--radius-control] border border-line bg-bg px-3 py-2 outline-none focus:border-accent"
        />
        <button
          type="submit"
          disabled={ocupado || !nueva.trim()}
          className="tap rounded-[--radius-control] bg-accent px-4 py-2 font-semibold text-accent-ink disabled:opacity-40"
        >
          Poner
        </button>
      </form>

      <h2 className="mt-5 text-caption font-medium uppercase tracking-wide text-muted">Nota</h2>
      <textarea
        value={nota}
        onChange={(ev) => setNota(ev.target.value)}
        onBlur={guardarLaNota}
        rows={3}
        placeholder="Lo que quieras recordar: qué le gusta, qué talla usa, cómo paga…"
        aria-label="Nota del cliente"
        className="mt-2 w-full rounded-[--radius-control] border border-line bg-bg px-3 py-2 outline-none focus:border-accent"
      />
      {nota.trim() !== notaGuardada.trim() && (
        <button
          type="button"
          onClick={guardarLaNota}
          className="tap mt-2 w-full rounded-[--radius-control] bg-accent px-4 py-2.5 font-semibold text-accent-ink"
        >
          Guardar nota
        </button>
      )}
    </section>
  );
}
