import { SUPABASE_ANON_KEY, SUPABASE_URL } from './env';

/**
 * Catálogo público de una tienda: lo arma la Función Edge catalogo-publico.
 * Lo abren los clientes sin cuenta.
 */

export interface PrendaCatalogo {
  codigo: string;
  /** Nombre de la prenda o, si no tiene, un título corto sacado de la foto ("Polera gris jaspeado"). */
  nombre: string | null;
  marca: string | null;
  talla: string | null;
  categoria: string | null;
  emoji: string | null;
  /** Tipo de prenda que la IA vio en la foto: 'polera', 'casaca', 'polo'… */
  tipo?: string | null;
  /** Familia de color ('negro', 'azul', 'beige'…), deducida de la foto. */
  color?: string | null;
  genero: 'varon' | 'dama' | 'unisex' | null;
  precio: number;
  /** Copias medianas (livianas), la principal primero. */
  fotos: string[];
  /** La primera foto es con modelo. */
  modelo?: boolean;
  /** Cargada en los últimos 3 días. */
  nueva: boolean;
}

export interface Catalogo {
  tienda: {
    nombre: string;
    logo: string | null;
    /** El logo es de letras claras sobre fondo negro. */
    logoOscuro?: boolean;
    whatsapp: string | null;
    simbolo: string;
    /** Con cuánto se separa una prenda (en soles) y por cuántos días. */
    separa?: number;
    dias?: number | null;
  };
  prendas: PrendaCatalogo[];
}

const CABECERAS = { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` };

export async function obtenerCatalogo(slug: string): Promise<Catalogo | null> {
  try {
    const r = await fetch(
      `${SUPABASE_URL}/functions/v1/catalogo-publico?tienda=${encodeURIComponent(slug)}`,
      {
        headers: CABECERAS,
        // Un minuto de caché: lo vendido desaparece rápido sin pegarle a la
        // base de datos en cada visita.
        next: { revalidate: 60 },
      },
    );
    if (!r.ok) return null;
    return (await r.json()) as Catalogo;
  } catch {
    return null;
  }
}

/**
 * Fotos GRANDES de una prenda, para cuando el cliente la abre. Se piden desde
 * el navegador, solo de esa prenda; mientras llegan se ve la copia mediana.
 */
export async function obtenerFotosGrandes(slug: string, codigo: string): Promise<string[]> {
  try {
    const r = await fetch(
      `${SUPABASE_URL}/functions/v1/catalogo-publico?tienda=${encodeURIComponent(slug)}&prenda=${encodeURIComponent(codigo)}`,
      { headers: CABECERAS },
    );
    if (!r.ok) return [];
    const datos = (await r.json()) as { fotos?: string[] };
    return Array.isArray(datos.fotos) ? datos.fotos : [];
  } catch {
    return [];
  }
}

/** Número de WhatsApp listo para wa.me. Números peruanos de 9 dígitos llevan el 51. */
function numeroWhatsApp(whatsapp: string): string {
  const digitos = whatsapp.replace(/\D/g, '');
  return digitos.length === 9 ? `51${digitos}` : digitos;
}

/** Link para abrir el chat de la tienda, sin mensaje escrito. */
export function linkWhatsApp(whatsapp: string) {
  return `https://wa.me/${numeroWhatsApp(whatsapp)}`;
}

function detalleDe(p: PrendaCatalogo, simbolo: string): string {
  return [p.marca, p.talla ? `talla ${p.talla}` : null, `${simbolo}${p.precio}`].filter(Boolean).join(', ');
}

/** Link de WhatsApp para pedir una prenda. */
export function linkLaQuiero(whatsapp: string, p: PrendaCatalogo, simbolo: string) {
  const texto = `¡Hola! 🤍 Quiero la prenda ${p.codigo} (${detalleDe(p, simbolo)}) del catálogo`;
  return `https://wa.me/${numeroWhatsApp(whatsapp)}?text=${encodeURIComponent(texto)}`;
}

/** Link de WhatsApp para pedir varias prendas guardadas de una sola vez. */
export function linkLasQuiero(whatsapp: string, prendas: PrendaCatalogo[], simbolo: string) {
  if (prendas.length === 1) return linkLaQuiero(whatsapp, prendas[0]!, simbolo);
  const total = prendas.reduce((suma, p) => suma + p.precio, 0);
  const texto = [
    `¡Hola! 🤍 Quiero estas ${prendas.length} prendas del catálogo:`,
    ...prendas.map((p) => `• ${p.codigo} (${detalleDe(p, simbolo)})`),
    `Total: ${simbolo}${total}`,
  ].join('\n');
  return `https://wa.me/${numeroWhatsApp(whatsapp)}?text=${encodeURIComponent(texto)}`;
}

/** Link de WhatsApp para pedir un pack completo (sus prendas van con su código). */
export function linkPack(
  whatsapp: string,
  pack: { numero: number; precio: number; codigos: string[] },
  simbolo: string,
) {
  const texto = [
    `¡Hola! 🤍 Quiero el Pack ${String(pack.numero).padStart(2, '0')} del catálogo (${simbolo}${pack.precio}, con envío gratis y tote bag de regalo):`,
    ...pack.codigos.map((c) => `• ${c}`),
  ].join('\n');
  return `https://wa.me/${numeroWhatsApp(whatsapp)}?text=${encodeURIComponent(texto)}`;
}
