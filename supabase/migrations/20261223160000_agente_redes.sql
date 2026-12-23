-- ═══════════════════════════════════════════════════════════════════════
-- El agente también atiende Instagram y Facebook (23/12/2026)
--
--   agent_settings.redes_activo → interruptor aparte, APAGADO al inicio.
--   agent_drafts.canal          → por dónde escribió el cliente, para
--                                 responderle por el mismo lado.
-- Solo agrega columnas: lo que ya hay queda como WhatsApp.
-- ═══════════════════════════════════════════════════════════════════════

alter table public.agent_settings
  add column if not exists redes_activo boolean not null default false;

alter table public.agent_drafts
  add column if not exists canal text not null default 'whatsapp'
    check (canal in ('whatsapp', 'instagram', 'facebook'));
