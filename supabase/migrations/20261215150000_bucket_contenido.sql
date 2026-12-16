-- Imágenes finales de la oficina de contenido (las arma el celular con canvas)
-- para programarlas en Instagram vía Metricool, que necesita un link público.
insert into storage.buckets (id, name, public) values ('contenido', 'contenido', true)
on conflict (id) do update set public = true;

-- La dueña sube a la carpeta de su tienda: contenido/{store_id}/...
create policy contenido_subir on storage.objects for insert to authenticated
  with check (bucket_id = 'contenido' and public.is_store_owner(((storage.foldername(name))[1])::uuid));
create policy contenido_reemplazar on storage.objects for update to authenticated
  using (bucket_id = 'contenido' and public.is_store_owner(((storage.foldername(name))[1])::uuid));
-- Reemplazar (upsert) necesita poder leer la fila.
create policy contenido_ver on storage.objects for select to authenticated
  using (bucket_id = 'contenido' and public.is_store_owner(((storage.foldername(name))[1])::uuid));
