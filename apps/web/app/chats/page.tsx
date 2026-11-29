import { redirect } from 'next/navigation';

import { ChatsApp } from '@/components/chats/ChatsApp';
import { getMembresia, getUsuario } from '@/lib/data/tienda-activa';
import { isSupabaseConfigured } from '@/lib/env';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/** WhatsApp liviano: los chats de la tienda vía HighLevel, para responder rápido. */
export default async function ChatsPage() {
  if (!isSupabaseConfigured) redirect('/configurar');
  const supabase = await createClient();
  const user = await getUsuario(supabase);
  if (!user) redirect('/login?next=/chats');
  const membresia = await getMembresia(supabase);
  if (!membresia) redirect('/bienvenida');
  return <ChatsApp storeId={membresia.storeId} />;
}
