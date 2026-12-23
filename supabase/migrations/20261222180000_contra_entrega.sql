-- ═══════════════════════════════════════════════════════════════════════
-- Contra entrega de La Visera (22/12/2026) · Más › Contra entrega
--
-- El cliente paga el saldo cuando el paquete llega a su agencia y recién
-- entonces recibe la clave de recojo. Cada envío guarda en qué paso va.
--   contra_entrega → null: falta decidir · true: debe saldo · false: ya pagó
--   clave_recojo   → la clave de ESTE envío. stores.pickup_key es una sola
--                    y el lote siguiente la pisa; aquí hace falta días después.
-- Solo agrega columnas vacías: no cambia ningún pedido existente.
-- ═══════════════════════════════════════════════════════════════════════

alter table public.shipments
  add column if not exists contra_entrega   boolean,
  add column if not exists saldo_cents      integer check (saldo_cents > 0),
  add column if not exists clave_recojo     text check (clave_recojo ~ '^[0-9]{4}$'),
  add column if not exists llego_at         timestamptz,
  add column if not exists cobro_avisado_at timestamptz,
  add column if not exists saldo_pagado_at  timestamptz,
  add column if not exists clave_enviada_at timestamptz;

comment on column public.shipments.contra_entrega is
  'null = falta decidir, true = paga el saldo al llegar, false = ya pagó todo';
comment on column public.shipments.clave_recojo is
  'Clave de recojo de este envío (stores.pickup_key solo guarda la del último lote)';
