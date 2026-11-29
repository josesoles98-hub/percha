import { rangoTalla } from './tallas';

/**
 * "Todo junto": marca, talla y precio escritos en una sola línea.
 *
 *   "Nike M 45"         → marca Nike, talla M, precio 45
 *   "levis 32 60"       → marca LEVI'S (la de la tienda), talla 32, precio 60
 *   "M 45"              → solo talla y precio (la marca queda como estaba)
 *   "Champion one size 35" → talla One Size
 *
 * Reglas: el precio es el ÚLTIMO número; la talla es la última palabra que
 * coincide con una talla de la tienda (antes del precio); lo que sobra es la
 * marca. Así "Levis 32 60" no confunde la talla 32 con el precio.
 */

export interface TallaCatalogo {
  id: string;
  label: string;
  group: string;
}

export interface Interpretacion {
  /** Marca tal como debe guardarse (la de la tienda si ya existe), o null si no se escribió. */
  marca: string | null;
  /** true si la marca no existe todavía en la tienda (se creará al guardar). */
  marcaNueva: boolean;
  talla: TallaCatalogo | null;
  /** Precio en soles, como texto ("45", "45.90"), o null si no se escribió. */
  precio: string | null;
}

/** Sin tildes, sin signos y en minúscula: "LEVI’S" y "levis" son la misma marca. */
export function normalizarMarca(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase();
}

const PRECIO = /^(?:s\/\.?)?(\d{1,5}(?:[.,]\d{1,2})?)$/i;

// Primero ropa, luego pantalón: "36" casi siempre es talla de pantalón, no de calzado.
const PRIORIDAD_GRUPO: Record<string, number> = { ropa: 0, pantalon: 1, calzado: 2 };

function buscarTalla(palabra: string, tallas: readonly TallaCatalogo[]): TallaCatalogo | null {
  const rango = rangoTalla(palabra);
  if (rango === 999) return null;
  const candidatas = tallas.filter((t) => rangoTalla(t.label) === rango);
  if (candidatas.length === 0) return null;
  return [...candidatas].sort((a, b) => (PRIORIDAD_GRUPO[a.group] ?? 9) - (PRIORIDAD_GRUPO[b.group] ?? 9))[0]!;
}

/** "nike" → "Nike", "old navy" → "Old Navy" (solo para marcas nuevas). */
function capitalizar(texto: string): string {
  return texto.replace(/(^|\s)(\p{L})/gu, (_, espacio: string, letra: string) => espacio + letra.toUpperCase());
}

export function interpretarEntrada(
  texto: string,
  tallas: readonly TallaCatalogo[],
  marcas: ReadonlyArray<{ name: string }>,
): Interpretacion {
  // "one size" / "talla única" son dos palabras: se juntan antes de separar.
  const limpio = texto
    .replace(/\bone\s*size\b/gi, 'ONESIZE')
    .replace(/\btalla\s+[uú]nica\b/gi, 'UNICA')
    .replace(/(\d),(\d)/g, '$1.$2') // 45,90 → 45.90
    .replace(/[,;]+/g, ' ')
    .trim();
  const palabras = limpio.split(/\s+/).filter(Boolean);

  let precio: string | null = null;
  let indicePrecio = -1;
  for (let i = palabras.length - 1; i >= 0; i -= 1) {
    const coincide = palabras[i]!.match(PRECIO);
    if (coincide) {
      precio = coincide[1]!;
      indicePrecio = i;
      break;
    }
  }

  let talla: TallaCatalogo | null = null;
  let indiceTalla = -1;
  const hasta = indicePrecio >= 0 ? indicePrecio : palabras.length;
  for (let i = hasta - 1; i >= 0; i -= 1) {
    const encontrada = buscarTalla(palabras[i]!, tallas);
    if (encontrada) {
      talla = encontrada;
      indiceTalla = i;
      break;
    }
  }

  const resto = palabras
    .filter((_, i) => i !== indicePrecio && i !== indiceTalla)
    .join(' ')
    .trim();

  if (!resto) return { marca: null, marcaNueva: false, talla, precio };

  const clave = normalizarMarca(resto);
  const existente = marcas.find((m) => normalizarMarca(m.name) === clave);
  return {
    marca: existente ? existente.name : capitalizar(resto),
    marcaNueva: !existente,
    talla,
    precio,
  };
}
