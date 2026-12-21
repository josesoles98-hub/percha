-- Historias «Disponible»: si la prenda se vende o se separa antes de que la
-- historia salga en Instagram, la historia se descarta sola (por revisar o
-- aprobada). Las ya publicadas no se tocan.

create or replace function public.descartar_historias_disponible()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status is distinct from old.status
     and new.status in ('reserved', 'sold', 'hidden') then
    update public.piezas_contenido
       set estado = 'descartada'
     where store_id = new.store_id
       and origen_id like 'disponible:' || new.code || ':%'
       and estado in ('borrador', 'aprobada');
  end if;
  return null;
end $$;

drop trigger if exists t_descartar_historias_disponible on public.items;
create trigger t_descartar_historias_disponible
  after update of status on public.items
  for each row execute function public.descartar_historias_disponible();

-- Por si ya quedó alguna aprobada o por revisar de una prenda que no está disponible.
update public.piezas_contenido p
   set estado = 'descartada'
  from public.items i
 where p.origen_id like 'disponible:%'
   and p.estado in ('borrador', 'aprobada')
   and i.store_id = p.store_id
   and i.code = split_part(p.origen_id, ':', 2)
   and (i.status <> 'available' or i.deleted_at is not null);
