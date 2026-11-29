-- ═══════════════════════════════════════════════════════════════════════
-- Agente de comentarios de los ANUNCIOS de Meta (Facebook e Instagram)
--
-- Los comentarios de los anuncios no llegan a HighLevel, así que la Función
-- Edge `comentarios-anuncios` los lee directo de Meta (API Graph) cada
-- 2 minutos: mira los anuncios activos de la cuenta publicitaria, trae los
-- comentarios nuevos y le pide a Claude una respuesta pública corta + un
-- mensaje privado (DM) siguiendo las reglas de comentarios de la tienda.
--
-- Quedan como BORRADOR en `ad_comments`; la dueña los ve en Chats →
-- Comentarios y toca "Enviar" (la Función Edge `chats` publica la respuesta
-- y manda el DM).
--
-- La llave de Meta (token de un usuario del sistema) vive como secreto de
-- las Funciones Edge: META_TOKEN. Nunca en estas tablas.
-- ═══════════════════════════════════════════════════════════════════════

alter table public.agent_settings
  add column if not exists comentarios_activo   boolean not null default false,
  add column if not exists comentarios_reglas   text    not null default '',
  add column if not exists meta_page_id         text,
  add column if not exists meta_ig_user_id      text,
  -- Sin "act_". Si queda vacío, se usa la primera cuenta publicitaria que vea la llave.
  add column if not exists meta_ad_account_id   text;

create table if not exists public.ad_comments (
  id               uuid primary key default extensions.uuid_generate_v4(),
  store_id         uuid not null references public.stores(id) on delete cascade,
  platform         text not null check (platform in ('facebook', 'instagram')),
  comment_id       text not null,
  -- Publicación del anuncio (FB: id de la historia · IG: id del medio).
  post_id          text not null,
  ad_id            text,
  ad_name          text,
  author_name      text,
  author_id        text,
  message          text not null default '',
  commented_at     timestamptz not null,

  -- Lo que propone el agente.
  responder        boolean not null default true,
  public_reply     text,
  private_message  text,
  note             text,

  status           text not null default 'nuevo'
    check (status in ('nuevo', 'pending', 'sent', 'discarded', 'error')),
  auto_sent        boolean not null default false,
  final_public     text,
  final_private    text,
  error            text,
  created_at       timestamptz not null default now(),
  decided_at       timestamptz,

  unique (store_id, comment_id)
);

create index if not exists ad_comments_pending_idx
  on public.ad_comments (store_id, status, commented_at desc);

alter table public.ad_comments enable row level security;

drop policy if exists ad_comments_select on public.ad_comments;
create policy ad_comments_select on public.ad_comments
  for select using (public.is_store_member(store_id));

-- AV Club: su página de Facebook e Instagram (los mismos conectados en HighLevel).
update public.agent_settings
set meta_page_id    = coalesce(meta_page_id, '127415377132593'),
    meta_ig_user_id = coalesce(meta_ig_user_id, '17841448591121434'),
    -- Reglas iniciales (la dueña las corrige en Agente → Ajustes).
    comentarios_reglas = case when comentarios_reglas = '' then $reglas$## Cómo respondemos los comentarios de los anuncios
- Respuesta pública: 1 renglón, cálida, en plural ("te escribimos"), máximo 1 emoji. NUNCA precios ni disponibilidad en público.
- Mensaje privado (DM): solo a quien pregunta algo o quiere comprar. Ahí sí va la info para comprar.

## Según lo que comentan
- Pregunta precio, talla, "info", "disponible?", "quiero", "cómo compro", "envían a…":
  Público: "¡Te escribimos al DM! ☺️"
  Privado: "¡Hola! Gracias por comentar 🤍 Somos American Vintage Club 🇺🇸, ropa americana vintage original. Publicamos todas las prendas primero en nuestro grupo VIP de WhatsApp: https://services.msgsndr.com/urls/l/cN8FlCZFOb
  Ahí encuentras todas las prendas con sus precios y tallas ✨ ¿Cómo comprar? Nos mandas la captura de la prenda que te gustó, la separas con S/10 y tienes 5 días para completar el pago. Enviamos a todo el Perú por Shalom 📦"
  Si preguntó algo concreto (envío a su ciudad, contraentrega), respóndelo en una línea con lo que diga el cerebro dentro del DM.
  NUNCA le preguntes qué prenda o talla busca ni le pidas capturas: todo (prendas, precios y tallas) lo encuentra en el grupo VIP. El DM termina invitándolo a unirse al grupo.
- Elogios ("qué lindo", "🔥", "😍"): público "¡Gracias! 🤍" y sin DM.
- Solo etiqueta a un amigo o menciona a alguien: no responder.
- Quejas, insultos, "estafa", spam u otros negocios: no responder y deja una nota para la dueña.$reglas$ else comentarios_reglas end
where store_id = 'dc922a00-e298-4314-8c37-70233f6f1893';

-- ═══════════════════════════════════════════════════════════════════════
-- Cron: cada 2 minutos. Sin la llave de Meta la función no hace nada.
-- ═══════════════════════════════════════════════════════════════════════
do $$
begin
  perform cron.unschedule('comentarios-anuncios')
  where exists (select 1 from cron.job where jobname = 'comentarios-anuncios');

  perform cron.schedule(
    'comentarios-anuncios',
    '*/2 * * * *',
    $cron$
      select net.http_post(
        url     := 'https://kygwgushdpishqrceygu.supabase.co/functions/v1/comentarios-anuncios',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key')
        ),
        body := '{}'::jsonb
      )
    $cron$
  );
exception when others then
  raise notice 'pg_cron/pg_net no disponible (%).', sqlerrm;
end $$;
