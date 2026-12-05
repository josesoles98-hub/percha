-- ───────────────────────────────────────────────────────────────────────
-- Reservas vencidas: ya NO vuelven solas al catálogo (pedido 04/12/2026).
-- La dueña vio prendas pagadas que reaparecían disponibles porque olvidó
-- marcarlas. Ahora una reserva vencida se queda reservada (fuera del
-- catálogo) y aparece en «Reservas vencidas» para que ella decida:
-- vendida o disponible.
-- ───────────────────────────────────────────────────────────────────────

alter table public.items add column if not exists reserva_vencida_avisada_at timestamptz;

-- El job ya no cambia el estado: solo avisa una vez por reserva.
create or replace function public.expire_reservations()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer := 0;
begin
  with vencidas as (
    update public.items
       set reserva_vencida_avisada_at = now()
     where status = 'reserved'
       and reserve_expires_at <= now()
       and deleted_at is null
       and (reserva_vencida_avisada_at is null or reserva_vencida_avisada_at < reserved_at)
    returning id, store_id, code, name, reserved_for_name
  )
  insert into public.notifications (store_id, item_id, type, title, body)
  select
    store_id,
    id,
    'reservation_expired',
    'Reserva vencida: ¿pagó?',
    coalesce(name, code) || ' venció' ||
      case when reserved_for_name is not null
           then ' (reservada para ' || reserved_for_name || ')'
           else '' end ||
      '. Sigue fuera del catálogo hasta que la marques vendida o disponible.'
  from vencidas;

  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- La vista ya no «corrige» las vencidas a disponible.
create or replace view public.items_view with (security_invoker = true) as
 SELECT i.id,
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
        i.status AS effective_status,
    i.reserved_at,
    i.reserve_expires_at,
    i.reserved_for_name,
    i.reserved_for_phone,
        CASE
            WHEN i.status = 'reserved'::item_status AND i.reserve_expires_at > now() THEN ceil(EXTRACT(epoch FROM i.reserve_expires_at - now()) / 86400.0)::integer
            WHEN i.status = 'reserved'::item_status THEN 0
            ELSE NULL::integer
        END AS days_left,
    i.sold_at,
    i.sold_price_cents,
    i.share_count,
    i.created_by,
    i.created_at,
    i.updated_at,
    b.name AS brand_name,
    s.label AS size_label,
    c.name AS category_name,
    c.emoji AS category_emoji,
    co.name AS color_name,
    co.hex AS color_hex,
    ( SELECT COALESCE(jsonb_agg(jsonb_build_object('path', p.storage_path, 'position', p."position", 'blurhash', p.blurhash, 'status', p.status, 'thumb', NULLIF(p.thumb_path, 'x'::text), 'width', p.width, 'height', p.height) ORDER BY p."position"), '[]'::jsonb) AS "coalesce"
           FROM item_photos p
          WHERE p.item_id = i.id) AS photos,
    i.reserved_deposit_cents,
    i.gender,
    i.customer_id,
    i.con_modelo,
    i.ai_tipo,
    i.ai_desc
   FROM items i
     LEFT JOIN brands b ON b.id = i.brand_id
     LEFT JOIN sizes s ON s.id = i.size_id
     LEFT JOIN categories c ON c.id = i.category_id
     LEFT JOIN colors co ON co.id = i.color_id
  WHERE i.deleted_at IS NULL;
