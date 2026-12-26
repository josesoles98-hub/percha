-- Ficha de cada persona del banco de modelos (26/12/2026).
--
-- La IA escogía a la persona menos usada sin mirar la prenda: un short de baño
-- salía en un café y otro en alguien de medio cuerpo. Ahora cada foto se mira
-- UNA vez (lugar, clima, si se ven las piernas…) y con eso se empareja.
-- Solo la usa la función fotos-modelo-tanda: sin políticas, nadie más entra.
create table if not exists public.modelos_ficha (
  path text primary key,
  store_id uuid not null references public.stores(id) on delete cascade,
  ficha jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists modelos_ficha_store on public.modelos_ficha (store_id);
alter table public.modelos_ficha enable row level security;
revoke all on public.modelos_ficha from anon, authenticated;
grant all on public.modelos_ficha to service_role;
