-- CRM de clientes (29/12/2026). Paso 2 de dejar HighLevel: la sección
-- Clientes de Percha pasa a ser el CRM.
--
--   · customers.etiquetas  → etiquetas libres que pone el dueño (VIP, acumula…).
--   · clientes_crm (vista) → cada cliente con sus pedidos, primera y última
--     compra y de dónde llegó. Lo "recurrente", "dormido" o "nuevo" NO se guarda:
--     se calcula de los pedidos, así nunca queda desactualizado.
--   · crm_resumen()        → los números de arriba de la pantalla, en una sola ida.
--   · Un contacto de HighLevel deja de ser "interesado" solo, cuando se crea
--     (o se corrige) un cliente con su mismo celular.

alter table public.customers
  add column if not exists etiquetas text[] not null default '{}';

-- De las etiquetas de HighLevel solo se copia la que es decisión del dueño.
-- Las demás (comprador, cliente-recurrente, registrado, separado…) son estados
-- que Percha ya sabe por los pedidos.
update public.customers c
   set etiquetas = array['acumula']
 where c.etiquetas = '{}'
   and exists (
     select 1 from public.hl_contactos h
      where h.customer_id = c.id and 'acumula' = any (h.etiquetas)
   );

create or replace view public.clientes_crm
with (security_invoker = true) as
select
  c.id,
  c.store_id,
  c.full_name,
  c.doc_type,
  c.doc_number,
  c.phone,
  c.notes,
  c.etiquetas,
  c.created_at,
  coalesce(o.pedidos, 0)::int as pedidos,
  o.primera_compra,
  o.ultima_compra,
  -- Lo que dijo el cliente al registrarse manda. Si no dijo nada y HighLevel
  -- lo trajo de un anuncio, vale eso.
  coalesce(
    o.origen,
    case when exists (
      select 1 from public.hl_contactos h
       where h.customer_id = c.id
         and ('anuncio-meta' = any (h.etiquetas)
              or h.datos -> 'attributionSource' ->> 'sessionSource' = 'Paid Social')
    ) then 'anuncio' end
  ) as origen
from public.customers c
left join lateral (
  select
    count(*) as pedidos,
    min(p.created_at) as primera_compra,
    max(p.created_at) as ultima_compra,
    (array_agg(p.origen order by p.created_at) filter (where p.origen is not null))[1] as origen
  from public.orders p
  where p.customer_id = c.id and p.status <> 'cancelled'
) o on true;

grant select on public.clientes_crm to authenticated;

create or replace function public.crm_resumen(p_store uuid)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  select jsonb_build_object(
    'clientes', count(*),
    'recurrentes', count(*) filter (where pedidos >= 2),
    'una_compra', count(*) filter (where pedidos = 1),
    'dormidos', count(*) filter (where pedidos >= 1 and ultima_compra < now() - interval '30 days'),
    'nuevos', count(*) filter (where primera_compra > now() - interval '30 days'),
    'anuncio', count(*) filter (where origen = 'anuncio'),
    'interesados', (
      select count(*) from hl_contactos h
       where h.store_id = p_store and h.customer_id is null
         and (h.nombre is not null or h.telefono is not null)
    ),
    'etiquetas', (
      select coalesce(jsonb_agg(t.e order by t.n desc, t.e), '[]'::jsonb)
        from (
          select e, count(*) as n
            from customers k, unnest(k.etiquetas) as e
           where k.store_id = p_store
           group by e
        ) t
    )
  )
  from clientes_crm
  where store_id = p_store;
$$;

grant execute on function public.crm_resumen(uuid) to authenticated;

-- Cuando alguien de la lista de interesados compra, sale de la lista solo.
-- Nunca debe frenar la creación de un cliente: si algo falla aquí, se ignora.
create or replace function public.enlazar_contacto_hl()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  cel text := right(regexp_replace(coalesce(new.phone, ''), '\D', '', 'g'), 9);
begin
  if length(cel) = 9 then
    begin
      update hl_contactos h
         set customer_id = new.id
       where h.store_id = new.store_id
         and h.customer_id is null
         and right(h.telefono, 9) = cel;
    exception when others then
      null;
    end;
  end if;
  return new;
end;
$$;

drop trigger if exists customers_enlazar_contacto_hl on public.customers;
create trigger customers_enlazar_contacto_hl
  after insert or update of phone on public.customers
  for each row execute function public.enlazar_contacto_hl();
