// Instagram de la tienda (26/12/2026): qué marcas entran y el texto de cada
// publicación. Copia de apps/web/lib/instagram.ts (sin la parte del navegador):
// si cambias una, cambia la otra.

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

export const PIE_POR_DEFECTO = 'Primero sale por el club VIP, link en el perfil';

/** El texto tal como lo escribe el dueño: MARCA / TALLA / PRECIO X DM 📥, y el pie abajo. */
export function textoDePublicacion(marca: string, talla: string | null, pie: string): string {
  return [marca, talla ? `TALLA: ${talla}` : null, 'PRECIO X DM 📥', '', pie.trim()]
    .filter((l) => l !== null)
    .join('\n')
    .trim();
}
