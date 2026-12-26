-- Instagram de la tienda (26/12/2026): fotos «montón de marcas» y cola que
-- publica sola las prendas con foto de modelo.
--
-- 1) montones: cada semana el dueño arma en /instagram dos fotos con IA
--    (estilo «circulo» = deportivo sobre cemento, «cuadricula» = outdoor y
--    marcas en cuadrícula) con 12–13 prendas de marca. La Función Edge
--    `montones` las genera y quedan esperando su ✅. Nada se publica solo.
--       en_cola → generando → lista → aprobada   (o error)
--
-- 2) ig_publicaciones + ig_ajustes: con el interruptor prendido, la Función
--    Edge `instagram-publicar` sube a las horas elegidas la siguiente prenda
--    que cumpla la regla (disponible, foto de modelo + más fotos, marca de la
--    lista) como carrusel por HighLevel. Una prenda nunca se publica dos veces.

-- ── 1. Montones ─────────────────────────────────────────────────────────

create table if not exists public.montones (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  estilo text not null check (estilo in ('circulo', 'cuadricula')),
  -- Las prendas y la foto plana de cada una (item_photos.id), en el mismo orden.
  item_ids uuid[] not null check (cardinality(item_ids) between 4 and 14),
  foto_ids uuid[] not null check (cardinality(foto_ids) = cardinality(item_ids)),
  estado text not null default 'en_cola'
    check (estado in ('en_cola', 'generando', 'lista', 'aprobada', 'error')),
  -- item-photos/{tienda}/_montones/{id}-{sello}.jpg
  resultado_path text,
  error text,
  intentos integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  aprobada_at timestamptz
);

create index if not exists montones_store on public.montones (store_id, created_at desc);
create index if not exists montones_turno on public.montones (updated_at)
  where estado in ('en_cola', 'generando');

alter table public.montones enable row level security;

create policy "montones: leer" on public.montones
  for select to authenticated using (public.is_store_member(store_id));
create policy "montones: crear" on public.montones
  for insert to authenticated with check (public.is_store_member(store_id) and estado = 'en_cola');
create policy "montones: cambiar" on public.montones
  for update to authenticated using (public.is_store_member(store_id)) with check (public.is_store_member(store_id));
create policy "montones: borrar" on public.montones
  for delete to authenticated using (public.is_store_member(store_id));

grant select, insert, update, delete on public.montones to authenticated;
grant all on public.montones to service_role;

-- Toma los siguientes sin que dos corridas agarren el mismo. Los que se
-- quedaron «generando» más de 5 minutos (se cortó la función) vuelven.
create or replace function public.tomar_montones(p_cuantos integer)
returns setof public.montones
language sql
security definer
set search_path = public
as $$
  update montones m
     set estado = 'generando', intentos = m.intentos + 1, error = null, updated_at = now()
   where m.id in (
     select q.id from montones q
      where q.intentos < 3
        and (q.estado = 'en_cola'
             or (q.estado = 'generando' and q.updated_at < now() - interval '5 minutes'))
      order by q.updated_at
      limit greatest(1, least(p_cuantos, 4))
      for update skip locked)
  returning m.*;
$$;
revoke all on function public.tomar_montones(integer) from public, anon, authenticated;
grant execute on function public.tomar_montones(integer) to service_role;

-- ── 2. Instagram: ajustes y cola ────────────────────────────────────────

create table if not exists public.ig_ajustes (
  store_id uuid primary key references public.stores(id) on delete cascade,
  -- Apagado hasta que el dueño vea la primera publicación de prueba.
  activo boolean not null default false,
  -- Horas de Lima en que sale una prenda (una por hora de la lista).
  horas integer[] not null default '{10,13,16,19,21}'
    check (cardinality(horas) between 1 and 12 and horas <@ array[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23]),
  -- Última línea del texto (la de arriba es MARCA / TALLA / PRECIO X DM 📥).
  pie text not null default 'Primero sale por el club VIP, link en el perfil'
    check (length(pie) <= 300),
  -- Cuenta de Instagram en HighLevel (Social Planner) y usuario que firma el
  -- post. Si están vacíos, la función los busca y los guarda.
  hl_account_id text,
  hl_user_id text,
  updated_at timestamptz not null default now()
);

