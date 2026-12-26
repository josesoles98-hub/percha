-- Fotos de modelo: en masa o a mano (26/12/2026).
--
-- El dueño elige, prenda por prenda, cuáles hace la IA sola («masiva») y
-- cuáles prefiere hacer él («manual»). Las masivas pasan por:
--   elegida → en_cola → generando → lista → (él aprueba: se borra la fila)
-- Nada llega a la prenda sin su aprobación: el resultado queda en Storage.

create table if not exists public.fotos_modelo_cola (
  item_id uuid primary key references public.items(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  modo text not null check (modo in ('masiva', 'manual')),
  estado text not null default 'elegida'
    check (estado in ('elegida', 'en_cola', 'generando', 'lista', 'error')),
  -- Foto de la persona (item-photos/{tienda}/_modelos/{dama|varon}/…).
  modelo_path text,
  -- Foto generada, pendiente de aprobar (item-photos/{tienda}/{prenda}/ia-…).
  resultado_path text,
  nota text check (nota is null or length(nota) <= 200),
  error text,
  intentos integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists fotos_modelo_cola_store on public.fotos_modelo_cola (store_id, modo, estado);
create index if not exists fotos_modelo_cola_turno on public.fotos_modelo_cola (updated_at)
  where estado in ('en_cola', 'generando');

alter table public.fotos_modelo_cola enable row level security;

-- La prenda tiene que ser de la misma tienda que la fila.
create policy "cola fotos modelo: leer" on public.fotos_modelo_cola
  for select to authenticated using (public.is_store_member(store_id));
create policy "cola fotos modelo: crear" on public.fotos_modelo_cola
  for insert to authenticated with check (
    public.is_store_member(store_id)
    and exists (select 1 from public.items i where i.id = item_id and i.store_id = fotos_modelo_cola.store_id));
create policy "cola fotos modelo: cambiar" on public.fotos_modelo_cola
  for update to authenticated using (public.is_store_member(store_id)) with check (
    public.is_store_member(store_id)
    and exists (select 1 from public.items i where i.id = item_id and i.store_id = fotos_modelo_cola.store_id));
create policy "cola fotos modelo: borrar" on public.fotos_modelo_cola
  for delete to authenticated using (public.is_store_member(store_id));

grant select, insert, update, delete on public.fotos_modelo_cola to authenticated;
grant all on public.fotos_modelo_cola to service_role;

-- Toma las siguientes de la cola sin que dos corridas agarren la misma. Las
-- que se quedaron «generando» más de 5 minutos (se cortó la función) vuelven.
create or replace function public.tomar_fotos_modelo(p_cuantas integer)
returns setof public.fotos_modelo_cola
language sql
security definer
set search_path = public
as $$
  update fotos_modelo_cola c
     set estado = 'generando', intentos = c.intentos + 1, error = null, updated_at = now()
   where c.item_id in (
     select q.item_id from fotos_modelo_cola q
      where q.modo = 'masiva' and q.intentos < 4
        and (q.estado = 'en_cola'
             or (q.estado = 'generando' and q.updated_at < now() - interval '5 minutes'))
      order by q.updated_at
      limit greatest(1, least(p_cuantas, 4))
      for update skip locked)
  returning c.*;
$$;
revoke all on function public.tomar_fotos_modelo(integer) from public, anon, authenticated;
grant execute on function public.tomar_fotos_modelo(integer) to service_role;

-- Cada minuto, y solo si hay algo que hacer.
do $$
begin
  perform cron.unschedule('fotos-modelo-tanda')
  where exists (select 1 from cron.job where jobname = 'fotos-modelo-tanda');

  perform cron.schedule(
    'fotos-modelo-tanda',
    '* * * * *',
    $cron$
      select net.http_post(
        url     := 'https://kygwgushdpishqrceygu.supabase.co/functions/v1/fotos-modelo-tanda',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key')
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 55000
      )
      where exists (
        select 1 from public.fotos_modelo_cola
         where modo = 'masiva' and intentos < 4
           and (estado = 'en_cola' or (estado = 'generando' and updated_at < now() - interval '5 minutes')))
    $cron$
  );
exception when others then
  raise notice 'No se pudo programar fotos-modelo-tanda (%).', sqlerrm;
end $$;
