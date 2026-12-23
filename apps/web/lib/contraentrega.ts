/**
 * Contra entrega de La Visera (Más › Contra entrega).
 *
 * El cliente adelanta S/10 y paga el saldo cuando su paquete llega a la
 * agencia. Recién con el saldo pagado se le manda la clave de recojo. Si no
 * recoge en 3 días, Shalom regresa el paquete.
 */

import { temaDeTienda } from '@/lib/temas';

export const DIAS_PARA_RECOGER = 3;
export const RASTREO_SHALOM = 'https://shalom.com.pe/rastrea/';

/** Medios de pago de La Visera, tal como van en el mensaje de cobro. */
const YAPE = '977 815 875';
const PLIN = '938 268 470';

export type Etapa = 'decidir' | 'camino' | 'cobrar' | 'clave' | 'recoger' | 'sindeuda';

export interface EnvioContraEntrega {
  id: string;
  orderId: string;
  orderCode: string;
  cliente: string;
  telefono: string | null;
  agencia: string | null;
  trackingCode: string | null;
  creado: string;
  contraEntrega: boolean | null;
  saldoCents: number | null;
  clave: string | null;
  llegoAt: string | null;
  cobroAvisadoAt: string | null;
  pagadoAt: string | null;
  claveEnviadaAt: string | null;
}

export function etapaDe(
  e: Pick<EnvioContraEntrega, 'contraEntrega' | 'llegoAt' | 'pagadoAt' | 'claveEnviadaAt'>,
): Etapa {
  if (e.contraEntrega === null) return 'decidir';
  if (e.contraEntrega === false) return 'sindeuda';
  if (e.claveEnviadaAt) return 'recoger';
  if (e.pagadoAt) return 'clave';
  if (e.llegoAt) return 'cobrar';
  return 'camino';
}

/**
 * ¿El aviso al cliente puede llevar la clave de recojo? Con saldo pendiente,
 * nunca. En La Visera, si nadie dijo aún si debe, tampoco: dar la clave
 * antes de tiempo es perder el cobro. American Vintage sigue como siempre.
 */
export function permisoDeClave(
  storeId: string,
  e: { contraEntrega: boolean | null; saldoCents: number | null; pagadoAt: string | null },
): { darClave: boolean; saldoCents: number | null; faltaDecidir: boolean } {
  const debe = e.contraEntrega === true && !e.pagadoAt;
  const faltaDecidir = e.contraEntrega === null && temaDeTienda(storeId) === 'visera';
  return { darClave: !debe && !faltaDecidir, saldoCents: debe ? e.saldoCents : null, faltaDecidir };
}

const diaLima = (fecha: Date) =>
  Date.parse(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(fecha)) / 86_400_000;

/** Días de calendario (Lima) que le quedan para recoger. 0 = hoy es el último. */
export function diasQueQuedan(llegoAt: string, ahora: Date = new Date()): number {
  return DIAS_PARA_RECOGER - (diaLima(ahora) - diaLima(new Date(llegoAt)));
}

/** "WW3J (guía 109395789)" → código y número por separado, como los pide Shalom. */
export function partirCodigo(tracking: string | null): { codigo: string; guia: string } | null {
  const m = tracking?.match(/^\s*(\S+)\s*\(gu[ií]a\s+(\d+)\)/i);
  return m ? { codigo: m[1]!, guia: m[2]! } : null;
}

const primerNombre = (nombre: string) => {
  const n = nombre.trim().split(/\s+/)[0] ?? '';
  return n.charAt(0).toLocaleUpperCase('es') + n.slice(1).toLocaleLowerCase('es');
};

export const soles = (cents: number) => `S/ ${cents % 100 === 0 ? cents / 100 : (cents / 100).toFixed(2)}`;

export function mensajeCobro(e: EnvioContraEntrega): string {
  return [
    `Hola, ${primerNombre(e.cliente)} 😊`,
    '',
    `Su pedido ya llegó a la agencia Shalom${e.agencia ? ` de ${e.agencia}` : ''} 📦`,
    '',
    `Su saldo pendiente es de *${soles(e.saldoCents ?? 0)}*:`,
    `• Yape: ${YAPE}`,
    `• Plin: ${PLIN}`,
    '',
    `Apenas nos envíe la captura le mandamos su clave de recojo. Tiene ${DIAS_PARA_RECOGER} días para recogerlo desde que llegó.`,
    '',
    '¿Nos confirma cuando realice el pago?',
  ].join('\n');
}

export function mensajeClave(e: EnvioContraEntrega): string {
  const c = partirCodigo(e.trackingCode);
  return [
    `¡Gracias, ${primerNombre(e.cliente)}! Recibimos su pago ✅`,
    '',
    `🔑 Su clave de recojo es *${e.clave ?? ''}*`,
    e.agencia ? `Agencia: ${e.agencia}` : null,
    c ? `N° de orden: ${c.guia} · Código: ${c.codigo}` : null,
    '',
    'Recuerde llevar su DNI. ¿Nos avisa cuando lo tenga en sus manos?',
  ]
    .filter((l): l is string => l !== null)
    .join('\n');
}
