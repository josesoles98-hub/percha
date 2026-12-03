/**
 * «Anuncios vs ventas»: junta por semana (lunes a domingo, hora de la
 * tienda) lo que se gastó en Meta, cuánta gente tocó «Unirme», cuánto
 * crecieron los grupos, cuántos clientes nuevos compraron y de dónde dicen
 * que vinieron («¿Cómo nos conociste?» del registro del pedido).
 *
 * Funciones puras: la página trae los datos y esto solo cuenta.
 */

export type Origen = 'anuncio' | 'grupo' | 'amigo' | 'tiktok' | 'otro';

export const ETIQUETA_ORIGEN: Record<Origen | 'sin', string> = {
  anuncio: 'Anuncio FB / IG',
  grupo: 'Grupo de WhatsApp',
  amigo: 'Amigo o familiar',
  tiktok: 'TikTok',
  otro: 'Otro',
  sin: 'No respondió',
};

export type FilaSemana = {
  semana: string; // YYYY-MM-DD (lunes)
  gasto_meta_cents: number | null;
  unirme: number | null;
  miembros_grupo_anuncio: number | null;
  miembros_otros: number | null;
};

export type PedidoMin = { customer_id: string | null; created_at: string; origen: Origen | null };
export type VentaMin = { sold_at: string; cents: number };

export type ResumenSemana = {
  semana: string;
  gastoCents: number | null;
  unirme: number | null;
  miembrosTotal: number | null;
  crecieronGrupos: number | null;
  clientesNuevos: number;
  porOrigen: Record<Origen | 'sin', number>;
  ventasCents: number;
  prendasVendidas: number;
  costoPorClienteCents: number | null;
  costoPorClienteAnuncioCents: number | null;
  costoPorPersonaGrupoCents: number | null;
  vuelvenPorSol: number | null;
};

/** 'YYYY-MM-DD' de una fecha en la zona horaria dada. */
export function claveDia(d: Date, timeZone: string) {
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(d);
}

/** Lunes (YYYY-MM-DD) de la semana de una fecha, en la zona horaria dada. */
export function lunesDe(d: Date, timeZone: string) {
  const [y, m, dia] = claveDia(d, timeZone).split('-').map(Number);
  const f = new Date(Date.UTC(y!, m! - 1, dia!));
  const dow = (f.getUTCDay() + 6) % 7; // 0 = lunes
  f.setUTCDate(f.getUTCDate() - dow);
  return f.toISOString().slice(0, 10);
}

export function sumarDias(clave: string, dias: number) {
  const f = new Date(`${clave}T00:00:00Z`);
  f.setUTCDate(f.getUTCDate() + dias);
  return f.toISOString().slice(0, 10);
}

/** Las últimas `n` semanas, de la más nueva a la más vieja. */
export function ultimasSemanas(n: number, ahora: Date, timeZone: string) {
  const actual = lunesDe(ahora, timeZone);
  return Array.from({ length: n }, (_, i) => sumarDias(actual, -7 * i));
}

const vacio = (): Record<Origen | 'sin', number> => ({
  anuncio: 0,
  grupo: 0,
  amigo: 0,
  tiktok: 0,
  otro: 0,
  sin: 0,
});

