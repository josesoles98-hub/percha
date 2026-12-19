import { redirect } from 'next/navigation';

import { FotosDeModelo } from '@/components/FotosDeModelo';
import { ToastProvider } from '@/components/Toast';
import { getMembresia } from '@/lib/data/tienda-activa';
import { isSupabaseConfigured } from '@/lib/env';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/**
 * Fotos de modelo (18/12/2026): las prendas disponibles que todavía no
 * tienen foto con modelo, para ponérsela sin tener que buscarlas.
 * Pantalla completa, como «Poner precio, talla y marca».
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
      <FotosDeModelo storeId={membresia.storeId} inicial={prenda ?? null} />
    </ToastProvider>
  );
}
