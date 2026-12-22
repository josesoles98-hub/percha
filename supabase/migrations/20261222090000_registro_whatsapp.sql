-- ═══════════════════════════════════════════════════════════════════════
-- Registro por WhatsApp (22/12/2026)
--
-- Dos entradas, la misma lectura:
--   · el ícono «Registro» del celular (/registro): se suben las fotos;
--   · opcional, el grupo de WhatsApp vía Whapi (abajo).
--
-- El dueño, su novia y la trabajadora reenvían a un grupo interno
-- («Registro») la foto de cada prenda separada o vendida, con un sticker
-- SEPARADO / VENDIDO encima y abajo la talla y el precio. Un número
-- secundario conectado a Whapi.Cloud está en ese grupo: cada foto llega a la
-- Función Edge `registro-whatsapp`, que lee el sticker, reconoce la prenda
-- por la foto y la marca en Percha. Responde en el grupo lo que hizo; si
-- duda, no toca nada y pregunta.
--
--   registro_ajustes: un registro por tienda. `clave` va en el link que se
--     pega en Whapi (así nadie más puede mandar fotos falsas). `grupo_id` se
--     llena solo cuando alguien escribe «activar registro» en el grupo.
--   registro_whatsapp: una fila por foto, con lo que leyó, la prenda, lo que
--     hizo y cómo estaba antes (para Deshacer).
-- ═══════════════════════════════════════════════════════════════════════

create table if not exists public.registro_ajustes (
  store_id     uuid primary key references public.stores(id) on delete cascade,
  activo       boolean not null default true,
  clave        text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  grupo_id     text,
  grupo_nombre text,
  -- Responder en el grupo «✅ #1063 vendida S/126». Apagado = trabaja callado.
  responder    boolean not null default true,
  updated_at   timestamptz not null default now()
);

alter table public.registro_ajustes enable row level security;

create policy registro_ajustes_select on public.registro_ajustes
  for select using (public.is_store_owner(store_id));
create policy registro_ajustes_update on public.registro_ajustes
  for update using (public.is_store_owner(store_id)) with check (public.is_store_owner(store_id));

create table if not exists public.registro_whatsapp (
  id             uuid primary key default gen_random_uuid(),
  store_id       uuid not null references public.stores(id) on delete cascade,
  mensaje_id     text not null,
  chat_id        text,
  autor          text,
  enviado_at     timestamptz not null default now(),
  -- Copia de la foto (item-photos/<tienda>/_registro/…), para verla en Percha.
  foto_path      text,
  -- Lo que leyó la IA en la foto.
  estado_leido   text check (estado_leido in ('vendido', 'separado', 'ninguno')),
  talla_leida    text,
  precio_cents   integer,
  prenda_leida   text,
  item_id        uuid references public.items(id) on delete set null,
  -- Si dudó: la que le pareció más probable («¿Es la #1090? Responde sí»).
  sugerida_id    uuid references public.items(id) on delete set null,
  -- Las prendas que comparó, para elegir la correcta tocando su foto.
  candidatas     uuid[],
  accion       text not null default 'procesando'
                 check (accion in ('procesando', 'vendida', 'separada', 'ya_estaba', 'duda', 'ignorada', 'error')),
  detalle        text,
  -- Cómo estaba la prenda antes de marcarla (status, precio, reserva, venta).
  antes          jsonb,
  despues_status public.item_status,
  -- Id del mensaje con que respondió en el grupo (para entender respuestas a ese mensaje).
  respuesta_id   text,
  deshecho_at    timestamptz,
  created_at     timestamptz not null default now(),
  unique (store_id, mensaje_id)
);

create index if not exists registro_whatsapp_store_idx on public.registro_whatsapp (store_id, created_at desc);
create index if not exists registro_whatsapp_respuesta_idx on public.registro_whatsapp (store_id, respuesta_id);

alter table public.registro_whatsapp enable row level security;

create policy registro_whatsapp_select on public.registro_whatsapp
  for select using (public.is_store_member(store_id));

-- ───────────────────────────────────────────────────────────────────────
-- Deshacer: deja la prenda exactamente como estaba antes de que el registro
-- la marcara. Solo si nadie la cambió después (sigue en el estado que puso
-- el registro). Lo usan la pantalla (miembros de la tienda) y la función
-- (con la clave de administración, cuando alguien responde «no» en el grupo).
-- ───────────────────────────────────────────────────────────────────────
create or replace function public.registro_deshacer(p_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.registro_whatsapp;
  a jsonb;
  actual public.item_status;
begin
  select * into r from public.registro_whatsapp where id = p_id;
  if not found then return 'no existe'; end if;
  if coalesce(auth.role(), '') <> 'service_role' and not public.is_store_member(r.store_id) then
    raise exception 'No autorizado';
  end if;
  if r.deshecho_at is not null then return 'ya deshecho'; end if;
  if r.item_id is null or r.antes is null or r.despues_status is null then return 'nada que deshacer'; end if;

  select status into actual from public.items where id = r.item_id;
  if actual is distinct from r.despues_status then return 'la prenda cambió después'; end if;

  a := r.antes;
  update public.items set
    status                 = (a->>'status')::public.item_status,
    price_cents            = (a->>'price_cents')::integer,
    reserved_at            = (a->>'reserved_at')::timestamptz,
    reserve_days_snapshot  = (a->>'reserve_days_snapshot')::integer,
    reserved_for_name      = a->>'reserved_for_name',
    reserved_for_phone     = a->>'reserved_for_phone',
    reserved_deposit_cents = (a->>'reserved_deposit_cents')::integer,
    sold_at                = (a->>'sold_at')::timestamptz,
    sold_price_cents       = (a->>'sold_price_cents')::integer
  where id = r.item_id;

  update public.registro_whatsapp set deshecho_at = now() where id = p_id;
  return 'ok';
end $$;

revoke all on function public.registro_deshacer(uuid) from public;
grant execute on function public.registro_deshacer(uuid) to authenticated, service_role;

-- AV Club: listo para usar. Falta solo conectar el número en Whapi y
-- escribir «activar registro» en el grupo.
insert into public.registro_ajustes (store_id)
values ('dc922a00-e298-4314-8c37-70233f6f1893')
on conflict (store_id) do nothing;
