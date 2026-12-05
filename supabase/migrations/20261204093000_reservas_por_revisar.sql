-- Panel «Reservas vencidas» (04/12/2026). Junta en una lista:
--   'vencida'  → reservas vencidas que siguen reservadas (fuera del catálogo)
--   'liberada' → prendas que el sistema viejo devolvió solo al catálogo en los
--                últimos 30 días y que nadie revisó todavía.
-- La dueña marca cada una: «Pagó» (vendida) o «Disponible».

alter table public.items add column if not exists reserva_revisada_at timestamptz;

create or replace function public.reservas_por_revisar(p_store uuid)
returns table (
  id uuid,
  code text,
  ai_tipo text,
  brand_name text,
  size_label text,
  price_cents integer,
  thumb_path text,
  quien text,
  telefono text,
  deposito_cents integer,
  vencio_at timestamptz,
  grupo text
)
language sql
stable
security invoker
set search_path = public
as $$
  with liberadas as (
    select distinct on (e.item_id) e.item_id, e.created_at
      from item_events e
     where e.store_id = p_store
       and e.from_status = 'reserved'
       and e.to_status = 'available'
       and e.actor_id is null
       and e.created_at > now() - interval '30 days'
     order by e.item_id, e.created_at desc
  ),
  candidatas as (
    select i.id, 'vencida'::text as grupo, i.reserve_expires_at as vencio_at
      from items i
     where i.store_id = p_store and i.deleted_at is null
       and i.status = 'reserved' and i.reserve_expires_at <= now()
    union all
    select i.id, 'liberada', l.created_at
      from items i join liberadas l on l.item_id = i.id
     where i.deleted_at is null and i.status = 'available'
       and (i.reserva_revisada_at is null or i.reserva_revisada_at < l.created_at)
       -- que no haya cambiado de estado después de liberarse
       and not exists (
         select 1 from item_events e2
          where e2.item_id = i.id and e2.created_at > l.created_at
            and e2.to_status is not null)
  )
  select v.id, v.code, v.ai_tipo, v.brand_name, v.size_label, v.price_cents,
         (select p.thumb_path from item_photos p where p.item_id = v.id order by p.position limit 1),
         coalesce(v.reserved_for_name,
                  (select e.payload->>'reserved_for' from item_events e
                    where e.item_id = v.id and e.to_status = 'reserved'
                    order by e.created_at desc limit 1)),
         v.reserved_for_phone,
         i.reserved_deposit_cents,
         c.vencio_at,
         c.grupo
    from candidatas c
    join items_view v on v.id = c.id
    join items i on i.id = c.id
   order by c.grupo desc, c.vencio_at;
$$;

grant execute on function public.reservas_por_revisar(uuid) to authenticated;
