-- Oficina de contenido (15/12/2026): agentes que sacan contenido para las
-- redes de la tienda.
--   · Cazador: lee las últimas publicaciones de las cuentas referentes
--     (Instagram, vía Apify) y se queda con las que rindieron muy por encima
--     de lo normal de esa cuenta.
--   · Guionista: convierte esos formatos virales en guiones de video (tomas
--     de prendas + voz en off) con prendas reales de Percha.
--   · Diseñador: propone carruseles, memes e historias que la app arma con
--     las fotos reales (sin imágenes inventadas por IA).
-- NADA se publica solo: cada pieza espera a que la dueña la apruebe en /contenido.

-- ── Ajustes ─────────────────────────────────────────────────────────────
create table if not exists public.ajustes_contenido (
  store_id      uuid primary key references public.stores(id) on delete cascade,
  activo        boolean not null default true,
  -- Usuarios de Instagram sin @.
  referentes    text[] not null default '{}',
  -- Usuario de Instagram de la tienda (firma de las imágenes), sin @.
  usuario_instagram text,
  -- Cómo habla y qué es la marca (la «esencia» que se copia en todo).
  esencia       text not null default '',
  -- Cuántos guiones de video y cuántas publicaciones por tanda.
  videos_por_tanda        integer not null default 3,
  publicaciones_por_tanda integer not null default 3,
  updated_at    timestamptz not null default now()
);

alter table public.ajustes_contenido enable row level security;

create policy ajustes_contenido_select on public.ajustes_contenido
  for select using (public.is_store_owner(store_id));
create policy ajustes_contenido_update on public.ajustes_contenido
  for update using (public.is_store_owner(store_id))
  with check (public.is_store_owner(store_id));

-- ── Tendencias (lo que encontró el cazador) ─────────────────────────────
create table if not exists public.tendencias_contenido (
  id            uuid primary key default gen_random_uuid(),
  store_id      uuid not null references public.stores(id) on delete cascade,
  red           text not null default 'instagram',
  cuenta        text not null,
  url           text not null,
  -- reel | carrusel | foto
  formato       text,
  texto         text,
  vistas        integer,
  likes         integer,
  comentarios   integer,
  seguidores    integer,
  -- Cuántas veces rindió por encima de lo normal de esa cuenta (2 = el doble).
  puntaje       numeric,
  portada_url   text,
  publicado_at  timestamptz,
  -- Lo que dijo el guionista: por qué funcionó, gancho, formato.
  analisis      jsonb,
  created_at    timestamptz not null default now(),
  unique (store_id, url)
);

create index if not exists tendencias_contenido_store
  on public.tendencias_contenido (store_id, created_at desc);

alter table public.tendencias_contenido enable row level security;

create policy tendencias_contenido_select on public.tendencias_contenido
  for select using (public.is_store_owner(store_id));

-- ── Tandas (cada vez que trabaja la oficina) ────────────────────────────
create table if not exists public.tandas_contenido (
  id          uuid primary key default gen_random_uuid(),
  store_id    uuid not null references public.stores(id) on delete cascade,
  resumen     text,
  -- Avisos honestos: «sin clave de Apify», «pocas tendencias nuevas», etc.
  notas       text[],
  error       text,
  costo_usd   numeric,
  created_at  timestamptz not null default now()
);

create index if not exists tandas_contenido_store
  on public.tandas_contenido (store_id, created_at desc);

alter table public.tandas_contenido enable row level security;

create policy tandas_contenido_select on public.tandas_contenido
  for select using (public.is_store_owner(store_id));

-- ── Piezas (lo que la dueña aprueba o descarta) ─────────────────────────
create table if not exists public.piezas_contenido (
  id             uuid primary key default gen_random_uuid(),
  tanda_id       uuid references public.tandas_contenido(id) on delete cascade,
  store_id       uuid not null references public.stores(id) on delete cascade,
  -- video | carrusel | meme | historia
  tipo           text not null,
  titulo         text not null,
  -- En qué publicación viral se inspiró (si hay).
  tendencia_id   uuid references public.tendencias_contenido(id) on delete set null,
  -- Guion, diapositivas, textos y captions (ver la función oficina-contenido).
  datos          jsonb not null default '{}',
  -- Las prendas que salen, con foto para armar la imagen.
  prendas        jsonb not null default '[]',
  -- borrador | aprobada | descartada | publicada
  estado         text not null default 'borrador',
  decidido_at    timestamptz,
  created_at     timestamptz not null default now()
);

create index if not exists piezas_contenido_store
  on public.piezas_contenido (store_id, created_at desc);

alter table public.piezas_contenido enable row level security;

create policy piezas_contenido_select on public.piezas_contenido
  for select using (public.is_store_owner(store_id));
-- Aprobar / descartar / marcar publicada: la dueña cambia solo el estado.
create policy piezas_contenido_update on public.piezas_contenido
  for update using (public.is_store_owner(store_id))
  with check (public.is_store_owner(store_id));

-- ── AV Club ─────────────────────────────────────────────────────────────
insert into public.ajustes_contenido (store_id, usuario_instagram, referentes, esencia)
values (
  'dc922a00-e298-4314-8c37-70233f6f1893',
  'americanvintage.club',
  array['vindays.pe', 'americansale', 'pragmatic.tm', 'elgarajevip', 'moscu.arg'],
  'AV Club (American Vintage): ropa americana de segunda, seleccionada a mano, en Perú. '
  'Se vende por un grupo VIP de WhatsApp: separas con S/10 y enviamos a todo el Perú por Shalom. '
  'Precios de S/30 a S/70 aprox. Marcas americanas (Tommy, Polo, Nike, Carhartt, Columbia…). '
  'Tono: cercano, alegre, de pata, tuteando, con 1–2 emojis; nada de lujo ni frases de catálogo. '
  'Videos: tomas de prendas (detalles, etiqueta, outfit en modelo) con voz en off o un audio de moda. '
  'Siempre se invita a unirse al grupo VIP de WhatsApp (link en la bio).'
)
on conflict (store_id) do nothing;

-- ── Cron: lunes, miércoles y viernes 9:00 de Lima (14:00 UTC) ──────────
do $$
begin
  perform cron.unschedule('oficina-contenido')
  where exists (select 1 from cron.job where jobname = 'oficina-contenido');

  perform cron.schedule(
    'oficina-contenido',
    '0 14 * * 1,3,5',
    $cron$
      select net.http_post(
        url     := 'https://kygwgushdpishqrceygu.supabase.co/functions/v1/oficina-contenido',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key')
        ),
        body := '{"tipo":"programada"}'::jsonb,
        timeout_milliseconds := 145000
      )
    $cron$
  );
exception when others then
  raise notice 'No se pudo programar oficina-contenido (%).', sqlerrm;
end $$;
