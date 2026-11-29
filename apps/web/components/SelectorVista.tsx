'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';

export type VistaInventario = 'tipos' | 'todo';

/** Cookie que recuerda cómo prefiere ver el inventario quien usa este dispositivo. */
export const COOKIE_VISTA = 'percha_vista';

/**
 * Cambia entre ver el inventario "Por tipo" (una fila por tipo de prenda) o
 * "Todo junto" (la cuadrícula corrida, de la más nueva a la más antigua).
 */
export function SelectorVista({ vista }: { vista: VistaInventario }) {
  const router = useRouter();
  const [pendiente, iniciar] = useTransition();

  function elegir(nueva: VistaInventario) {
    if (nueva === vista) return;
    document.cookie = `${COOKIE_VISTA}=${nueva}; path=/; max-age=31536000; samesite=lax`;
    iniciar(() => router.refresh());
  }

  const clase = (activa: boolean) =>
    `tap rounded-full px-3 text-caption transition-colors ${
      activa ? 'bg-ink font-medium text-bg' : 'text-muted'
    }`;

  return (
    <div
      role="group"
      aria-label="Cómo ver el inventario"
      className={`inline-flex shrink-0 rounded-full border border-line bg-surface p-0.5 ${pendiente ? 'opacity-60' : ''}`}
    >
      <button type="button" aria-pressed={vista === 'tipos'} onClick={() => elegir('tipos')} className={clase(vista === 'tipos')}>
        Por tipo
      </button>
      <button type="button" aria-pressed={vista === 'todo'} onClick={() => elegir('todo')} className={clase(vista === 'todo')}>
        Todo junto
      </button>
    </div>
  );
}
