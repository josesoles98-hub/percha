import { redirect } from 'next/navigation';

import { FotosModeloTabs } from '@/components/FotosModeloTabs';
import { ToastProvider } from '@/components/Toast';
import { getMembresia } from '@/lib/data/tienda-activa';
import { isSupabaseConfigured } from '@/lib/env';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/**
 * Fotos de modelo (18/12/2026): las prendas disponibles que todavía no
 * tienen foto con modelo, para ponérsela sin tener que buscarlas.
 * Pantalla completa, como «Poner precio, talla y marca».
 * 26/12: se elige cuáles hace la IA en masa y cuáles a mano.
 * `?prenda=PR-000983` abre directo esa prenda (botón en la ficha).
 */
export default async function ModelosPage({
  searchParams,
}: {
  searchParams: Promise<{ prenda?: string }>;
}) {
  if (!isSupabaseConfigured) redirect('/configurar');

  const supabase = await createClient();
  const membresia = await getMembresia(supabase);
  if (!membresia) redirect('/bienvenida');

  const { prenda } = await searchParams;

  return (
    <ToastProvider>
      <FotosModeloTabs storeId={membresia.storeId} inicial={prenda ?? null} />
    </ToastProvider>
  );
}
