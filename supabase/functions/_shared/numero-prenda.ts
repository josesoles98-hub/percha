import type { Canal } from './canales.ts';

/**
 * Códigos de prenda que pide el cliente.
 *
 * Las historias dicen «Responde «1293»», que es PR-001293. Un número suelto
 * también puede ser dinero o una clave ("154" era un saldo), así que solo cuenta:
 *  · el código completo (PR-001293), en cualquier canal;
 *  · el número con seña ("#1293", "n.º 1293", "prenda 1293"), en cualquier canal;
 *  · el número solo, o con palabras de pedido ("quiero la 1293"), en Instagram y Facebook.
 */
const COMPLETO = /\b[A-Z]{1,4}-\d{3,}\b/g;
const CON_SENA = /(?:#|\bn\s?[.]?\s?[º°]|\b(?:nro|num|numero|codigo|cod|prenda)\b)[\s.:#«"“-]*(\d{2,4})(?![\d.,]*\d)(?!\s*(?:soles?|d[ií]as?|semanas?|horas?|cm)\b)/gi;

/** En una dirección o un mensaje largo, "n° 660" es una casa: ahí solo vale "prenda 660" o "código 660". */
const DIRECCION = /\b(calle|av|avenida|jr|jiron|psje|pasaje|mz|lote|urb|dpto|direccion|shalom|agencia|distrito)\b/i;

/** Lo que puede acompañar al número sin que deje de ser "pido esa prenda". */
const PALABRAS = new Set(
  ('hola holaa buenas buenos dias tardes noches amigo amiga quiero quisiera queria deseo me gusta gusto interesa interesado interesada ' +
    'la el los las lo una un esta este esa ese y e por favor porfa porfavor pls plis gracias precio cuanto cuesta esta info informacion ' +
    'disponible aun todavia hay tienes tienen talla que de del es sigue historia').split(' '),
);

const sinTildes = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const aCodigo = (numero: string) => `PR-${numero.padStart(6, '0')}`;

export function codigosDePrenda(textos: string[], canal: Canal): string[] {
  const codigos = new Set<string>();
  for (const original of textos) {
    const texto = sinTildes(original);
    for (const c of texto.toUpperCase().match(COMPLETO) ?? []) if (!c.startsWith('PED-')) codigos.add(c);
    const resto = texto.replace(/\b[A-Z]{1,4}-\d{3,}\b/gi, ' ');
    for (const m of resto.matchAll(CON_SENA)) {
      if ((resto.length > 60 || DIRECCION.test(resto)) && !/^(prenda|codigo|cod)/i.test(m[0])) continue;
      codigos.add(aCodigo(m[1]));
    }
    if (canal === 'whatsapp' || /s\s*\/|\$|%|\d[.,:/-]\d/i.test(resto)) continue;
    const partes = resto.toLowerCase().match(/[a-z]+|\d+/g) ?? [];
    const numeros = partes.filter((p) => /^\d/.test(p));
    if (!numeros.length || numeros.some((n) => n.length < 3 || n.length > 4)) continue;
    // "talla 120" es una talla, no una prenda.
    if (/talla\s*\d/i.test(resto)) continue;
    if (partes.every((p) => /^\d/.test(p) || PALABRAS.has(p))) for (const n of numeros) codigos.add(aCodigo(n));
  }
  return [...codigos].slice(0, 5);
}
