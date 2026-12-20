-- ═══════════════════════════════════════════════════════════════════════
-- Canal de WhatsApp de La Visera (19/12/2026)
--
-- Posts programados para el canal «LA VISERA PRIVATE»: gorras con foto,
-- encuestas y sorteos. Cada post lleva un link a su WhatsApp para que le
-- escriban por interno. NADA sale si la dueña no lo aprobó en Más › Canal.
--   estado: pendiente (no sale) · aprobado (sale a su hora) · pausado
--   resultado: lo que hizo el publicador (publicado, vendida, saltado, error)
-- Publica la Función Edge `canal-publicar` (cron cada 5 min) vía Whapi.Cloud
-- con el secreto WHAPI_TOKEN; el ID del canal vive en stores.canal_whatsapp_id.
-- ═══════════════════════════════════════════════════════════════════════

alter table public.stores add column if not exists canal_whatsapp_id text;
alter table public.stores add column if not exists canal_whatsapp_numero text;

create table if not exists public.canal_posts (
  id           uuid primary key default gen_random_uuid(),
  store_id     uuid not null references public.stores(id) on delete cascade,
  cuando       timestamptz not null,
  tipo         text not null check (tipo in ('imagen', 'texto', 'encuesta')),
  -- Gorra de la tienda Shopify (final del link laviserape.com/products/…).
  handle       text,
  -- {precio} y {link} se rellenan al publicar. *texto* = negrita.
  texto        text,
  -- Mensaje que queda escrito al abrir el link (si no, «me interesa la gorra X»).
  link_texto   text,
  titulo       text,
  opciones     text[],
  estado       text not null default 'pendiente' check (estado in ('pendiente', 'aprobado', 'pausado')),
  publicado_at timestamptz,
  resultado    text check (resultado in ('publicado', 'vendida', 'saltado', 'error')),
  error        text,
  created_at   timestamptz not null default now()
);

create index if not exists canal_posts_store_cuando_idx on public.canal_posts (store_id, cuando);

alter table public.canal_posts enable row level security;

create policy canal_posts_select on public.canal_posts
  for select using (public.is_store_owner(store_id));
create policy canal_posts_insert on public.canal_posts
  for insert with check (public.is_store_owner(store_id));
create policy canal_posts_update on public.canal_posts
  for update using (public.is_store_owner(store_id)) with check (public.is_store_owner(store_id));
create policy canal_posts_delete on public.canal_posts
  for delete using (public.is_store_owner(store_id));

-- La Visera: número que recibe los mensajes y la primera semana (21–27/12).
update public.stores set canal_whatsapp_numero = '51938268470'
 where id = '1340f427-4aa8-42b1-81f0-f1b5691c6e1a' and canal_whatsapp_numero is null;

