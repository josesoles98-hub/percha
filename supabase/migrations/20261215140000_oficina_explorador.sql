-- Oficina de contenido: explorador (15/12/2026).
-- Además de los referentes, una vez por semana busca por hashtags del nicho
-- para encontrar cuentas que la dueña no conoce y virales fuera de su lista.

alter table public.ajustes_contenido
  add column if not exists hashtags text[] not null default array[
    'ropaamericana', 'ropaamericanaperu', 'vintageperu', 'thriftperu', 'ropavintage', 'segundamanoperu'
  ],
  add column if not exists explorado_at timestamptz;

-- referente | explorador
alter table public.tendencias_contenido add column if not exists origen text not null default 'referente';

create table if not exists public.cuentas_descubiertas (
  id            uuid primary key default gen_random_uuid(),
  store_id      uuid not null references public.stores(id) on delete cascade,
  usuario       text not null,
  motivo        text,
  puntaje       numeric,
  publicaciones integer,
  ejemplo_url   text,
  -- sugerida | agregada | descartada
  estado        text not null default 'sugerida',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (store_id, usuario)
);

alter table public.cuentas_descubiertas enable row level security;
create policy cuentas_descubiertas_select on public.cuentas_descubiertas
  for select using (public.is_store_owner(store_id));
create policy cuentas_descubiertas_update on public.cuentas_descubiertas
  for update using (public.is_store_owner(store_id)) with check (public.is_store_owner(store_id));

-- Lunes 8:00 de Lima (13:00 UTC), una hora antes de la tanda de los lunes.
do $$
begin
  perform cron.unschedule('oficina-contenido-explorar')
  where exists (select 1 from cron.job where jobname = 'oficina-contenido-explorar');
  perform cron.schedule(
    'oficina-contenido-explorar',
    '0 13 * * 1',
    $cron$
      select net.http_post(
        url     := 'https://kygwgushdpishqrceygu.supabase.co/functions/v1/oficina-contenido',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key')
        ),
        body := '{"tipo":"explorar"}'::jsonb,
        timeout_milliseconds := 145000
      )
    $cron$
  );
exception when others then
  raise notice 'No se pudo programar oficina-contenido-explorar (%).', sqlerrm;
end $$;
