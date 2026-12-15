-- Oficina de contenido, segunda parte (15/12/2026):
--   1. «Se fue volando»: historia VENDIDA por cada prenda que se vende
--      (con la foto del modelo si la tiene).
--   2. Reseñas: fotos y mensajes que mandan los clientes al recibir su
--      pedido (WhatsApp vía HighLevel) → historias de testimonio.
--   3. Calendario de fechas (va en el texto del guionista, sin tabla).
--   4. Analista: los números de las publicaciones propias en cada tanda.
--   5. Banco de ganchos + «Dame 10 ideas».

-- Para no repetir: una pieza por prenda vendida o por mensaje de cliente.
alter table public.piezas_contenido add column if not exists origen_id text;
-- Índice completo (no parcial) para que sirva de «on conflict»; los null no chocan entre sí.
create unique index if not exists piezas_contenido_origen_uniq
  on public.piezas_contenido (store_id, origen_id);

-- Lo que midió el analista (publicaciones propias) en cada tanda.
alter table public.tandas_contenido add column if not exists datos jsonb;

-- ── Banco de ganchos ────────────────────────────────────────────────────
create table if not exists public.ganchos_contenido (
  id          uuid primary key default gen_random_uuid(),
  store_id    uuid not null references public.stores(id) on delete cascade,
  texto       text not null,
  -- reel | carrusel | foto | propio
  formato     text,
  fuente_url  text,
  usos        integer not null default 0,
  created_at  timestamptz not null default now(),
  unique (store_id, texto)
);

alter table public.ganchos_contenido enable row level security;

create policy ganchos_contenido_select on public.ganchos_contenido
  for select using (public.is_store_owner(store_id));
create policy ganchos_contenido_delete on public.ganchos_contenido
  for delete using (public.is_store_owner(store_id));

-- ── Cron diario: vendidas y reseñas, 7:00 p. m. de Lima (00:00 UTC) ────
do $$
begin
  perform cron.unschedule('oficina-contenido-diaria')
  where exists (select 1 from cron.job where jobname = 'oficina-contenido-diaria');

  perform cron.schedule(
    'oficina-contenido-diaria',
    '0 0 * * *',
    $cron$
      select net.http_post(
        url     := 'https://kygwgushdpishqrceygu.supabase.co/functions/v1/oficina-contenido',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key')
        ),
        body := '{"tipo":"diaria"}'::jsonb,
        timeout_milliseconds := 145000
      )
    $cron$
  );
exception when others then
  raise notice 'No se pudo programar oficina-contenido-diaria (%).', sqlerrm;
end $$;