export function resumirSemanas(
  semanas: string[],
  filas: FilaSemana[],
  pedidos: PedidoMin[],
  ventas: VentaMin[],
  timeZone: string,
): ResumenSemana[] {
  const porSemana = new Map(filas.map((f) => [f.semana, f]));

  // Primer pedido de cada cliente = cuándo fue «cliente nuevo».
  const primero = new Map<string, PedidoMin>();
  for (const p of [...pedidos].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    if (p.customer_id && !primero.has(p.customer_id)) primero.set(p.customer_id, p);
  }
  // El origen puede llegar en un pedido posterior: se toma el primero que lo diga.
  const origenCliente = new Map<string, Origen>();
  for (const p of pedidos) {
    if (p.customer_id && p.origen && !origenCliente.has(p.customer_id)) origenCliente.set(p.customer_id, p.origen);
  }

  const nuevosPorSemana = new Map<string, Record<Origen | 'sin', number>>();
  for (const [cliente, p] of primero) {
    const s = lunesDe(new Date(p.created_at), timeZone);
    const r = nuevosPorSemana.get(s) ?? vacio();
    r[origenCliente.get(cliente) ?? 'sin'] += 1;
    nuevosPorSemana.set(s, r);
  }

  const ventasPorSemana = new Map<string, { cents: number; n: number }>();
  for (const v of ventas) {
    const s = lunesDe(new Date(v.sold_at), timeZone);
    const r = ventasPorSemana.get(s) ?? { cents: 0, n: 0 };
    r.cents += v.cents;
    r.n += 1;
    ventasPorSemana.set(s, r);
  }

  const total = (f?: FilaSemana) =>
    f && f.miembros_grupo_anuncio != null && f.miembros_otros != null
      ? f.miembros_grupo_anuncio + f.miembros_otros
      : null;

  return semanas.map((semana) => {
    const f = porSemana.get(semana);
    const anterior = porSemana.get(sumarDias(semana, -7));
    const porOrigen = nuevosPorSemana.get(semana) ?? vacio();
    const clientesNuevos = Object.values(porOrigen).reduce((a, b) => a + b, 0);
    const v = ventasPorSemana.get(semana) ?? { cents: 0, n: 0 };
    const gasto = f?.gasto_meta_cents ?? null;
    const miembrosTotal = total(f);
    const totalAnterior = total(anterior);
    const crecieronGrupos = miembrosTotal != null && totalAnterior != null ? miembrosTotal - totalAnterior : null;
    return {
      semana,
      gastoCents: gasto,
      unirme: f?.unirme ?? null,
      miembrosTotal,
      crecieronGrupos,
      clientesNuevos,
      porOrigen,
      ventasCents: v.cents,
      prendasVendidas: v.n,
      costoPorClienteCents: gasto && clientesNuevos ? Math.round(gasto / clientesNuevos) : null,
      costoPorClienteAnuncioCents: gasto && porOrigen.anuncio ? Math.round(gasto / porOrigen.anuncio) : null,
      costoPorPersonaGrupoCents: gasto && crecieronGrupos && crecieronGrupos > 0 ? Math.round(gasto / crecieronGrupos) : null,
      vuelvenPorSol: gasto ? Math.round((v.cents / gasto) * 10) / 10 : null,
    };
  });
}

const soles = (c: number) => `S/${(c / 100).toFixed(c % 100 ? 2 : 0)}`;

/** Conclusiones cortas en palabras simples, sacadas de los números. */
export function conclusiones(r: ResumenSemana): string[] {
  const out: string[] = [];
  if (r.gastoCents == null) {
    out.push('📝 Anota el gasto de esta semana para saber cuánto te cuesta cada cliente.');
    return out;
  }
  if (r.vuelvenPorSol != null) {
    if (r.vuelvenPorSol >= 2) out.push(`✅ Por cada S/1 en anuncios vendiste S/${r.vuelvenPorSol}: vale la pena seguir.`);
    else if (r.vuelvenPorSol >= 1) out.push(`⚖️ Por cada S/1 en anuncios vendiste S/${r.vuelvenPorSol}: estás cubriendo el gasto, pero con poco margen.`);
    else out.push(`⚠️ Por cada S/1 en anuncios vendiste S/${r.vuelvenPorSol}: revisa si marcaste todas las ventas en Percha.`);
  }
  if (r.costoPorClienteCents != null) out.push(`👤 Cada cliente nuevo te costó ${soles(r.costoPorClienteCents)}.`);
  const respondieron = r.clientesNuevos - r.porOrigen.sin;
  if (respondieron > 0) {
    const pct = Math.round((r.porOrigen.anuncio / respondieron) * 100);
    out.push(`📣 ${r.porOrigen.anuncio} de ${respondieron} clientes que respondieron dijeron «Anuncio» (${pct}%).`);
    if (r.porOrigen.grupo > 0)
      out.push(`👥 ${r.porOrigen.grupo} dijeron «Grupo»: muchos entraron por un anuncio y compraron después.`);
    if (r.porOrigen.amigo >= 3) out.push(`💡 ${r.porOrigen.amigo} vinieron por un amigo: piensa en un premio por recomendar.`);
  }
  return out;
}
