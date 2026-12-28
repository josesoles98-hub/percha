import { redirect } from 'next/navigation';

import { MenuMas, type AccesoMas, type PendienteMas } from '@/components/MenuMas';
import { getMembresia } from '@/lib/data/tienda-activa';
import { createClient } from '@/lib/supabase/server';
import { temaDeTienda } from '@/lib/temas';

export const dynamic = 'force-dynamic';

/** Mismos filtros que «Poner precio, talla y marca» (PendientesForm). */
const FALTA_ALGO = 'price_cents.eq.0,size_id.is.null,brand_id.is.null';
const SIN_GORRAS = 'ai_desc.is.null,and(ai_desc.not.ilike.*gorra*,ai_desc.not.ilike.*jockey*)';

/**
 * «Más»: lo que no cabe en la barra de cinco pestañas.
 *
 * Desde el 28/12/2026 va en botones grandes por color, con buscador, lo
 * pendiente de hoy arriba y lo que más se usa en este teléfono (MenuMas).
 */
export default async function MasPage() {
  const supabase = await createClient();
  const membresia = await getMembresia(supabase);
  if (!membresia) redirect('/bienvenida');

  const { storeId, role, store } = membresia;
  const esVisera = temaDeTienda(storeId) === 'visera';
  const esDueno = role === 'owner';

  const [alertas, porPagar, vencidas, precioTalla, sinModelo] = await Promise.all([
    supabase
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('store_id', storeId)
      .is('read_at', null),
    supabase
      .from('items')
      .select('id', { count: 'exact', head: true })
      .eq('store_id', storeId)
      .eq('status', 'reserved')
      .is('deleted_at', null),
    supabase.rpc('reservas_por_revisar', { p_store: storeId }),
    supabase
      .from('items')
      .select('id', { count: 'exact', head: true })
      .eq('store_id', storeId)
      .eq('status', 'available')
      .or(FALTA_ALGO)
      .or(SIN_GORRAS)
      .is('deleted_at', null),
    // Mismos filtros que «Falta foto de modelo» (FotosModeloTabs).
    supabase
      .from('items')
      .select('id', { count: 'exact', head: true })
      .eq('store_id', storeId)
      .eq('status', 'available')
      .eq('con_modelo', false)
      .is('deleted_at', null)
      .or('ai_tipo.is.null,ai_tipo.not.in.(accesorio,zapatilla)'),
  ]);

  const n = {
    alertas: alertas.count ?? 0,
    porPagar: porPagar.count ?? 0,
    vencidas: Array.isArray(vencidas.data) ? vencidas.data.length : 0,
    precioTalla: precioTalla.count ?? 0,
    sinModelo: sinModelo.count ?? 0,
  };

  const pendientes: PendienteMas[] = [
    { href: '/reservas', n: n.porPagar, texto: 'Reservas por pagar', tono: 'ambar' },
    { href: '/vencidas', n: n.vencidas, texto: 'Vencidas (¿pagó?)', tono: 'rojo' },
    { href: '/modelos', n: n.sinModelo, texto: 'Falta foto de modelo', tono: 'azul' },
    { href: '/pendientes', n: n.precioTalla, texto: 'Poner precio y talla', tono: 'azul' },
  ];

  const todos: (AccesoMas | false)[] = [
    // 🛍️ Ventas
    { grupo: 'ventas', href: '/registro', icono: '🏷️', etiqueta: 'Registro', palabras: 'registro sticker vendi vendidas fotos' },
    { grupo: 'ventas', href: '/reservas', icono: '📲', etiqueta: 'Reservas por pagar', palabras: 'reservas cobrar recordar separadas', globo: n.porPagar },
    { grupo: 'ventas', href: '/vencidas', icono: '⏰', etiqueta: 'Vencidas', palabras: 'vencidas reservas pago pago', globo: n.vencidas },
    esVisera && { grupo: 'ventas', href: '/contra-entrega', icono: '💵', etiqueta: 'Contra entrega', palabras: 'contra entrega cobrar clave shalom envio' },
    { grupo: 'ventas', href: '/clientes', icono: '👥', etiqueta: 'Clientes', palabras: 'clientes compradores' },
    esDueno && { grupo: 'ventas', href: '/ganancias', icono: '💰', etiqueta: 'Ganancias', palabras: 'ganancias plata dinero ventas' },

    // 📸 Prendas y fotos
    { grupo: 'prendas', href: '/carga-rapida', icono: '📦', etiqueta: 'Carga rápida', palabras: 'carga subir prendas nuevas stock fotos' },
    { grupo: 'prendas', href: '/pendientes', icono: '✏️', etiqueta: 'Precio y talla', palabras: 'precio talla marca pendientes', globo: n.precioTalla },
    { grupo: 'prendas', href: '/modelos', icono: '📸', etiqueta: 'Foto de modelo', palabras: 'modelo fotos ia', globo: n.sinModelo },
    { grupo: 'prendas', href: '/instagram', icono: '📷', etiqueta: 'Instagram', palabras: 'instagram monton carrusel publicar fotos' },
    { grupo: 'prendas', href: '/gorras', icono: '🧢', etiqueta: 'Gorras', palabras: 'gorras precio visera' },
    { grupo: 'prendas', href: '/gorras/premio', icono: '🎁', etiqueta: 'Premio gorras', palabras: 'premio gorras registro' },

    // 📣 Publicar y anuncios
    { grupo: 'publicar', href: '/publicar', icono: '📣', etiqueta: 'Publicar', palabras: 'publicar catalogo grupos whatsapp' },
    esDueno && { grupo: 'publicar', href: '/anuncios', icono: '📊', etiqueta: 'Anuncios vs ventas', palabras: 'anuncios meta ads ventas' },
    esDueno && { grupo: 'publicar', href: '/agente-anuncios', icono: '📈', etiqueta: 'Informe de anuncios', palabras: 'agente anuncios informe diario meta ads' },
    esDueno && { grupo: 'publicar', href: '/contenido', icono: '🎬', etiqueta: 'Contenido', palabras: 'contenido oficina videos memes carruseles guiones' },
    esDueno && esVisera && { grupo: 'publicar', href: '/canal', icono: '📢', etiqueta: 'Canal de WhatsApp', palabras: 'canal whatsapp aprobar posts' },

    // 🤖 Bots y tienda
    esVisera
      ? { grupo: 'bots', href: '/agente/practica', icono: '🤖', etiqueta: 'Bot de mensajes', palabras: 'bot agente mensajes prueba whatsapp ia' }
      : { grupo: 'bots', href: '/agente', icono: '🤖', etiqueta: 'Agente IA', palabras: 'agente bot whatsapp ia mensajes instagram facebook' },
    { grupo: 'bots', href: '/alertas', icono: '🔔', etiqueta: 'Alertas', palabras: 'alertas avisos notificaciones', globo: n.alertas },
    { grupo: 'bots', href: '/tiendas', icono: '🏪', etiqueta: 'Mis tiendas', palabras: 'tiendas cambiar tienda visera american vintage av' },
    { grupo: 'bots', href: '/ajustes', icono: '⚙️', etiqueta: 'Ajustes', palabras: 'ajustes configuracion almacen' },
  ];
  const accesos = todos.filter((a): a is AccesoMas => Boolean(a));

  return (
    <main className="mx-auto max-w-3xl px-4 pt-safe pb-24">
      <header className="py-4">
        <h1 className="text-title">Más</h1>
      </header>

      <MenuMas accesos={accesos} pendientes={pendientes} />

      <p className="mt-6 px-1 text-caption text-muted">{store.name}</p>
    </main>
  );
}
