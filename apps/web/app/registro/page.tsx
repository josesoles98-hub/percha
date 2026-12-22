import Link from 'next/link';
import { redirect } from 'next/navigation';

import { RegistroWhatsApp, type FilaRegistro, type AjustesRegistro, type PrendaVista } from '@/components/RegistroWhatsApp';
import { ToastProvider } from '@/components/Toast';
import { SUPABASE_URL, isSupabaseConfigured } from '@/lib/env';
import { getMembresia, getUsuario } from '@/lib/data/tienda-activa';
import { createClient } from '@/lib/supabase/server';
import { temaDeTienda } from '@/lib/temas';

export const dynamic = 'force-dynamic';

type PrendaCorta = {
  id: string;
  code: string;
  name: string | null;
  brand_name: string | null;
  size_label: string | null;
  category_name: string | null;
  price_cents: number;
  photos: Array<{ thumb?: string | null; position?: number }> | null;
};

function vista(p: PrendaCorta): PrendaVista {
  const f = [...(p.photos ?? [])].sort((a, b) => (a.position ?? 0) - (b.position ?? 0)).find((x) => x.thumb);
  return {
    code: p.code,
    descripcion: [p.name || p.category_name, p.brand_name, p.size_label].filter(Boolean).join(' ') || 'prenda',
    precio: `S/${p.price_cents / 100}`,
    foto: f?.thumb ? `${SUPABASE_URL}/storage/v1/object/public/item-thumbs/${f.thumb}` : null,
  };
}

/**
 * Registro: se suben las fotos con sticker SEPARADO / VENDIDO (desde el
 * ícono del celular o desde el grupo de WhatsApp) y Percha marca la prenda.
 * Cada una se puede deshacer; si dudó, se elige la correcta tocando su foto.
 */
export default async function RegistroPage() {
  if (!isSupabaseConfigured) redirect('/configurar');
  const supabase = await createClient();
  const user = await getUsuario(supabase);
  if (!user) redirect('/login?next=/registro');
  const membresia = await getMembresia(supabase);
  if (!membresia) redirect('/bienvenida');
  const { storeId } = membresia;
  const esDueno = membresia.role === 'owner';

  const { data: ajustesFila } = esDueno
    ? await supabase
        .from('registro_ajustes')
        .select('activo, clave, grupo_id, grupo_nombre, responder')
        .eq('store_id', storeId)
        .maybeSingle()
    : { data: null };

  const { data: filas } = await supabase
    .from('registro_whatsapp')
    .select(
      'id, autor, enviado_at, foto_path, estado_leido, talla_leida, precio_cents, prenda_leida, item_id, sugerida_id, candidatas, accion, detalle, despues_status, deshecho_at',
    )
    .eq('store_id', storeId)
    .order('created_at', { ascending: false })
    .limit(60);

  const ids = [
    ...new Set(
      (filas ?? [])
        .flatMap((f) => [f.item_id, f.sugerida_id, ...((f.accion === 'duda' ? f.candidatas : null) ?? [])])
        .filter((x): x is string => !!x),
    ),
  ];
  const { data: prendas } = ids.length
    ? await supabase
        .from('items_view')
        .select('id, code, name, brand_name, size_label, category_name, price_cents, photos')
        .in('id', ids)
    : { data: [] };
  const porId = new Map(((prendas ?? []) as PrendaCorta[]).map((p) => [p.id, vista(p)]));

  const rutas = (filas ?? []).map((f) => f.foto_path).filter((x): x is string => !!x);
  const { data: firmadas } = rutas.length
    ? await supabase.storage.from('item-photos').createSignedUrls(rutas, 60 * 60)
    : { data: [] };
  const urlDe = new Map((firmadas ?? []).map((x) => [x.path, x.signedUrl]));

  const lista: FilaRegistro[] = (filas ?? []).map((f) => ({
    id: f.id,
    autor: f.autor,
    enviadoAt: f.enviado_at,
    foto: f.foto_path ? (urlDe.get(f.foto_path) ?? null) : null,
    leido: [f.talla_leida, f.precio_cents ? `S/${f.precio_cents / 100}` : null, f.prenda_leida].filter(Boolean).join(' · '),
    estadoLeido: f.estado_leido,
    accion: f.accion,
    detalle: f.detalle,
    deshecho: !!f.deshecho_at,
    sePuedeDeshacer: !!f.despues_status && !f.deshecho_at,
    prenda: f.item_id ? (porId.get(f.item_id) ?? null) : null,
    sugerida: f.sugerida_id ? (porId.get(f.sugerida_id) ?? null) : null,
    candidatas:
      f.accion === 'duda'
        ? ((f.candidatas ?? []) as string[]).map((id) => porId.get(id)).filter((x): x is PrendaVista => !!x)
        : [],
  }));

  const ajustes: AjustesRegistro | null = ajustesFila
    ? {
        activo: ajustesFila.activo,
        responder: ajustesFila.responder,
        grupoId: ajustesFila.grupo_id,
        grupoNombre: ajustesFila.grupo_nombre,
        webhook: `${SUPABASE_URL}/functions/v1/registro-whatsapp?clave=${ajustesFila.clave}`,
      }
    : null;

  return (
    <ToastProvider>
      <div data-tema={temaDeTienda(storeId)} className="min-h-dvh bg-bg">
        <main className="mx-auto max-w-3xl px-4 pt-safe pb-24">
          <header className="flex items-center justify-between py-4">
            <h1 className="text-title">🏷️ Registro</h1>
            <Link href="/mas" className="tap text-label text-muted">
              Percha ›
            </Link>
          </header>
          <p className="text-label text-muted">
            Sube las fotos o capturas con sticker <b>RESERVADO</b> o <b>AGOTADO</b> (con la talla y el precio). Percha encuentra la
            prenda y la marca sola. Si duda, no toca nada y te pregunta.
          </p>
          <RegistroWhatsApp storeId={storeId} ajustes={ajustes} filas={lista} />
        </main>
      </div>
    </ToastProvider>
  );
}
