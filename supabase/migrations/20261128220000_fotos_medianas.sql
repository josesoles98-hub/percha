-- ═══════════════════════════════════════════════════════════════════════
-- Copia mediana de cada foto (para cuadrículas y catálogo)
--
-- La cuadrícula del inventario y el catálogo mostraban la foto normal
-- (1280 px, ~230 KB): 30 tarjetas eran ~7 MB y, como las URLs firmadas
-- cambian en cada visita, el celular las volvía a bajar todas cada vez.
--
-- Ahora cada foto tiene además una copia mediana (hasta 540×720, ~45 KB) en
-- un bucket PÚBLICO: la URL es fija, así que el celular y la red de Supabase
-- la guardan en caché y la segunda vez aparece al instante.
--
--   · Las fotos normal y HD NO se tocan: siguen privadas y con su calidad.
--   · Público = solo estas copias chicas, las mismas fotos que ya se mandan
--     a los grupos. La ruta lleva dos UUID: no se puede adivinar.
--   · La Función Edge fotos-medianas las genera sola (cada minuto, las que
--     falten). Mientras una foto no tiene copia mediana se usa la normal.
-- ═══════════════════════════════════════════════════════════════════════

alter table public.item_photos add column if not exists thumb_path text;

comment on column public.item_photos.thumb_path is
  'Copia mediana (≤540×720) en el bucket público item-thumbs. null = falta generarla; ''x'' = no se pudo.';

create index if not exists item_photos_sin_thumb_idx
  on public.item_photos (created_at desc)
  where thumb_path is null;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('item-thumbs', 'item-thumbs', true, 1048576, array['image/jpeg', 'image/webp'])
on conflict (id) do update
  set public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
-- Leer no necesita política (bucket público). Escribir solo lo hace la
-- Función Edge con la clave de servicio: no hay políticas de escritura.

-- ── Si cambia la foto, sus copias derivadas dejan de valer ──────────────
-- Reemplazar una foto cambia storage_path (cada subida tiene nombre propio).
-- La copia mediana, la miniatura y la huella eran de la foto anterior: se
-- vacían para que las funciones las vuelvan a generar. Si la misma
-- sentencia ya trae valores nuevos (p. ej. al reordenar fotos), se respetan.
create or replace function public.item_photos_copias_al_dia()
returns trigger
language plpgsql
as $$
begin
  if new.storage_path is distinct from old.storage_path then
    if new.thumb_path is not distinct from old.thumb_path then new.thumb_path := null; end if;
    if new.mini_path  is not distinct from old.mini_path  then new.mini_path  := null; end if;
    if new.huella     is not distinct from old.huella     then new.huella     := null; end if;
  end if;
  return new;
end $$;

drop trigger if exists item_photos_copias_al_dia on public.item_photos;
create trigger item_photos_copias_al_dia
  before update on public.item_photos
  for each row execute function public.item_photos_copias_al_dia();

-- ── La vista entrega la copia mediana y lo que la IA vio en la foto ─────
-- (ai_tipo / ai_desc: para ordenar el inventario por tipo de prenda y que
-- el buscador encuentre "polera gris nike").
create or replace view public.items_view
with (security_invoker = true)
as
select
  i.id,
  i.store_id,
  i.code,
  i.name,
  i.description,
  i.price_cents,
  i.cost_cents,
  i.status,
  i.brand_id,
  i.size_id,
  i.category_id,
  i.color_id,

  -- Estado efectivo: corrige al vuelo las reservas ya vencidas
  case
    when i.status = 'reserved' and i.reserve_expires_at <= now()
    then 'available'::public.item_status
    else i.status
  end as effective_status,

  i.reserved_at,
  i.reserve_expires_at,
  i.reserved_for_name,
  i.reserved_for_phone,

  -- Días que faltan para vencer (0 = vence hoy, null = no reservada)
  case
    when i.status = 'reserved' and i.reserve_expires_at > now()
    then ceil(extract(epoch from (i.reserve_expires_at - now())) / 86400.0)::int
    when i.status = 'reserved'
    then 0
  end as days_left,

  i.sold_at,
  i.sold_price_cents,
  i.share_count,
  i.created_by,
  i.created_at,
  i.updated_at,

  b.name  as brand_name,
  s.label as size_label,
  c.name  as category_name,
  c.emoji as category_emoji,
  co.name as color_name,
  co.hex  as color_hex,

  (
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'path',     p.storage_path,
          'position', p.position,
          'blurhash', p.blurhash,
          'status',   p.status,
          'thumb',    nullif(p.thumb_path, 'x'),
          'width',    p.width,
          'height',   p.height
        ) order by p.position
      ),
      '[]'::jsonb
    )
    from public.item_photos p
    where p.item_id = i.id
  ) as photos,

  i.reserved_deposit_cents,
  i.gender,
  i.customer_id,
  i.con_modelo,
  i.ai_tipo,
  i.ai_desc

from public.items i
left join public.brands     b  on b.id  = i.brand_id
left join public.sizes      s  on s.id  = i.size_id
left join public.categories c  on c.id  = i.category_id
left join public.colors     co on co.id = i.color_id
where i.deleted_at is null;

-- ── Resumen del inventario por tipo de prenda ───────────────────────────
-- Una sola consulta para pintar las pestañas "Poleras 103 · Polos 71 …" y
-- saber cuántas faltan de precio/talla en cada una.
create or replace function public.inventario_por_tipo(p_store_id uuid)
returns table (
  tipo        text,
  total       int,
  disponibles int,
  reservadas  int,
  vendidas    int,
  por_completar int,
  con_modelo  int
)
language sql
stable
security invoker
set search_path = public
as $$
  select coalesce(v.ai_tipo, 'otro') as tipo,
         count(*)::int,
         count(*) filter (where v.effective_status = 'available')::int,
         count(*) filter (where v.effective_status = 'reserved')::int,
         count(*) filter (where v.effective_status = 'sold')::int,
         count(*) filter (where v.effective_status = 'available'
                            and (v.price_cents = 0 or v.size_id is null))::int,
         count(*) filter (where v.con_modelo)::int
  from public.items_view v
  where v.store_id = p_store_id
  group by 1
  order by 2 desc;
$$;

grant execute on function public.inventario_por_tipo(uuid) to authenticated;

-- ── La función corre sola cada minuto ───────────────────────────────────
do $$
begin
  perform cron.unschedule('fotos-medianas')
  where exists (select 1 from cron.job where jobname = 'fotos-medianas');

  perform cron.schedule(
    'fotos-medianas',
    '* * * * *',
    $cron$
      select net.http_post(
        url     := 'https://kygwgushdpishqrceygu.supabase.co/functions/v1/fotos-medianas',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key')
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 55000
      )
    $cron$
  );
exception when others then
  raise notice 'No se pudo programar fotos-medianas (%).', sqlerrm;
end $$;
