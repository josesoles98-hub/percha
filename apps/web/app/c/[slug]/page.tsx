import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { CatalogoCliente } from '@/components/catalogo/CatalogoCliente';
import { PixelMeta } from '@/components/catalogo/PixelMeta';
import { obtenerCatalogo } from '@/lib/catalogo';

export const revalidate = 60;

/**
 * Píxel de Meta de cada catálogo (el mismo de la landing de la tienda), para
 * armar el público de quienes miraron prendas y volver a mostrarles anuncios.
 */
const PIXEL_POR_CATALOGO: Record<string, string> = {
  'av-club': '2797109057354100',
};

/**
 * Promo de envío gratis de cada catálogo (2 prendas o más del catálogo en un
 * mismo pedido). Se muestra hasta `hasta` (fecha de Lima, incluida) y se apaga
 * sola. La del 29/11/2026 la aprobó la dueña; el agente usa la misma fecha.
 */
const PROMO_POR_CATALOGO: Record<string, { hasta: string; texto: string }> = {
  'av-club': { hasta: '2026-12-06', texto: 'Envío gratis desde 2 prendas · hasta el domingo 6 de diciembre' },
};

function promoVigente(slug: string): string | null {
  const promo = PROMO_POR_CATALOGO[slug];
  if (!promo) return null;
  const hoyLima = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' }); // AAAA-MM-DD
  return hoyLima <= promo.hasta ? promo.texto : null;
}

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const catalogo = await obtenerCatalogo(slug);
  if (!catalogo) return { title: 'Catálogo' };
  const titulo = `Catálogo · ${catalogo.tienda.nombre}`;
  const descripcion = `${catalogo.prendas.length} piezas únicas disponibles. Elige la tuya y pídela por WhatsApp.`;
  const portada = catalogo.prendas[0]?.fotos[0];
  return {
    title: { absolute: titulo },
    description: descripcion,
    // Al pegar el link en WhatsApp sale esta vista previa.
    openGraph: { title: titulo, description: descripcion, images: portada ? [portada] : [] },
  };
}

export default async function CatalogoPage({ params }: Props) {
  const { slug } = await params;
  const catalogo = await obtenerCatalogo(slug);
  if (!catalogo) notFound();
  const pixel = PIXEL_POR_CATALOGO[slug];
  return (
    <>
      {pixel && <PixelMeta id={pixel} />}
      <CatalogoCliente catalogo={catalogo} slug={slug} promo={promoVigente(slug)} />
    </>
  );
}
