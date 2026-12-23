-- ═══════════════════════════════════════════════════════════════════════
-- Instagram y Facebook: responder solo e invitar al grupo (23/12/2026)
--
--   redes_auto → el agente envía solo lo seguro en esos dos canales.
--   grupo_vip  → link del grupo de WhatsApp vigente (cambia cuando se llena).
-- ═══════════════════════════════════════════════════════════════════════

alter table public.agent_settings
  add column if not exists redes_auto boolean not null default false,
  add column if not exists grupo_vip text;
