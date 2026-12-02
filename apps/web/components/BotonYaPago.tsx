'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

import { cambiarEstado } from '@/lib/data/mutations';
import { createClient } from '@/lib/supabase/client';
import { useToast, vibrar } from './Toast';

type PrendaReservada = {
  id: string;
  code: string;
  reserved_for_name: string | null;
  reserved_for_phone: string | null;
  reserved_deposit_cents: number | null;
};

/**
 * «Ya me pagó»: marca como vendidas todas las prendas reservadas de una
 * persona. Pide confirmación antes y deja «Deshacer» en el aviso, que las
 * vuelve a reservar con el mismo nombre, teléfono y adelanto.
 */
export function BotonYaPago({ nombre, prendas }: { nombre: string; prendas: PrendaReservada[] }) {
  const router = useRouter();
  const { mostrar } = useToast();
  const [guardando, setGuardando] = useState(false);

  async function marcarPagado() {
    const lista = prendas.map((p) => p.code).join(', ');
    if (!confirm(`¿${nombre} ya pagó?\n\nSe marcan como vendidas: ${lista}`)) return;

    setGuardando(true);
    const supabase = createClient();
    const errores = (
      await Promise.all(prendas.map((p) => cambiarEstado(supabase, p.id, 'sold')))
    ).filter((r) => r.error);
    setGuardando(false);

    if (errores.length) {
      mostrar('No se pudo marcar como pagado');
      router.refresh();
      return;
    }

    vibrar();
    mostrar(
      prendas.length === 1 ? `${prendas[0]!.code} vendida` : `${prendas.length} prendas vendidas`,
      async () => {
        await Promise.all(
          prendas.map((p) =>
            cambiarEstado(supabase, p.id, 'reserved', {
              reservedForName: p.reserved_for_name ?? undefined,
              reservedForPhone: p.reserved_for_phone ?? undefined,
              reservedDepositCents: p.reserved_deposit_cents,
            }),
          ),
        );
        router.refresh();
      },
    );
    router.refresh();
  }

  return (
    <button
      type="button"
      onClick={marcarPagado}
      disabled={guardando}
      className="tap mt-2 block w-full rounded-[--radius-control] border border-line bg-bg px-3 py-2.5 text-center text-label font-medium disabled:opacity-50"
    >
      {guardando ? 'Guardando…' : '✅ Ya me pagó'}
    </button>
  );
}
