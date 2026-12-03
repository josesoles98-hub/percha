-- Botón «Agente responde solo / en pausa» (pedido 03/12/2026: «hay veces que
-- nos cruzamos»). Cualquiera del equipo de la tienda puede prenderlo o
-- apagarlo; el resto de los ajustes del agente siguen siendo solo de la dueña.
create or replace function public.cambiar_agente_auto(p_store uuid, p_encendido boolean)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_store_member(p_store) then
    raise exception 'No perteneces a esta tienda';
  end if;
  update public.agent_settings
     set auto_reply = p_encendido, updated_at = now()
   where store_id = p_store;
  return p_encendido;
end;
$$;

revoke all on function public.cambiar_agente_auto(uuid, boolean) from public;
grant execute on function public.cambiar_agente_auto(uuid, boolean) to authenticated;
