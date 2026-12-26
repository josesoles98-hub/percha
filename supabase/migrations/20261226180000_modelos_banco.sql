-- Banco de modelos: leer la lista de fotos de personas (26/12/2026).
--
-- `storage.list()` falla para una cuenta normal en el bucket item-photos: la
-- política convierte la primera carpeta a uuid y tropieza con carpetas que no
-- lo son («contenido»). Las políticas no se tocan: esta función lee SOLO
-- {tienda}/_modelos/{dama|varon}/… y solo para quien es de esa tienda.
create or replace function public.modelos_banco(p_store uuid)
returns table (genero text, path text)
language sql
stable
security definer
set search_path = ''
as $$
  select split_part(o.name, '/', 3), o.name
    from storage.objects o
   where o.bucket_id = 'item-photos'
     and public.is_store_member(p_store)
     and (o.name like p_store::text || '/\_modelos/dama/%' or o.name like p_store::text || '/\_modelos/varon/%')
   order by o.created_at desc
   limit 1000;
$$;
revoke all on function public.modelos_banco(uuid) from public, anon;
grant execute on function public.modelos_banco(uuid) to authenticated;
