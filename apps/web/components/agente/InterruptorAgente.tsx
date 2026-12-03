"use client";

import { useEffect, useState } from "react";

import { createClient } from "@/lib/supabase/client";

/**
 * Prender / apagar que el agente responda solo (agent_settings.auto_reply).
 * Apagado: el agente sigue leyendo los chats y deja su respuesta lista para
 * aprobar, pero no envía nada por su cuenta. Sirve cuando la dueña o su
 * equipo están atendiendo y no quieren cruzarse con el agente.
 */
export function InterruptorAgente({ storeId }: { storeId: string }) {
  const [encendido, setEncendido] = useState<boolean | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    let vivo = true;
    void createClient()
      .from("agent_settings")
      .select("auto_reply")
      .eq("store_id", storeId)
      .maybeSingle()
      .then(({ data }) => {
        if (vivo) setEncendido(Boolean(data?.auto_reply));
      });
    return () => {
      vivo = false;
    };
  }, [storeId]);

  async function cambiar() {
    if (encendido === null || guardando) return;
    const nuevo = !encendido;
    setGuardando(true);
    setError(false);
    const { error: e } = await createClient().rpc("cambiar_agente_auto", {
      p_store: storeId,
      p_encendido: nuevo,
    });
    setGuardando(false);
    if (e) {
      setError(true);
      return;
    }
    setEncendido(nuevo);
  }

  if (encendido === null) return null;

  return (
    <div>
      <button
        type="button"
        role="switch"
        aria-checked={encendido}
        onClick={() => void cambiar()}
        disabled={guardando}
        className={`tap flex w-full items-center justify-between gap-3 rounded-full border px-4 py-2 text-left text-label transition-colors disabled:opacity-60 ${
          encendido ? "border-[#16a34a] bg-[#16a34a]/10" : "border-line bg-surface"
        }`}
      >
        <span>
          🤖 <strong>{encendido ? "Agente responde solo" : "Agente en pausa"}</strong>
          <span className="block text-caption text-muted">
            {encendido ? "Contesta lo simple sin esperar" : "Solo deja respuestas para que las apruebes"}
          </span>
        </span>
        <span
          aria-hidden
          className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${encendido ? "bg-[#16a34a]" : "bg-line"}`}
        >
          <span
            className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${encendido ? "left-[22px]" : "left-0.5"}`}
          />
        </span>
      </button>
      {error && <p className="mt-1 text-caption text-status-sold">No se pudo cambiar. Intenta de nuevo.</p>}
    </div>
  );
}
