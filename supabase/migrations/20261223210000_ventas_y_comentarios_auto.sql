-- ═══════════════════════════════════════════════════════════════════════
-- Vender por Instagram y Facebook, y responder todos los comentarios
--
--   ventas_auto            → en los mensajes de esos dos canales, el agente
--                            ofrece la prenda reconocida y pasa los números
--                            de pago. El comprobante siempre lo revisa la tienda.
--   comentarios_auto       → responde solo los comentarios (anuncios,
--                            publicaciones y reels). Las quejas esperan.
--   comentarios_auto_desde → solo salen solos los comentarios hechos después
--                            de prenderlo: los viejos quedan para revisar.
-- ═══════════════════════════════════════════════════════════════════════

alter table public.agent_settings
  add column if not exists ventas_auto            boolean not null default false,
  add column if not exists comentarios_auto       boolean not null default false,
  add column if not exists comentarios_auto_desde timestamptz;

create or replace function public.marcar_comentarios_auto_desde()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.comentarios_auto and (tg_op = 'INSERT' or not old.comentarios_auto) then
    new.comentarios_auto_desde := now();
  end if;
  return new;
end $$;

drop trigger if exists agent_settings_comentarios_auto on public.agent_settings;
create trigger agent_settings_comentarios_auto
  before insert or update on public.agent_settings
  for each row execute function public.marcar_comentarios_auto_desde();
