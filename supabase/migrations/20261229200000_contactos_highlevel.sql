-- Contactos traídos de HighLevel (29/12/2026).
--
-- El dueño decidió dejar HighLevel y que Percha sea su CRM. Antes de cancelar
-- se copian aquí todos los contactos de la sub-cuenta, con sus etiquetas, tal
-- cual vienen (columna `datos`), para no perder nada. `customer_id` enlaza el
-- contacto con el cliente de Percha que tiene el mismo celular (si compró).
--
-- Lo llena la Función Edge `importar-highlevel` (solo con la clave de
-- administración). La app solo lee.

create table if not exists public.hl_contactos (
  store_id uuid not null references public.stores(id) on delete cascade,
  hl_contact_id text not null,
  nombre text,
  telefono text,
  email text,
  etiquetas text[] not null default '{}',
  fuente text,
  creado_en_hl timestamptz,
  customer_id uuid references public.customers(id) on delete set null,
  datos jsonb not null default '{}'::jsonb,
  importado_at timestamptz not null default now(),
  primary key (store_id, hl_contact_id)
);

create index if not exists hl_contactos_telefono on public.hl_contactos (store_id, telefono);
create index if not exists hl_contactos_cliente on public.hl_contactos (customer_id);

alter table public.hl_contactos enable row level security;

drop policy if exists "contactos highlevel: leer" on public.hl_contactos;
create policy "contactos highlevel: leer" on public.hl_contactos
  for select to authenticated using (public.is_store_member(store_id));
