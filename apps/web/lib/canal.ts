/**
 * Canal de WhatsApp de La Visera (Más › Canal).
 *
 * Los textos se guardan con {precio} y {link}: el precio sale de la tienda
 * Shopify en el momento de publicar y el link abre el WhatsApp de la tienda
 * con el mensaje ya escrito. La Función Edge `canal-publicar` hace lo mismo
 * al publicar; esto solo arma la vista previa.
 */

export const TIENDA_SHOPIFY = 'https://laviserape.com';

export type EstadoPost = 'pendiente' | 'aprobado' | 'pausado';

export type PostCanal = {
  id: string;
  cuando: string;
  tipo: 'imagen' | 'texto' | 'encuesta';
  handle: string | null;
  texto: string | null;
  linkTexto: string | null;
  titulo: string | null;
  opciones: string[];
  estado: EstadoPost;
  resultado: 'publicado' | 'vendida' | 'saltado' | 'error' | null;
  error: string | null;
};

export type GorraShopify = { titulo: string; precio: string; foto: string; disponible: boolean };

/** Todas las gorras de la tienda Shopify, por handle (se guarda 5 minutos). */
export async function catalogoShopify(): Promise<Map<string, GorraShopify>> {
  const mapa = new Map<string, GorraShopify>();
  try {
    for (let pagina = 1; pagina < 10; pagina++) {
      const r = await fetch(`${TIENDA_SHOPIFY}/products.json?limit=250&page=${pagina}`, {
        next: { revalidate: 300 },
      });
      if (!r.ok) break;
      const { products } = (await r.json()) as {
        products: { handle: string; title: string; variants?: { price: string; available: boolean }[]; images?: { src: string }[] }[];
      };
      for (const p of products) {
        const precio = Number(p.variants?.[0]?.price ?? 0);
        const foto = p.images?.[0]?.src ?? '';
        mapa.set(p.handle, {
          titulo: p.title,
          precio: Number.isInteger(precio) ? String(precio) : precio.toFixed(2),
          // Copia chica del CDN de Shopify: la pantalla carga rápido.
          foto: foto ? `${foto}${foto.includes('?') ? '&' : '?'}width=600` : '',
          disponible: (p.variants ?? []).some((v) => v.available),
        });
      }
      if (products.length < 250) break;
    }
  } catch {
    // Sin tienda: la vista sale sin fotos ni precios, pero sale.
  }
  return mapa;
}

export const linkWhatsApp = (numero: string, texto: string) =>
  `https://wa.me/${numero}?text=${encodeURIComponent(texto)}`;

/** El texto tal como saldrá en el canal. */
export function textoFinal(post: PostCanal, gorra: GorraShopify | undefined, numero: string): string {
  const texto = post.texto ?? '';
  if (post.tipo === 'imagen') {
    const pedido = post.linkTexto || `Hola, me interesa la gorra ${gorra?.titulo ?? post.handle ?? ''}`;
    return texto.replaceAll('{precio}', gorra?.precio ?? '?').replaceAll('{link}', linkWhatsApp(numero, pedido));
  }
  return texto.replaceAll('{link}', linkWhatsApp(numero, post.linkTexto || 'Hola, vengo del canal'));
}

/** Fecha y hora de Lima, para mostrar y para los campos del editor. */
export function partesLima(iso: string): { dia: string; hora: string } {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(iso));
  const v = (t: string) => f.find((p) => p.type === t)?.value ?? '';
  return { dia: `${v('year')}-${v('month')}-${v('day')}`, hora: `${v('hour') === '24' ? '00' : v('hour')}:${v('minute')}` };
}

/** Perú no cambia de hora: siempre UTC−5. */
export const isoDesdeLima = (dia: string, hora: string) => new Date(`${dia}T${hora}:00-05:00`).toISOString();
