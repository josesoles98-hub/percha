import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { CatalogoCliente } from '@/components/catalogo/CatalogoCliente';
import { PixelMeta } from '@/components/catalogo/PixelMeta';
import { obtenerCatalogo } from '@/lib/catalogo';
import { PACKS_POR_CATALOGO } from '@/lib/packs';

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
  'av-club': { hasta: '2026-12-06', texto: 'Packs con tote bag de regalo y envío gratis · solo mientras el catálogo esté abierto' },
};

/**
 * Catálogo temporal: fecha y hora en que cierra (con zona horaria). Hasta entonces
 * muestra la cuenta regresiva; después, la pantalla de "ya cerró". Para volver a
 * abrirlo se cambia o se quita la fecha. (29/11/2026: abierto 24 h para la comunidad; 01/12/2026: reabierto 24 h más, hasta el 02/12 a las 11:00; 03/12/2026: reabierto 24 h más, hasta el 04/12 a las 11:00; 15/12/2026: reabierto 24 h, hasta el 16/12 a las 23:45; 21/12/2026: reabierto 24 h, hasta el 22/12 a las 21:30; 23/12/2026: reabierto 24 h, hasta el 24/12 a las 13:30; 25/12/2026: reabierto 24 h, hasta el 26/12 a las 15:45; 01/01/2027: reabierto 24 h, hasta el 02/01 a las 12:45.)
 */
const CIERRE_POR_CATALOGO: Record<string, string> = {
  'av-club': '2027-01-02T12:45:00-05:00',
};

function promoVigente(slug: string): string | null {
  const promo = PROMO_POR_CATALOGO[slug];
  if (!promo) return null;
  const hoyLima = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' }); // AAAA-MM-DD
  return hoyLima <= promo.hasta ? promo.texto : null;
}

/** El catálogo temporal ya pasó su hora de cierre. */
function yaCerro(cierre: string | null): boolean {
  return cierre ? Date.now() >= new Date(cierre).getTime() : false;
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
  const cierre = CIERRE_POR_CATALOGO[slug] ?? null;
  return (
    <>
      {pixel && <PixelMeta id={pixel} />}
      <CatalogoCliente
        catalogo={catalogo}
        slug={slug}
        promo={promoVigente(slug)}
        packs={PACKS_POR_CATALOGO[slug] ?? []}
        cierre={cierre}
        cerradoInicial={yaCerro(cierre)}
      />
    </>
  );
}
