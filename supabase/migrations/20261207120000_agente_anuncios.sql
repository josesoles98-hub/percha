-- Agente de anuncios (07/12/2026): un "analista" que cada mañana lee los
-- anuncios de Meta y las ventas de Percha, escribe un informe corto y propone
-- cambios. NADA se aplica solo: cada recomendación con acción espera a que la
-- dueña toque «Aprobar» en /agente-anuncios.

-- ── Ajustes ─────────────────────────────────────────────────────────────
create table if not exists public.ajustes_agente_anuncios (
  store_id                uuid primary key references public.stores(id) on delete cascade,
  activo                  boolean not null default true,
  -- Cuenta publicitaria sin el prefijo act_.
  cuenta_anuncios         text not null,
  -- Solo estas campañas se analizan y se pueden tocar (las de otra marca de
  -- la misma cuenta, p. ej. La Visera, quedan fuera).
  campanas                text[] not null default '{}',
  -- Costo por persona que se une al grupo que se considera bueno (céntimos).
  costo_objetivo_cents    integer not null default 40,
  -- Tope de presupuesto diario por campaña que el agente puede proponer.
  presupuesto_max_cents   integer not null default 6000,
  -- Cuánto puede subir de una vez (20 % = no reinicia el aprendizaje de Meta).
  subida_max_pct          integer not null default 20,
  updated_at              timestamptz not null default now()
);

alter table public.ajustes_agente_anuncios enable row level security;

create policy ajustes_agente_anuncios_select on public.ajustes_agente_anuncios
  for select using (public.is_store_owner(store_id));
create policy ajustes_agente_anuncios_update on public.ajustes_agente_anuncios
  for update using (public.is_store_owner(store_id))
  with check (public.is_store_owner(store_id));

-- ── Informes ────────────────────────────────────────────────────────────
create table if not exists public.informes_anuncios (
  id          uuid primary key default gen_random_uuid(),
  store_id    uuid not null references public.stores(id) on delete cascade,
  fecha       date not null,
  -- Números leídos de Meta y de Percha (lo que vio el agente).
  datos       jsonb not null default '{}',
  titular     text,
  resumen     text,
  error       text,
  created_at  timestamptz not null default now()
);

create index if not exists informes_anuncios_store_fecha
  on public.informes_anuncios (store_id, created_at desc);

alter table public.informes_anuncios enable row level security;

create policy informes_anuncios_select on public.informes_anuncios
  for select using (public.is_store_owner(store_id));

-- ── Recomendaciones ─────────────────────────────────────────────────────
create table if not exists public.recomendaciones_anuncios (
  id           uuid primary key default gen_random_uuid(),
  informe_id   uuid not null references public.informes_anuncios(id) on delete cascade,
  store_id     uuid not null references public.stores(id) on delete cascade,
  -- presupuesto | pausar_anuncio | consejo
  tipo         text not null,
  titulo       text not null,
  explicacion  text,
  -- Lo que se haría en Meta al aprobar, p. ej.
  -- {"campaign_id": "...", "de_cents": 3500, "a_cents": 4200} o {"ad_id": "..."}.
  accion       jsonb,
  -- pendiente | aplicada | rechazada | fallo | vencida | nota
  estado       text not null default 'pendiente',
  resultado    text,
  decidido_at  timestamptz,
  decidido_por uuid references auth.users(id),
  created_at   timestamptz not null default now()
);

create index if not exists recomendaciones_anuncios_informe
  on public.recomendaciones_anuncios (informe_id);

alter table public.recomendaciones_anuncios enable row level security;

create policy recomendaciones_anuncios_select on public.recomendaciones_anuncios
  for select using (public.is_store_owner(store_id));
-- Aprobar/rechazar pasa por la Función Edge (que habla con Meta), no por la tabla.

-- ── AV Club ─────────────────────────────────────────────────────────────
insert into public.ajustes_agente_anuncios (store_id, cuenta_anuncios, campanas)
values (
  'dc922a00-e298-4314-8c37-70233f6f1893',
  '699999498521874',
  array['120253415018710494']  -- AV CLUB - Club VIP WhatsApp
)
on conflict (store_id) do nothing;

-- ── Cron: todos los días 8:30 de Lima (13:30 UTC) ───────────────────────
do $$
begin
  perform cron.unschedule('agente-anuncios')
  where exists (select 1 from cron.job where jobname = 'agente-anuncios');

  perform cron.schedule(
    'agente-anuncios',
    '30 13 * * *',
    $cron$
      select net.http_post(
        url     := 'https://kygwgushdpishqrceygu.supabase.co/functions/v1/agente-anuncios',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key')
        ),
        body := '{"tipo":"diario"}'::jsonb,
        timeout_milliseconds := 140000
      )
    $cron$
  );
exception when others then
  raise notice 'No se pudo programar agente-anuncios (%).', sqlerrm;
end $$;
