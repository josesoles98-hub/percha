import Link from 'next/link';
import { redirect } from 'next/navigation';

import { getMembresia } from '@/lib/data/tienda-activa';
import { createClient } from '@/lib/supabase/server';
import { temaDeTienda } from '@/lib/temas';

export const dynamic = 'force-dynamic';

/**
 * «Más»: lo que no cabe en la barra de cinco pestañas.
 *
 * Alertas y Ajustes se agrupan aquí para que las tres pestañas del trabajo
 * diario —inventario, pedidos y envíos— tengan sitio propio.
 */
export default async function MasPage() {
  const supabase = await createClient();
  const membresia = await getMembresia(supabase);
  if (!membresia) redirect('/bienvenida');

  const { count: sinLeer } = await supabase
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .eq('store_id', membresia.storeId)
    .is('read_at', null);

  return (
    <main className="mx-auto max-w-3xl px-4 pt-safe">
      <header className="py-4">
        <h1 className="text-title">Más</h1>
      </header>

      <div className="divide-y divide-line overflow-hidden rounded-[--radius-card] border border-line bg-surface">
        <Fila href="/tiendas" icono="🏪" etiqueta="Mis tiendas" valor={membresia.store.name} />
        <Fila
          href="/alertas"
          icono="🔔"
          etiqueta="Alertas"
          valor={sinLeer ? `${sinLeer} sin leer` : undefined}
        />
        <Fila href="/reservas" icono="📲" etiqueta="Reservas por pagar (recordar)" />
        <Fila href="/vencidas" icono="⏰" etiqueta="Reservas vencidas (¿pagó?)" />
        <Fila href="/registro" icono="🏷️" etiqueta="Registro (subir fotos con sticker)" />
        {temaDeTienda(membresia.storeId) === 'visera' ? (
          <Fila href="/agente/practica" icono="🤖" etiqueta="Bot de mensajes (modo prueba)" />
        ) : (
          <Fila href="/agente" icono="🤖" etiqueta="Agente IA (WhatsApp)" />
        )}
        {membresia.role === 'owner' && <Fila href="/ganancias" icono="💰" etiqueta="Ganancias" />}
        {membresia.role === 'owner' && <Fila href="/anuncios" icono="📣" etiqueta="Anuncios vs ventas" />}
        {membresia.role === 'owner' && (
          <Fila href="/agente-anuncios" icono="📊" etiqueta="Agente de anuncios (informe diario)" />
        )}
        {membresia.role === 'owner' && (
          <Fila href="/contenido" icono="🎬" etiqueta="Oficina de contenido (videos, memes, carruseles)" />
        )}
        <Fila href="/clientes" icono="👥" etiqueta="Clientes" />
        <Fila href="/carga-rapida" icono="📦" etiqueta="Carga rápida (varias prendas)" />
        <Fila href="/pendientes" icono="🏷️" etiqueta="Poner precio, talla y marca" />
        <Fila href="/modelos" icono="📸" etiqueta="Falta foto de modelo" />
        <Fila href="/instagram" icono="📷" etiqueta="Instagram (fotos montón y publicar solo)" />
        <Fila href="/gorras" icono="🧢" etiqueta="Gorras (poner precio)" />
        <Fila href="/gorras/premio" icono="🎁" etiqueta="Premio del registro (gorras)" />
        <Fila href="/publicar" icono="📣" etiqueta="Publicar" />
        {temaDeTienda(membresia.storeId) === 'visera' && (
          <Fila href="/contra-entrega" icono="💵" etiqueta="Contra entrega (cobrar y dar clave)" />
        )}
        {membresia.role === 'owner' && temaDeTienda(membresia.storeId) === 'visera' && (
          <Fila href="/canal" icono="📢" etiqueta="Canal de WhatsApp (aprobar posts)" />
        )}
        <Fila href="/ajustes" icono="⚙" etiqueta="Ajustes" />
      </div>

      <p className="mt-6 px-1 text-caption text-muted">{membresia.store.name}</p>
    </main>
  );
}

function Fila({
  href,
  icono,
  etiqueta,
  valor,
}: {
  href: string;
  icono: string;
  etiqueta: string;
  valor?: string;
}) {
  return (
    <Link href={href} className="tap flex items-center gap-3 px-4 py-3.5">
      <span aria-hidden>{icono}</span>
      <span className="flex-1">{etiqueta}</span>
      {valor && <span className="text-label text-muted">{valor}</span>}
      <span className="text-muted" aria-hidden>
        ›
      </span>
    </Link>
  );
}
