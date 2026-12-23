import type { SupabaseClient } from '@supabase/supabase-js';

import type { EnvioContraEntrega } from '@/lib/contraentrega';

/**
 * Envíos abiertos de la tienda, también los que no deben nada (para poder
 * corregir si se tocó «Ya pagó todo» por error). Los entregados y los
 * cancelados no salen.
 */
export async function listarContraEntrega(
  supabase: SupabaseClient,
  storeId: string,
): Promise<{ envios: EnvioContraEntrega[]; error: string | null }> {
  const { data, error } = await supabase
    .from('shipments')
    .select(
      `id, tracking_code, contra_entrega, saldo_cents, clave_recojo, llego_at, cobro_avisado_at,
       saldo_pagado_at, clave_enviada_at,
       destino:shalom_agencies!shipments_destiny_agency_id_fkey(name),
       orders!inner(id, code, status, created_at, customers(full_name, phone))`,
    )
    .eq('store_id', storeId)
    .in('orders.status', ['draft', 'confirmed', 'packed', 'shipped']);
  if (error) return { envios: [], error: error.message };

  const envios = ((data ?? []) as unknown as Array<Record<string, unknown>>).map((f) => {
    const pedido = f.orders as {
      id: string;
      code: string;
      created_at: string;
      customers: { full_name: string; phone: string | null } | null;
    };
    return {
      id: f.id as string,
      orderId: pedido.id,
      orderCode: pedido.code,
      cliente: pedido.customers?.full_name ?? 'Sin cliente',
      telefono: pedido.customers?.phone ?? null,
      agencia: (f.destino as { name: string } | null)?.name ?? null,
      trackingCode: f.tracking_code as string | null,
      creado: pedido.created_at,
      contraEntrega: f.contra_entrega as boolean | null,
      saldoCents: f.saldo_cents as number | null,
      clave: f.clave_recojo as string | null,
      llegoAt: f.llego_at as string | null,
      cobroAvisadoAt: f.cobro_avisado_at as string | null,
      pagadoAt: f.saldo_pagado_at as string | null,
      claveEnviadaAt: f.clave_enviada_at as string | null,
    };
  });

  // Lo más urgente primero: los que llegaron hace más, luego los más antiguos.
  envios.sort(
    (a, b) =>
      (a.llegoAt ?? '9').localeCompare(b.llegoAt ?? '9') || a.creado.localeCompare(b.creado),
  );
  return { envios, error: null };
}
