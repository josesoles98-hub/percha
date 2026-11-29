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
      <CatalogoCliente catalogo={catalogo} slug={slug} />
    </>
  );
}
