import { redirect } from 'next/navigation';

import { InstagramPanel } from '@/components/InstagramPanel';
import { ToastProvider } from '@/components/Toast';
import { getMembresia } from '@/lib/data/tienda-activa';
import { isSupabaseConfigured } from '@/lib/env';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/**
 * Instagram (26/12/2026): las fotos «montón de marcas» de cada semana (la IA
 * acomoda 12 prendas en el estilo círculo o cuadrícula y el dueño aprueba) y
 * la cola que publica sola las prendas con foto de modelo.
 * Pantalla completa, como «Falta foto de modelo».
 */
export default async function InstagramPage() {
  if (!isSupabaseConfigured) redirect('/configurar');

  const supabase = await createClient();
  const membresia = await getMembresia(supabase);
  if (!membresia) redirect('/bienvenida');

  return (
    <ToastProvider>
      <InstagramPanel storeId={membresia.storeId} />
    </ToastProvider>
  );
}
