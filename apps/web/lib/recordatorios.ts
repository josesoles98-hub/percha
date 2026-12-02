/**
 * Recordatorio de reservas por pagar.
 *
 * Agrupa las prendas reservadas por persona (mismo teléfono o, si no hay
 * teléfono, mismo nombre) y arma el aviso de WhatsApp que la dueña manda con
 * un toque desde su celular. Es solo un aviso: no termina en pregunta
 * (pedido de la dueña, 01/12/2026).
 */

export type FilaReserva = {
  id: string;
  code: string;
  ai_tipo: string | null;
  brand_name: string | null;
  size_label: string | null;
  price_cents: number | null;
  reserved_for_name: string | null;
  reserved_for_phone: string | null;
  reserved_deposit_cents: number | null;
  reserve_expires_at: string | null;
};

export type ReservaPorPersona = {
  clave: string;
  nombre: string;
  telefono: string | null;
  prendas: FilaReserva[];
  totalCents: number;
  separoCents: number;
  faltaCents: number;
  vence: string | null;
  vencida: boolean;
};

const soloDigitos = (s: string) => s.replace(/\D/g, '');

/** Número listo para wa.me: los peruanos de 9 dígitos llevan el 51. */
export function numeroParaWhatsApp(telefono: string): string {
  const d = soloDigitos(telefono);
  return d.length === 9 ? `51${d}` : d;
}

/** "Beto Obando 😎⚽" → "Beto". Sin letras (solo emojis) → "". */
export function primerNombre(nombre: string | null): string {
  const limpio = (nombre ?? '').replace(/[^\p{L}\s'-]/gu, ' ').trim();
  const primero = limpio.split(/\s+/)[0] ?? '';
  if (!primero) return '';
  return primero.charAt(0).toUpperCase() + primero.slice(1).toLowerCase();
}

/** "AMERICAN VINTAGE" → "American Vintage"; si ya tiene minúsculas, igual. */
export function nombreTienda(nombre: string): string {
  if (nombre !== nombre.toUpperCase()) return nombre;
  return nombre.toLowerCase().replace(/(^|\s)\p{L}/gu, (l) => l.toUpperCase());
}

function describir(p: FilaReserva): string {
  const tipo = p.ai_tipo ? p.ai_tipo.charAt(0).toUpperCase() + p.ai_tipo.slice(1) : 'Prenda';
  return [tipo, p.brand_name, p.size_label ? `talla ${p.size_label}` : null].filter(Boolean).join(' ');
}

export function agruparPorPersona(filas: FilaReserva[], ahora = new Date()): ReservaPorPersona[] {
  const grupos = new Map<string, ReservaPorPersona>();
  for (const f of filas) {
    const tel = f.reserved_for_phone && soloDigitos(f.reserved_for_phone) ? f.reserved_for_phone : null;
    const clave = tel ? `t:${numeroParaWhatsApp(tel)}` : `n:${(f.reserved_for_name ?? '').trim().toLowerCase()}`;
    let g = grupos.get(clave);
    if (!g) {
      g = {
        clave,
        nombre: (f.reserved_for_name ?? '').trim() || 'Sin nombre',
        telefono: tel,
        prendas: [],
        totalCents: 0,
        separoCents: 0,
        faltaCents: 0,
        vence: null,
        vencida: false,
      };
      grupos.set(clave, g);
    }
    g.prendas.push(f);
    g.totalCents += f.price_cents ?? 0;
    g.separoCents += f.reserved_deposit_cents ?? 0;
    if (f.reserve_expires_at && (!g.vence || f.reserve_expires_at < g.vence)) g.vence = f.reserve_expires_at;
  }
  const lista = [...grupos.values()];
  for (const g of lista) {
    g.prendas.sort((a, b) => a.code.localeCompare(b.code));
    g.faltaCents = Math.max(0, g.totalCents - g.separoCents);
    g.vencida = !!g.vence && new Date(g.vence) < ahora;
  }
  // Primero las que vencen antes.
  return lista.sort((a, b) => (a.vence ?? '9999').localeCompare(b.vence ?? '9999'));
}

export function fechaCorta(iso: string, timeZone: string): string {
  const d = new Date(iso);
  const dia = new Intl.DateTimeFormat('es-PE', { weekday: 'long', timeZone }).format(d);
  const dm = new Intl.DateTimeFormat('es-PE', { day: 'numeric', month: 'numeric', timeZone }).format(d);
  return `${dia} ${dm}`;
}

const soles = (cents: number, simbolo: string) => {
  const n = cents / 100;
  return `${simbolo}${Number.isInteger(n) ? n : n.toFixed(2)}`;
};

export function mensajeRecordatorio(
  g: ReservaPorPersona,
  tienda: string,
  simbolo: string,
  timeZone: string,
): string {
  const nombre = primerNombre(g.nombre);
  const varias = g.prendas.length > 1;
  const lineas = [
    `Hola${nombre ? ` ${nombre}` : ''} 👋 Te escribimos de ${nombreTienda(tienda)}. Te recordamos que tienes ${varias ? 'separadas' : 'separada'}:`,
    ...g.prendas.map((p) => `• ${p.code} · ${describir(p)} · ${soles(p.price_cents ?? 0, simbolo)}`),
    '',
    `Total ${soles(g.totalCents, simbolo)} · Separaste con ${soles(g.separoCents, simbolo)} · Falta pagar ${soles(g.faltaCents, simbolo)}`,
  ];
  if (g.vence) {
    lineas.push('', `Tu reserva ${g.vencida ? 'venció' : 'vence'} el ${fechaCorta(g.vence, timeZone)}.`);
  }
  return lineas.join('\n');
}

export function linkRecordatorio(g: ReservaPorPersona, texto: string): string | null {
  if (!g.telefono) return null;
  return `https://wa.me/${numeroParaWhatsApp(g.telefono)}?text=${encodeURIComponent(texto)}`;
}
