/**
 * Instagram de la tienda (26/12/2026): qué marcas entran, el texto de cada
 * publicación y cómo encontrar la foto «plana» (la prenda sola sobre el piso
 * gris) entre las fotos de una prenda.
 *
 * La misma lista de marcas vive en supabase/functions/_shared/instagram.ts:
 * si cambias una, cambia la otra.
 */

export type Estilo = 'circulo' | 'cuadricula';

interface Marca {
  re: RegExp;
  nombre: string;
  estilo: Estilo;
  /** Solo para las fotos «montón»; no salen solas en Instagram. */
  soloMonton?: boolean;
}

// El orden importa: la primera que calza gana (Jordan antes que Nike, US Polo
// antes que cualquier otra). Las marcas que eligió el dueño el 26/12.
export const MARCAS: Marca[] = [
  { re: /u\.?\s?s\.?\s?polo/i, nombre: 'U.S. POLO ASSN.', estilo: 'cuadricula' },
  { re: /ralph|lauren/i, nombre: 'RALPH LAUREN', estilo: 'cuadricula' },
  { re: /chaps/i, nombre: 'CHAPS', estilo: 'cuadricula' },
  { re: /tommy|hilfiger|hulfiger/i, nombre: 'TOMMY HILFIGER', estilo: 'cuadricula' },
  { re: /lacoste/i, nombre: 'LACOSTE', estilo: 'cuadricula' },
  { re: /\bdior\b/i, nombre: 'DIOR', estilo: 'cuadricula' },
  { re: /kenzo/i, nombre: 'KENZO', estilo: 'cuadricula' },
  { re: /calvin/i, nombre: 'CALVIN KLEIN', estilo: 'cuadricula' },
  { re: /nautica/i, nombre: 'NAUTICA', estilo: 'cuadricula' },
  { re: /vineyard/i, nombre: 'VINEYARD VINES', estilo: 'cuadricula' },
  { re: /izod/i, nombre: 'IZOD', estilo: 'cuadricula' },
  { re: /guess/i, nombre: 'GUESS', estilo: 'cuadricula' },
  { re: /abercrombie/i, nombre: 'ABERCROMBIE', estilo: 'cuadricula' },
  { re: /north\s?face/i, nombre: 'THE NORTH FACE', estilo: 'cuadricula' },
  { re: /columbia/i, nombre: 'COLUMBIA', estilo: 'cuadricula' },
  { re: /carhartt/i, nombre: 'CARHARTT', estilo: 'cuadricula' },
  { re: /harley/i, nombre: 'HARLEY DAVIDSON', estilo: 'cuadricula' },
  { re: /eddie\s?bauer/i, nombre: 'EDDIE BAUER', estilo: 'cuadricula' },
  { re: /spyder/i, nombre: 'SPYDER', estilo: 'cuadricula' },
  { re: /j\.?\s?crew/i, nombre: 'J.CREW', estilo: 'cuadricula' },
  { re: /banana\s?republic/i, nombre: 'BANANA REPUBLIC', estilo: 'cuadricula' },
  { re: /\bgap\b/i, nombre: 'GAP', estilo: 'cuadricula' },
  { re: /dockers/i, nombre: 'DOCKERS', estilo: 'cuadricula' },
  { re: /wrangler/i, nombre: 'WRANGLER', estilo: 'cuadricula' },
  { re: /jordan/i, nombre: 'JORDAN', estilo: 'circulo' },
  { re: /nike/i, nombre: 'NIKE', estilo: 'circulo' },
  { re: /champion/i, nombre: 'CHAMPION', estilo: 'circulo' },
  { re: /under\s?armou?r/i, nombre: 'UNDER ARMOUR', estilo: 'circulo' },
  { re: /adidas/i, nombre: 'ADIDAS', estilo: 'circulo', soloMonton: true },
  { re: /reebok/i, nombre: 'REEBOK', estilo: 'circulo', soloMonton: true },
  { re: /new\s?balance/i, nombre: 'NEW BALANCE', estilo: 'circulo', soloMonton: true },
  { re: /levi/i, nombre: "LEVI'S", estilo: 'cuadricula', soloMonton: true },
  { re: /^lee\b/i, nombre: 'LEE', estilo: 'cuadricula', soloMonton: true },
  { re: /dickies/i, nombre: 'DICKIES', estilo: 'cuadricula', soloMonton: true },
];

export function marcaDe(nombre: string | null | undefined): Marca | null {
  if (!nombre) return null;
  return MARCAS.find((m) => m.re.test(nombre)) ?? null;
}

export const ESTILOS: Record<Estilo, { titulo: string; detalle: string; emoji: string }> = {
  circulo: { titulo: 'Montón deportivo', detalle: 'Nike, Adidas, Champion, Under Armour… cada foto con otro fondo, acomodo y luz', emoji: '⭕' },
  cuadricula: { titulo: 'Marcas ordenadas', detalle: 'North Face, Columbia, Ralph Lauren, Tommy, Levi’s… cada foto con otro fondo, acomodo y luz', emoji: '🔲' },
};

/** Cuántas prendas lleva cada foto (como los ejemplos que le gustaron). */
export const POR_MONTON = 12;

export const PIE_POR_DEFECTO = 'Primero sale por el club VIP, link en el perfil';

/** El texto tal como lo escribe el dueño: MARCA / TALLA / PRECIO X DM 📥, y el pie abajo. */
export function textoDePublicacion(marca: string, talla: string | null, pie: string): string {
  return [marca, talla ? `TALLA: ${talla}` : null, 'PRECIO X DM 📥', '', pie.trim()]
    .filter((l) => l !== null)
    .join('\n')
    .trim();
}

/**
 * Qué tan «foto plana» es una imagen: la prenda sola sobre el piso gris tiene
 * el borde casi sin color y parejo. Más bajo = más plana; null si no parece.
 */
export async function puntajePlana(url: string): Promise<number | null> {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.decoding = 'async';
  img.src = url;
  try {
    await img.decode();
  } catch {
    return null;
  }
  const w = 60;
  const h = Math.max(1, Math.round((img.naturalHeight / img.naturalWidth) * w));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, w, h);
  let datos: Uint8ClampedArray;
  try {
    datos = ctx.getImageData(0, 0, w, h).data;
  } catch {
    return null;
  }
  const b = Math.max(2, Math.round(Math.min(w, h) * 0.07));
  let sat = 0;
  let suma = 0;
  let suma2 = 0;
  let n = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x >= b && x < w - b && y >= b && y < h - b) continue;
      const i = (y * w + x) * 4;
      const r = datos[i] ?? 0;
      const g = datos[i + 1] ?? 0;
      const bl = datos[i + 2] ?? 0;
      const max = Math.max(r, g, bl);
      const min = Math.min(r, g, bl);
      sat += max === 0 ? 0 : ((max - min) / max) * 255;
      const l = 0.299 * r + 0.587 * g + 0.114 * bl;
      suma += l;
      suma2 += l * l;
      n++;
    }
  }
  if (n === 0) return null;
  const s = sat / n;
  const media = suma / n;
  const desvio = Math.sqrt(Math.max(0, suma2 / n - media * media));
  return s < 40 ? s + desvio * 0.5 : null;
}
