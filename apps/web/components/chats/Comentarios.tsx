"use client";

import { useState } from "react";

import { descartarComentario, enviarComentario, type ComentarioAnuncio } from "@/lib/data/chats";
import { createClient } from "@/lib/supabase/client";

function hace(fecha: string) {
  const min = Math.round((Date.now() - new Date(fecha).getTime()) / 60000);
  if (min < 1) return "ahora";
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `hace ${h} h`;
  return `hace ${Math.round(h / 24)} d`;
}

/** Lista de comentarios (anuncios, publicaciones y reels) con la respuesta del agente lista para aprobar. */
export function Comentarios({
  comentarios,
  conectado,
  activo,
  onCambio,
}: {
  comentarios: ComentarioAnuncio[] | null;
  conectado: boolean;
  activo: boolean;
  onCambio: (id: string) => void;
}) {
  if (!conectado || !activo) {
    return (
      <div className="m-4 rounded-[--radius-card] border border-line bg-surface p-4 text-label">
        <p className="font-medium">📣 Comentarios de Facebook e Instagram</p>
        <p className="mt-1 text-caption text-muted">
          {!conectado
            ? "Falta conectar Meta (la llave de Facebook/Instagram). Cuando esté, aquí te aparecerán los comentarios de tus anuncios, publicaciones y reels con la respuesta lista."
            : "Está apagado. Préndelo en Agente → Ajustes → Comentarios de Facebook e Instagram."}
        </p>
      </div>
    );
  }
  if (!comentarios) return <p className="p-6 text-center text-label text-muted">Cargando…</p>;
  if (!comentarios.length) {
    return <p className="p-6 text-center text-label text-muted">🎉 No hay comentarios por responder.</p>;
  }
  return (
    <ul className="space-y-3 p-3 pb-safe">
      {comentarios.map((c) => (
        <TarjetaComentario key={c.id} c={c} onListo={() => onCambio(c.id)} />
      ))}
    </ul>
  );
}

function TarjetaComentario({ c, onListo }: { c: ComentarioAnuncio; onListo: () => void }) {
  const [publica, setPublica] = useState(c.public_reply ?? "");
  const [privado, setPrivado] = useState(c.private_message ?? "");
  const [verPrivado, setVerPrivado] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(c.status === "error" ? c.error : null);
  const redactando = c.status === "nuevo" || c.note === "Redactando…";

  async function enviar() {
    setEnviando(true);
    setError(null);
    try {
      const r = await enviarComentario(createClient(), c.id, publica, privado);
      if (r.aviso) alert(r.aviso);
      onListo();
    } catch (e) {
      setError((e as Error).message);
      setEnviando(false);
    }
  }

  async function descartar() {
    setEnviando(true);
    try {
      await descartarComentario(createClient(), c.id);
      onListo();
    } catch (e) {
      setError((e as Error).message);
      setEnviando(false);
    }
  }

  return (
    <li className="rounded-[--radius-card] border border-line bg-surface p-3">
      <div className="flex items-baseline justify-between gap-2 text-caption text-muted">
        <span className="truncate">
          {c.platform === "instagram" ? "📸 Instagram" : "📘 Facebook"}
          {c.ad_name ? ` · ${c.ad_name}` : ""}
        </span>
        <span className="shrink-0">{hace(c.commented_at)}</span>
      </div>
      <p className="mt-1 text-label">
        <span className="font-semibold">{c.author_name ?? "Alguien"}:</span> {c.message || "(sin texto)"}
      </p>

      {redactando ? (
        <p className="mt-3 text-caption text-muted">🤖 El agente está escribiendo la respuesta…</p>
      ) : (
        <>
          {c.note && <p className="mt-2 rounded-lg bg-accent-soft px-2 py-1 text-caption">🤖 {c.note}</p>}
          {!c.responder && !publica && !privado && (
            <p className="mt-2 text-caption text-muted">El agente sugiere no responder este.</p>
          )}

          <label className="mt-3 block">
            <span className="mb-1 block text-caption text-muted">Respuesta pública</span>
            <textarea
              value={publica}
              onChange={(e) => setPublica(e.target.value)}
              rows={2}
              className="w-full rounded-[--radius-control] border border-line bg-bg px-3 py-2 text-label outline-none focus:border-[#16a34a]"
            />
          </label>

          <button
            type="button"
            onClick={() => setVerPrivado((v) => !v)}
            className="tap mt-2 text-caption text-[#16a34a]"
          >
            {verPrivado ? "▾" : "▸"} Mensaje privado {privado ? "(se envía)" : "(no se envía)"}
          </button>
          {verPrivado && (
            <textarea
              value={privado}
              onChange={(e) => setPrivado(e.target.value)}
              rows={6}
              placeholder="Vacío = no se manda DM"
              className="mt-1 w-full rounded-[--radius-control] border border-line bg-bg px-3 py-2 text-label outline-none focus:border-[#16a34a]"
            />
          )}

          {error && <p className="mt-2 text-caption text-status-sold">{error}</p>}

          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={() => void descartar()}
              disabled={enviando}
              className="tap rounded-[--radius-control] border border-line px-4 py-2.5 text-label disabled:opacity-50"
            >
              No responder
            </button>
            <button
              type="button"
              onClick={() => void enviar()}
              disabled={enviando || (!publica.trim() && !privado.trim())}
              className="tap flex-1 rounded-[--radius-control] bg-[#16a34a] px-4 py-2.5 text-label font-semibold text-white disabled:opacity-50"
            >
              {enviando ? "Enviando…" : "Enviar"}
            </button>
          </div>
        </>
      )}
    </li>
  );
}
