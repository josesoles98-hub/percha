import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { BotonLaQuiero } from '@/components/catalogo/BotonLaQuiero';
import { IconoWhatsApp } from '@/components/catalogo/CatalogoCliente';
import { PixelMeta } from '@/components/catalogo/PixelMeta';
import { linkLaQuiero, linkWhatsApp, obtenerCatalogo, obtenerFotosGrandes, type PrendaCatalogo } from '@/lib/catalogo';

export const revalidate = 60;

/**
 * Página de UNA prenda: es el link que va en las historias de Instagram y en
 * los estados de WhatsApp (…/c/av-club/1050). Muestra sus fotos, precio y
 * talla, y el botón «La quiero» que abre el WhatsApp de la tienda con el
 * código ya escrito. No depende de que el catálogo temporal esté abierto.
 */

const PIXEL_POR_CATALOGO: Record<string, string> = {
  'av-club': '2797109057354100',
};

/** Acepta «1050», «001050» o «PR-001050». */
function codigoCompleto(codigo: string): string {
  const digitos = decodeURIComponent(codigo).replace(/\D/g, '');
  return `PR-${digitos.padStart(6, '0')}`;
}

function tituloDe(p: PrendaCatalogo): string {
  return p.marca ?? p.nombre ?? 'Pieza vintage';
}

type Props = { params: Promise<{ slug: string; codigo: string }> };

async function cargar(slug: string, codigo: string) {
  const catalogo = await obtenerCatalogo(slug);
  if (!catalogo) return null;
  const buscado = codigoCompleto(codigo);
  return { catalogo, buscado, prenda: catalogo.prendas.find((x) => x.codigo === buscado) ?? null };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, codigo } = await params;
  const datos = await cargar(slug, codigo);
  if (!datos) return { title: 'Prenda' };
  const { catalogo, prenda } = datos;
  if (!prenda) return { title: { absolute: `Ya se vendió · ${catalogo.tienda.nombre}` } };
  const titulo = `${tituloDe(prenda)}${prenda.talla ? ` · talla ${prenda.talla}` : ''} · ${catalogo.tienda.simbolo}${prenda.precio}`;
  return {
    title: { absolute: `${titulo} · ${catalogo.tienda.nombre}` },
    description: 'Pieza única. Pídela por WhatsApp antes de que se vaya.',
    // Al pegar el link en WhatsApp sale la foto de la prenda.
    openGraph: { title: titulo, description: 'Pieza única · pídela por WhatsApp', images: prenda.fotos.slice(0, 1) },
  };
}

export default async function PrendaPage({ params }: Props) {
  const { slug, codigo } = await params;
  const datos = await cargar(slug, codigo);
  if (!datos) notFound();
  const { catalogo, prenda, buscado } = datos;
  const { tienda } = catalogo;
  const pixel = PIXEL_POR_CATALOGO[slug];

  if (!prenda) {
    return (
      <div data-tema="catalogo" className="flex min-h-dvh flex-col items-center justify-center bg-bg px-6 text-center text-ink">
        {pixel && <PixelMeta id={pixel} />}
        <p className="cat-etiqueta text-muted">{tienda.nombre}</p>
        <h1 className="cat-serif mt-3 text-3xl leading-tight">Esta pieza ya se fue</h1>
        <p className="mx-auto mt-3 max-w-xs text-label text-muted">
          La {buscado} ya no está disponible. Las piezas son únicas y vuelan: escríbenos y te mostramos otras parecidas.
        </p>
        {tienda.whatsapp && (
          <a
            href={linkWhatsApp(tienda.whatsapp)}
            target="_blank"
            rel="noreferrer"
            className="tap mt-7 flex items-center gap-2 rounded-full bg-ink px-6 text-label font-semibold text-bg"
          >
            <IconoWhatsApp />
            Escríbenos por WhatsApp
          </a>
        )}
      </div>
    );
  }

  const grandes = await obtenerFotosGrandes(slug, prenda.codigo);
  const fotos = prenda.fotos.map((mediana, i) => grandes[i] ?? mediana);

  return (
    <div data-tema="catalogo" className="min-h-dvh bg-bg text-ink">
      {pixel && <PixelMeta id={pixel} />}
      <div className="mx-auto flex max-w-4xl flex-col sm:flex-row sm:gap-8 sm:p-8">
        <div className="relative shrink-0 bg-surface sm:w-[54%]">
          <div className="sin-barra flex snap-x snap-mandatory overflow-x-auto">
            {fotos.map((url, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={url}
                src={url}
                alt={`Foto ${i + 1} de ${tituloDe(prenda)}`}
                className="aspect-3/4 w-full shrink-0 snap-center object-contain"
              />
            ))}
          </div>
          {fotos.length > 1 && (
            <p className="cat-etiqueta absolute inset-x-0 bottom-3 text-center text-muted">Desliza para ver más · {fotos.length} fotos</p>
          )}
        </div>

        <div className="flex flex-1 flex-col gap-5 p-5 pb-safe">
          <div>
            <p className="cat-etiqueta text-muted">{tienda.nombre} · Pieza única</p>
            <h1 className="cat-serif mt-1.5 text-3xl leading-tight">{tituloDe(prenda)}</h1>
            {prenda.nombre && prenda.nombre !== tituloDe(prenda) && <p className="mt-1 text-label text-muted">{prenda.nombre}</p>}
            <p className="mt-3 flex items-baseline gap-3">
              <span className="text-[1.75rem] font-semibold tabular-nums">
                {tienda.simbolo}
                {prenda.precio}
              </span>
              {prenda.talla && (
                <span className="rounded-[--radius-control] border border-ink px-2.5 py-1 text-label font-medium">
                  Talla {prenda.talla}
                </span>
              )}
            </p>
            <p className="mt-2 text-caption text-muted">Código {prenda.codigo}</p>
          </div>

          {tienda.whatsapp && (
            <BotonLaQuiero href={linkLaQuiero(tienda.whatsapp, prenda, tienda.simbolo)} codigo={prenda.codigo} precio={prenda.precio} />
          )}
          {tienda.separa ? (
            <p className="text-label text-muted">
              Sepárala con {tienda.simbolo}
              {tienda.separa}
              {tienda.dias ? ` y tienes ${tienda.dias} días para completar` : ''}. Envíos a todo el Perú.
            </p>
          ) : (
            <p className="text-label text-muted">Envíos a todo el Perú.</p>
          )}
        </div>
      </div>
    </div>
  );
}
