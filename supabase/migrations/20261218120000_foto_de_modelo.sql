-- Foto de modelo desde la app (18/12/2026).
--
-- Pone una foto de modelo YA SUBIDA a Storage como la PRIMERA foto de la
-- prenda y corre las demás un lugar, con la misma regla que se venía
-- aplicando a mano por SQL (memoria «foto de modelo primero»):
--   · 0 fotos → la de modelo queda sola en la 1.
--   · 1 foto  → modelo, foto 1.
--   · 2 fotos → modelo, foto 1, foto 2.
--   · 3 fotos → modelo, foto 1, foto 3 (sale la 2, que suele ser el
--               acercamiento; su archivo se queda en Storage). Percha
--               permite máximo 3 fotos por prenda.
--
-- No se mueven archivos: se copia el CONTENIDO de las filas (como en
-- 20261128210000_foto_de_modelo_primero.sql). Las filas se leen todas antes
-- de escribir, así que da igual en qué orden se pisan, y funciona aunque
-- las posiciones tengan huecos (p. ej. solo 1 y 3).
-- La miniatura, la huella y el blurhash de la foto nueva quedan en null y
-- los cron los generan en ~1 minuto.
--
-- security invoker: corre con los permisos de quien la llama, así que las
-- políticas de item_photos / items (ser miembro de la tienda) siguen mandando.
-- Solo toca fotos y con_modelo: NUNCA estado, reserva ni venta.

create or replace function public.poner_foto_de_modelo(
  p_item uuid,
  p_storage_path text,
  p_width integer,
  p_height integer,
  p_bytes integer,
  p_hd_path text default null,
  p_hd_width integer default null,
  p_hd_height integer default null,
  p_hd_bytes integer default null
) returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_store uuid;
  v_fotos item_photos[];
  v_quedan item_photos[];
  v_f item_photos;
  v_n integer;
  i integer;
begin
  select store_id into v_store from items where id = p_item and deleted_at is null;
  if v_store is null then
    raise exception 'La prenda no existe o no es de tu tienda';
  end if;

  -- Los archivos tienen que estar en la carpeta de ESTA prenda.
  if p_storage_path not like v_store::text || '/' || p_item::text || '/%'
     or (p_hd_path is not null and p_hd_path not like v_store::text || '/' || p_item::text || '/%') then
    raise exception 'La foto no corresponde a esta prenda';
  end if;

  select coalesce(array_agg(p order by p.position), '{}') into v_fotos
    from item_photos p where p.item_id = p_item;
  v_n := coalesce(array_length(v_fotos, 1), 0);

  -- Las que pasan a las posiciones 2 y 3.
  if v_n >= 3 then
    v_quedan := array[v_fotos[1], v_fotos[v_n]];
  else
    v_quedan := v_fotos;
  end if;

  for i in 1 .. coalesce(array_length(v_quedan, 1), 0) loop
    v_f := v_quedan[i];
    insert into item_photos (item_id, store_id, position, storage_path, width, height, bytes, blurhash, status,
                             hd_path, hd_width, hd_height, hd_bytes, huella, mini_path, thumb_path)
    values (p_item, v_f.store_id, i + 1, v_f.storage_path, v_f.width, v_f.height, v_f.bytes, v_f.blurhash,
            v_f.status, v_f.hd_path, v_f.hd_width, v_f.hd_height, v_f.hd_bytes, v_f.huella, v_f.mini_path,
            v_f.thumb_path)
    on conflict (item_id, position) do update
      set storage_path = excluded.storage_path, width = excluded.width, height = excluded.height,
          bytes = excluded.bytes, blurhash = excluded.blurhash, status = excluded.status,
          hd_path = excluded.hd_path, hd_width = excluded.hd_width, hd_height = excluded.hd_height,
          hd_bytes = excluded.hd_bytes, huella = excluded.huella, mini_path = excluded.mini_path,
          thumb_path = excluded.thumb_path;
  end loop;

  insert into item_photos (item_id, store_id, position, storage_path, width, height, bytes, status,
                           hd_path, hd_width, hd_height, hd_bytes)
  values (p_item, v_store, 1, p_storage_path, p_width, p_height, p_bytes, 'ready',
          p_hd_path, p_hd_width, p_hd_height, p_hd_bytes)
  on conflict (item_id, position) do update
    set storage_path = excluded.storage_path, width = excluded.width, height = excluded.height,
        bytes = excluded.bytes, blurhash = null, status = 'ready', hd_path = excluded.hd_path,
        hd_width = excluded.hd_width, hd_height = excluded.hd_height, hd_bytes = excluded.hd_bytes,
        huella = null, mini_path = null, thumb_path = null;

  update items set con_modelo = true where id = p_item and not con_modelo;
end;
$$;

revoke all on function public.poner_foto_de_modelo(uuid, text, integer, integer, integer, text, integer, integer, integer)
  from public, anon;
grant execute on function public.poner_foto_de_modelo(uuid, text, integer, integer, integer, text, integer, integer, integer)
  to authenticated;
