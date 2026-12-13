-- Premio del registro (12/12/2026). Al terminar de registrar su compra, el
-- cliente ve unas gorras elegidas por la dueña a un precio especial
-- («Desbloqueaste una gorra a S/49.90»), para sumarla a su mismo paquete.
--   items.en_premio            → la dueña la marcó en Más › Premio del registro
--   stores.premio_precio_cents → el precio especial (por defecto S/49.90)

alter table public.items add column if not exists en_premio boolean not null default false;
alter table public.stores add column if not exists premio_precio_cents integer not null default 4990
  check (premio_precio_cents >= 0);

create index if not exists items_en_premio_idx on public.items (store_id) where en_premio;

-- Lo lee el formulario público de registro (sin sesión). Solo devuelve las
-- gorras marcadas que siguen disponibles: si se venden o reservan, salen
-- solas del premio, y si no queda ninguna, el premio no aparece.
create or replace function public.premio_registro(p_store uuid)
returns table (
  id uuid,
  code text,
  marca text,
  precio_normal_cents integer,
  premio_cents integer,
  simbolo text,
  thumb_path text
)
language sql
stable
security definer
set search_path = public
as $$
  select i.id, i.code, b.name, i.price_cents, s.premio_precio_cents, s.currency_symbol, p.thumb_path
    from public.items i
    join public.stores s on s.id = i.store_id
    left join public.brands b on b.id = i.brand_id
    left join public.item_photos p on p.item_id = i.id and p.position = 1
   where i.store_id = p_store
     and i.en_premio
     and i.status = 'available'
     and i.deleted_at is null
   order by i.price_cents desc, i.code;
$$;

grant execute on function public.premio_registro(uuid) to anon, authenticated;
