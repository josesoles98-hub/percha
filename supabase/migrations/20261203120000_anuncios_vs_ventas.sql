-- ───────────────────────────────────────────────────────────────────────
-- Anuncios vs ventas (pedido de la dueña, 03/12/2026).
--
-- A. orders.origen: lo que el cliente marca en «¿Cómo nos conociste?» al
--    registrar su pedido (opcional; null = no respondió).
-- B. semana_anuncios: una fila por semana (lunes) con lo que la dueña
--    copia del Administrador de anuncios y de WhatsApp: gasto en Meta,
--    personas que tocaron «Unirme» y cuántos participantes tienen sus grupos.
-- C. meta_compras: registro de cada aviso «Compra» mandado a Meta
--    (API de conversiones). Sirve para no mandar dos veces el mismo pedido
--    y para ver si Meta lo aceptó. Solo se manda si la tienda lo activa
--    (stores.meta_capi_activo) y existe el secreto META_CAPI_TOKEN.
-- ───────────────────────────────────────────────────────────────────────

alter table public.orders
  add column if not exists origen text
  check (origen in ('anuncio', 'grupo', 'amigo', 'tiktok', 'otro'));

create table if not exists public.semana_anuncios (
  store_id                uuid not null references public.stores(id) on delete cascade,
  semana                  date not null check (extract(isodow from semana) = 1),
  gasto_meta_cents        integer check (gasto_meta_cents >= 0),
  unirme                  integer check (unirme >= 0),
  miembros_grupo_anuncio  integer check (miembros_grupo_anuncio >= 0),
  miembros_otros          integer check (miembros_otros >= 0),
  updated_at              timestamptz not null default now(),
  primary key (store_id, semana)
);

alter table public.semana_anuncios enable row level security;

create policy semana_anuncios_select on public.semana_anuncios
  for select using (public.is_store_owner(store_id));
create policy semana_anuncios_insert on public.semana_anuncios
  for insert with check (public.is_store_owner(store_id));
create policy semana_anuncios_update on public.semana_anuncios
  for update using (public.is_store_owner(store_id))
  with check (public.is_store_owner(store_id));
create policy semana_anuncios_delete on public.semana_anuncios
  for delete using (public.is_store_owner(store_id));

alter table public.stores
  add column if not exists meta_pixel_id text,
  add column if not exists meta_capi_activo boolean not null default false;

create table if not exists public.meta_compras (
  order_id    uuid primary key references public.orders(id) on delete cascade,
  store_id    uuid not null references public.stores(id) on delete cascade,
  estado      text not null,
  respuesta   jsonb,
  created_at  timestamptz not null default now()
);

alter table public.meta_compras enable row level security;

create policy meta_compras_select on public.meta_compras
  for select using (public.is_store_owner(store_id));

-- Píxel de la landing del Club VIP (el mismo que usa el catálogo). El envío
-- queda APAGADO hasta que la dueña lo active.
update public.stores
   set meta_pixel_id = '2797109057354100'
 where id = 'dc922a00-e298-4314-8c37-70233f6f1893'
   and meta_pixel_id is null;
