-- Las historias «¿Cuál te llevas?», «¿Eres talla L?»… (origen interaccion:%)
-- también se descartan solas si una de sus prendas se vende, se separa o se oculta.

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
       and estado in ('borrador', 'aprobada')
       and (
         origen_id like 'disponible:' || new.code || ':%'
         or (
           origen_id like 'interaccion:%'
           and prendas @> jsonb_build_array(jsonb_build_object('code', new.code))
         )
       );
  end if;
  return null;
end $$;