alter table public.ig_ajustes enable row level security;
create policy "ig ajustes: leer" on public.ig_ajustes
  for select to authenticated using (public.is_store_member(store_id));
create policy "ig ajustes: crear" on public.ig_ajustes
  for insert to authenticated with check (public.is_store_member(store_id));
create policy "ig ajustes: cambiar" on public.ig_ajustes
  for update to authenticated using (public.is_store_member(store_id)) with check (public.is_store_member(store_id));
grant select, insert, update on public.ig_ajustes to authenticated;
grant all on public.ig_ajustes to service_role;

insert into public.ig_ajustes (store_id)
values ('dc922a00-e298-4314-8c37-70233f6f1893')
on conflict (store_id) do nothing;

create table if not exists public.ig_publicaciones (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  -- Una prenda (carrusel con su foto de modelo primero) o un montón aprobado.
  item_id uuid references public.items(id) on delete set null,
  monton_id uuid references public.montones(id) on delete set null,
  estado text not null default 'publicando'
    check (estado in ('publicando', 'publicada', 'error')),
  texto text,
  fotos integer,
  hl_post_id text,
  error text,
  origen text not null default 'auto' check (origen in ('auto', 'a_mano')),
  created_at timestamptz not null default now(),
  publicada_at timestamptz
);

-- Nunca la misma prenda dos veces (un error se puede borrar para reintentar).
create unique index if not exists ig_publicaciones_prenda on public.ig_publicaciones (item_id)
  where item_id is not null;
create unique index if not exists ig_publicaciones_monton on public.ig_publicaciones (monton_id)
  where monton_id is not null;
create index if not exists ig_publicaciones_store on public.ig_publicaciones (store_id, created_at desc);

alter table public.ig_publicaciones enable row level security;
create policy "ig publicaciones: leer" on public.ig_publicaciones
  for select to authenticated using (public.is_store_member(store_id));
create policy "ig publicaciones: borrar errores" on public.ig_publicaciones
  for delete to authenticated using (public.is_store_member(store_id) and estado = 'error');
grant select, delete on public.ig_publicaciones to authenticated;
grant all on public.ig_publicaciones to service_role;

-- ── 3. Relojes ──────────────────────────────────────────────────────────

do $$
begin
  -- Montones: cada minuto, solo si hay alguno esperando.
  perform cron.unschedule('montones')
  where exists (select 1 from cron.job where jobname = 'montones');
  perform cron.schedule(
    'montones',
    '* * * * *',
    $cron$
      select net.http_post(
        url     := 'https://kygwgushdpishqrceygu.supabase.co/functions/v1/montones',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key')
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 55000
      )
      where exists (
        select 1 from public.montones
         where intentos < 3
           and (estado = 'en_cola' or (estado = 'generando' and updated_at < now() - interval '5 minutes')))
    $cron$
  );

  -- Instagram: al minuto 2 de cada hora, solo si alguna tienda lo tiene prendido.
  -- La función decide si esta hora de Lima está en la lista.
  perform cron.unschedule('instagram-publicar')
  where exists (select 1 from cron.job where jobname = 'instagram-publicar');
  perform cron.schedule(
    'instagram-publicar',
    '2 * * * *',
    $cron$
      select net.http_post(
        url     := 'https://kygwgushdpishqrceygu.supabase.co/functions/v1/instagram-publicar',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key')
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 55000
      )
      where exists (select 1 from public.ig_ajustes where activo)
    $cron$
  );
exception when others then
  raise notice 'No se pudieron programar los relojes de Instagram (%).', sqlerrm;
end $$;
