import Link from 'next/link';
import { redirect } from 'next/navigation';

import { AgenteAjustes } from '@/components/agente/AgenteAjustes';
import { CEREBRO_INICIAL, HIGHLEVEL_AV_CLUB } from '@/lib/agente/cerebro-inicial';
import { CatalogoAjustes } from '@/components/agente/CatalogoAjustes';
import { aSlug, getAjustesAgente, getAjustesCatalogo, type AjustesAgente } from '@/lib/data/agente';
import { getMembresia } from '@/lib/data/tienda-activa';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export default async function AgenteAjustesPage() {
  const supabase = await createClient();
  const membresia = await getMembresia(supabase);
  if (!membresia) redirect('/bienvenida');
  if (membresia.role !== 'owner') redirect('/agente');

  const [guardados, catalogo] = await Promise.all([
    getAjustesAgente(supabase, membresia.storeId),
    getAjustesCatalogo(supabase, membresia.storeId),
  ]);
  const esAvClub = /vintage|av club/i.test(membresia.store.name);

  const iniciales: AjustesAgente = guardados ?? {
    enabled: false,
    cerebro: CEREBRO_INICIAL,
    model: 'claude-haiku-5-5',
    dailySummary: true,
    promoEnabled: false,
    promoDay: 10,
    promoMinSoles: 25,
    autoReply: false,
    redesActivo: false,
    redesAuto: false,
    ventasAuto: false,
    grupoVip: '',
    comentariosActivo: false,
    comentariosAuto: false,
    comentariosReglas: '',
    metaPageId: '',
    metaIgUserId: '',
    metaAdAccountId: '',
    ...(esAvClub
      ? HIGHLEVEL_AV_CLUB
      : { hlLocationId: '', hlPipelineId: '', hlStageReservo: '', hlStagePagoSaldo: '' }),
  };

  return (
    <main className="mx-auto max-w-3xl px-4 pt-safe pb-24">
      <header className="flex items-center gap-3 py-4">
        <Link href="/agente" className="tap text-label text-muted">
          ‹ Agente
        </Link>
        <h1 className="text-title">Ajustes del agente</h1>
      </header>

      <AgenteAjustes storeId={membresia.storeId} iniciales={iniciales} />

      <CatalogoAjustes
        storeId={membresia.storeId}
        iniciales={{ ...catalogo, slug: catalogo.slug || (esAvClub ? 'av-club' : aSlug(membresia.store.name)) }}
      />
    </main>
  );
}
