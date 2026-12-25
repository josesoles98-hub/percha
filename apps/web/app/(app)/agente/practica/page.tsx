import Link from 'next/link';
import { redirect } from 'next/navigation';

import { BotVisera } from '@/components/agente/BotVisera';
import { getMembresia } from '@/lib/data/tienda-activa';
import { createClient } from '@/lib/supabase/server';
import { temaDeTienda } from '@/lib/temas';

export const dynamic = 'force-dynamic';

/** Bot de mensajes de La Visera en modo prueba: no está conectado a ningún WhatsApp. */
export default async function PracticaPage() {
  const supabase = await createClient();
  const membresia = await getMembresia(supabase);
  if (!membresia) redirect('/bienvenida');

  return (
    <main className="mx-auto max-w-3xl px-4 pt-safe pb-24">
      <header className="py-4">
        <Link href="/mas" className="tap text-label text-muted">
          ‹ Más
        </Link>
      </header>
      <h1 className="text-title">🤖 Bot de mensajes</h1>
      {temaDeTienda(membresia.storeId) === 'visera' ? (
        <BotVisera storeId={membresia.storeId} esDueno={membresia.role === 'owner'} />
      ) : (
        <p className="mt-2 text-muted">Esta prueba es solo de La Visera. Cambia de tienda arriba para verla.</p>
      )}
    </main>
  );
}