insert into public.canal_posts (store_id, cuando, tipo, handle, texto, link_texto, titulo, opciones)
select '1340f427-4aa8-42b1-81f0-f1b5691c6e1a', v.cuando::timestamptz, v.tipo, v.handle, v.texto, v.link_texto, v.titulo, v.opciones
  from (values
  ('lun-1', '2026-12-21 10:00:00-05', 'imagen', 'supreme-gris-camp-cap', '🧢 *Supreme gris · Camp cap*
Pieza única, como nueva.
S/ {precio}

¿La quiere? Escríbanos aquí 👇
{link}', null, null, null),
  ('lun-2', '2026-12-21 13:00:00-05', 'imagen', 'champion-morada-correas-mostaza', '*Champion morada con correas mostaza*
Un color que no se ve en cualquier lado.
S/ {precio}

Reaccione 🔥 si quiere ver más colores así.
Para pedirla 👇
{link}', null, null, null),
  ('lun-3', '2026-12-21 19:00:00-05', 'imagen', 'red-sox-verde-salvia-47', '*Red Sox verde salvia · ''47*
S/ {precio}

🎄 Los pedidos de hoy salen mañana martes, nuestro último despacho antes de Navidad.
¿Se la separamos? 👇
{link}', null, null, null),
  ('mar-1', '2026-12-22 11:00:00-05', 'encuesta', null, null, null, '🎁 ¿Qué gorra regalaría esta Navidad?', array['Yankees / Dodgers','Nike / Adidas','The North Face','Bucket hat']::text[]),
  ('mar-2', '2026-12-22 18:00:00-05', 'imagen', 'yankees-camel-ny-blanco', '*Yankees camel · NY blanco*
El tono que combina con todo.
S/ {precio}

¿Le interesa? 👇
{link}', null, null, null),
  ('mie-1', '2026-12-23 11:00:00-05', 'imagen', 'the-north-face-beige', '*The North Face beige*
Original, pieza única.
S/ {precio}

¿Se la reservamos con S/ 10? 👇
{link}', null, null, null),
  ('mie-2', '2026-12-23 18:00:00-05', 'imagen', 'nike-golf-blanca-parche', '*Nike Golf blanca con parche*
S/ {precio}

✨ Entra en la promo: 2 gorras por S/ 99 hasta el 31/12.
¿Cuál sería su pareja? Escríbanos 👇
{link}', null, null, null),
  ('jue-flash', '2026-12-24 12:00:00-05', 'imagen', 'bape-bucket-azul-shark', '⚡ *FLASH DE NOCHEBUENA*
*BAPE bucket azul Shark*
Precio normal S/ {precio}. Hoy S/ 79 para la *primera persona* que nos escriba *MÍA* al interno.

Una sola pieza 👇
{link}', 'MÍA - BAPE bucket', null, null),
  ('vie-sorteo', '2026-12-25 11:00:00-05', 'texto', null, '🎄 Feliz Navidad de parte de La Visera.

Para celebrarlo, *sorteamos una gorra a su elección* (hasta S/ 69).

Para participar:
1. Siga este canal
2. Escríbanos *SORTEO* al interno 👇
{link}

Anunciamos al ganador el domingo 27 a las 8 pm aquí en el canal. ¿Se anima?', 'SORTEO', null, null),
  ('sab-1', '2026-12-26 11:00:00-05', 'imagen', 'dodgers-azul-royal', '*Dodgers azul royal*
S/ {precio}

Próximo despacho: martes 29. ¿Se la separamos? 👇
{link}', null, null, null),
  ('sab-2', '2026-12-26 18:00:00-05', 'imagen', 'yankees-naranja', '*Yankees naranja*
Para quien no pasa desapercibido.
S/ {precio}

Reaccione 🔥 si se atreve con este color.
Para pedirla 👇
{link}', null, null, null),
  ('sab-encuesta', '2026-12-26 20:00:00-05', 'encuesta', null, null, null, '¿Qué quiere ver en el próximo drop? 👀', array['MLB (Yankees, Dodgers)','Nike / Adidas','Bucket hats','Premium (TNF, Supreme)']::text[]),
  ('dom-recordatorio', '2026-12-27 17:00:00-05', 'texto', null, '⏰ Últimas horas para entrar al sorteo de Navidad.
Escríbanos *SORTEO* al interno antes de las 7:30 pm 👇
{link}

A las 8 pm anunciamos al ganador. ¡Suerte!', 'SORTEO', null, null)
  ) as v(clave, cuando, tipo, handle, texto, link_texto, titulo, opciones)
 where exists (select 1 from public.stores where id = '1340f427-4aa8-42b1-81f0-f1b5691c6e1a')
   and not exists (select 1 from public.canal_posts where store_id = '1340f427-4aa8-42b1-81f0-f1b5691c6e1a');

-- Publicador: cada 5 minutos.
do $$
begin
  perform cron.unschedule('canal-publicar') where exists (select 1 from cron.job where jobname = 'canal-publicar');
  perform cron.schedule(
    'canal-publicar',
    '*/5 * * * *',
    $cron$
      select net.http_post(
        url     := 'https://kygwgushdpishqrceygu.supabase.co/functions/v1/canal-publicar',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key')
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 140000
      )
    $cron$
  );
exception when others then
  raise notice 'No se pudo programar canal-publicar (%).', sqlerrm;
end $$;
