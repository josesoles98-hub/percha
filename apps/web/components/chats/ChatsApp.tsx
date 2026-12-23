"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Tarjeta } from "@/components/agente/AgenteBandeja";
import { CANALES } from "@/lib/canales";
import { Comentarios } from "@/components/chats/Comentarios";
import { aBorrador, accionAgente, type Borrador } from "@/lib/data/agente";
import {
  enviarMensaje,
  listarChats,
  listarComentarios,
  mensajesDeChat,
  pedirAlAgente,
  RESPUESTAS_RAPIDAS,
  type ChatResumen,
  type ComentarioAnuncio,
  type MensajeDeChat,
} from "@/lib/data/chats";
import { createClient } from "@/lib/supabase/client";
import { InterruptorAgente } from "@/components/agente/InterruptorAgente";

/** Cada cuánto se refresca mientras la pantalla está a la vista. */
const CADA_LISTA_MS = 5000;
const CADA_CHAT_MS = 3000;
const CADA_COMENTARIOS_MS = 15000;

function hora(fecha: number | string) {
  const d = new Date(fecha);
  const hoy = new Date();
  if (d.toDateString() === hoy.toDateString()) {
    return d.toLocaleTimeString("es-PE", { hour: "2-digit", minute: "2-digit" });
  }
  const ayer = new Date(hoy);
  ayer.setDate(hoy.getDate() - 1);
  if (d.toDateString() === ayer.toDateString()) return "ayer";
  return d.toLocaleDateString("es-PE", { day: "numeric", month: "short" });
}

/** Repite `fn` cada `ms` mientras la pestaña esté visible (y al volver a ella). */
function useCadaRato(fn: () => void, ms: number, activo = true) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!activo) return;
    ref.current();
    const id = setInterval(() => {
      if (document.visibilityState === "visible") ref.current();
    }, ms);
    const alVolver = () => {
      if (document.visibilityState === "visible") ref.current();
    };
    document.addEventListener("visibilitychange", alVolver);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", alVolver);
    };
  }, [ms, activo]);
}

/**
 * El cliente escribió lo último o, en Instagram y Facebook, el agente ya lo
 * invitó al grupo pero la respuesta de su prenda todavía espera tu OK.
 */
function esperaRespuesta(c: ChatResumen) {
  return c.deCliente || (c.borrador && (c.canal ?? "whatsapp") !== "whatsapp");
}

export function ChatsApp({ storeId }: { storeId: string }) {
  const supabase = useMemo(() => createClient(), []);
  const [chats, setChats] = useState<ChatResumen[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [abierto, setAbierto] = useState<ChatResumen | null>(null);
  const [filtro, setFiltro] = useState<"responder" | "todos">("responder");
  const [busqueda, setBusqueda] = useState("");
  const [vista, setVista] = useState<"chats" | "comentarios">("chats");
  const [comentarios, setComentarios] = useState<{
    lista: ComentarioAnuncio[];
    conectado: boolean;
    activo: boolean;
  } | null>(null);

  useCadaRato(
    () => {
      listarComentarios(supabase)
        .then((r) => setComentarios({ lista: r.comentarios, conectado: r.conectado, activo: r.activo }))
        .catch(() => {});
    },
    CADA_COMENTARIOS_MS,
  );

  useCadaRato(
    () => {
      listarChats(supabase)
        .then((c) => {
          setChats(c);
          setError(null);
        })
        .catch((e: Error) => setError(e.message));
    },
    CADA_LISTA_MS,
  );

  // El botón "atrás" del celular cierra el chat en vez de salir de la app.
  useEffect(() => {
    const alVolver = () => setAbierto(null);
    window.addEventListener("popstate", alVolver);
    return () => window.removeEventListener("popstate", alVolver);
  }, []);

  const abrir = (c: ChatResumen) => {
    history.pushState({ chat: c.id }, "");
    setAbierto(c);
  };
  const cerrar = () => {
    if (history.state?.chat) history.back();
    else setAbierto(null);
  };

  if (abierto) {
    return (
      <Conversacion
        key={abierto.id}
        chat={abierto}
        storeId={storeId}
        onCerrar={cerrar}
        onEnviado={(texto) =>
          setChats((cs) =>
            (cs ?? []).map((c) =>
              c.id === abierto.id
                ? { ...c, ultimo: texto, deCliente: false, borrador: false, sinLeer: 0, fecha: Date.now() }
                : c,
            ),
          )
        }
      />
    );
  }

  const texto = busqueda.trim().toLowerCase();
  const visibles = (chats ?? []).filter((c) => {
    if (texto) {
      return (
        c.nombre.toLowerCase().includes(texto) ||
        (c.telefono ?? "").replace(/\D/g, "").includes(texto.replace(/\D/g, "") || "␀")
      );
    }
    return filtro === "todos" || esperaRespuesta(c);
  });
  const porResponder = (chats ?? []).filter(esperaRespuesta).length;
  const comentariosPendientes = comentarios?.lista.length ?? 0;

  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col bg-bg pt-safe">
      <header className="sticky top-0 z-10 border-b border-line bg-bg/95 px-4 pb-3 pt-3 backdrop-blur">
        <div className="flex items-center justify-between">
          <h1 className="text-title">
            <span className="text-[#16a34a]">$</span> Chats
          </h1>
          <span className="text-caption text-muted">
            {error ? "⚠️ Sin conexión" : chats ? "🟢 En vivo" : "Cargando…"}
          </span>
        </div>
        <div className="mt-3">
          <InterruptorAgente storeId={storeId} />
        </div>
        <div className="mt-3 grid grid-cols-2 rounded-full border border-line bg-surface p-1 text-label">
          {(
            [
              ["chats", "💬 Chats"],
              ["comentarios", `📣 Comentarios${comentariosPendientes ? ` (${comentariosPendientes})` : ""}`],
            ] as const
          ).map(([valor, etiqueta]) => (
            <button
              key={valor}
              type="button"
              onClick={() => setVista(valor)}
              className={`tap rounded-full py-1.5 ${vista === valor ? "bg-[#16a34a] font-semibold text-white" : ""}`}
            >
              {etiqueta}
            </button>
          ))}
        </div>
        {vista === "chats" && (
          <input
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar nombre o número…"
            className="mt-3 w-full rounded-full border border-line bg-surface px-4 py-2 text-label outline-none focus:border-accent"
          />
        )}
        {vista === "chats" && !texto && (
          <div className="mt-2 flex gap-2">
            {(
              [
                ["responder", `Por responder${porResponder ? ` (${porResponder})` : ""}`],
                ["todos", "Todos"],
              ] as const
            ).map(([valor, etiqueta]) => (
              <button
                key={valor}
                type="button"
                onClick={() => setFiltro(valor)}
                className={`tap rounded-full border px-3 py-1.5 text-caption ${
                  filtro === valor ? "border-[#16a34a] bg-[#16a34a] font-semibold text-white" : "border-line bg-surface"
                }`}
              >
                {etiqueta}
              </button>
            ))}
          </div>
        )}
      </header>

      {vista === "comentarios" && (
        <Comentarios
          comentarios={comentarios?.lista ?? null}
          conectado={comentarios?.conectado ?? false}
          activo={comentarios?.activo ?? false}
          onCambio={(id) => setComentarios((c) => (c ? { ...c, lista: c.lista.filter((x) => x.id !== id) } : c))}
        />
      )}

      {vista === "chats" && error && !chats && <p className="p-4 text-label text-status-sold">{error}</p>}
      {vista === "chats" && chats && visibles.length === 0 && (
        <p className="p-6 text-center text-label text-muted">
          {texto ? "No encontré ese chat." : filtro === "responder" ? "🎉 No hay chats por responder." : "Sin chats."}
        </p>
      )}

      <ul className={`flex-1 pb-safe ${vista === "chats" ? "" : "hidden"}`}>
        {visibles.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              onClick={() => abrir(c)}
              className="flex w-full items-center gap-3 border-b border-line px-4 py-3 text-left active:bg-surface"
            >
              <span
                className={`flex size-11 shrink-0 items-center justify-center rounded-full text-label font-semibold ${
                  c.deCliente ? "bg-[#16a34a] text-white" : "bg-surface text-muted"
                }`}
              >
                {c.nombre.replace(/[^\p{L}\p{N}]/gu, "").charAt(0).toUpperCase() || "?"}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className={`truncate text-label ${c.deCliente ? "font-semibold" : ""}`}>{c.nombre}</span>
                    {c.canal && c.canal !== "whatsapp" && (
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[0.65rem] font-medium ${CANALES[c.canal].insignia}`}>
                        {CANALES[c.canal].nombre}
                      </span>
                    )}
                  </span>
                  <span className={`shrink-0 text-caption ${c.deCliente ? "text-[#16a34a]" : "text-muted"}`}>
                    {hora(c.fecha)}
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  <span className="truncate text-caption text-muted">
                    {c.deCliente ? "" : "Tú: "}
                    {c.ultimo || "📷 Foto"}
                  </span>
                  {c.borrador && (
                    <span className="shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-caption">🤖 lista</span>
                  )}
                  {c.sinLeer > 0 && (
                    <span className="ml-auto shrink-0 rounded-full bg-[#16a34a] px-2 py-0.5 text-caption font-semibold text-white">
                      {c.sinLeer}
                    </span>
                  )}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </main>
  );
}

function Conversacion({
  chat,
  storeId,
  onCerrar,
  onEnviado,
}: {
  chat: ChatResumen;
  storeId: string;
  onCerrar: () => void;
  onEnviado: (texto: string) => void;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [mensajes, setMensajes] = useState<MensajeDeChat[] | null>(null);
  const [pendientes, setPendientes] = useState<MensajeDeChat[]>([]);
  const [borrador, setBorrador] = useState<Borrador | null>(null);
  /** Panel del agente abierto (prendas, "La separó", "Pagó todo"…). */
  const [verAgente, setVerAgente] = useState(false);
  const [pidiendo, setPidiendo] = useState(false);
  const [texto, setTexto] = useState("");
  /** Si el texto salió de la sugerencia del agente: se envía por el agente (aprende de tus cambios). */
  const [desdeBorrador, setDesdeBorrador] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [verRapidas, setVerRapidas] = useState(false);
  const lista = useRef<HTMLDivElement>(null);
  const caja = useRef<HTMLTextAreaElement>(null);
  const cuantos = useRef(0);
  /** Si estás mirando lo último: entonces lo nuevo (y las fotos que terminan de cargar) te mantienen abajo. */
  const pegadoAbajo = useRef(true);
  const bajar = () => {
    if (pegadoAbajo.current && lista.current) lista.current.scrollTop = lista.current.scrollHeight;
  };

  const cargar = useCallback(() => {
    mensajesDeChat(supabase, chat.id, chat.canal)
      .then((r) => {
        setMensajes(r.mensajes);
        setBorrador(r.borrador ? aBorrador(r.borrador) : null);
        // Los enviados que HighLevel ya devuelve dejan de estar "enviando".
        setPendientes((ps) => ps.filter((p) => !r.mensajes.some((m) => m.de === "tienda" && m.texto.trim() === p.texto.trim())));
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
  }, [supabase, chat.id, chat.canal]);

  useCadaRato(cargar, CADA_CHAT_MS);

  const todos = [...(mensajes ?? []), ...pendientes];
  useEffect(() => {
    if (todos.length !== cuantos.current) {
      cuantos.current = todos.length;
      bajar();
    }
  });

  const poner = (t: string, draftId: string | null = null) => {
    setTexto(t);
    setDesdeBorrador(draftId);
    setVerRapidas(false);
    requestAnimationFrame(() => {
      caja.current?.focus();
      if (caja.current) caja.current.style.height = `${Math.min(caja.current.scrollHeight, 200)}px`;
    });
  };

  const pedir = async () => {
    setPidiendo(true);
    setError(null);
    try {
      await pedirAlAgente(supabase, chat);
      cargar();
      setVerAgente(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "El agente no pudo responder");
    } finally {
      setPidiendo(false);
    }
  };

  const enviar = async () => {
    const t = texto.trim();
    if (!t) return;
    const temporal: MensajeDeChat = {
      id: `local-${Date.now()}`,
      de: "tienda",
      texto: t,
      adjuntos: [],
      fecha: new Date().toISOString(),
      enviando: true,
    };
    // Al instante en pantalla; HighLevel confirma por detrás.
    pegadoAbajo.current = true;
    setPendientes((ps) => [...ps, temporal]);
    setTexto("");
    if (caja.current) caja.current.style.height = "";
    const draftId = desdeBorrador;
    setDesdeBorrador(null);
    setBorrador(null);
    setVerAgente(false);
    onEnviado(t);
    try {
      if (draftId) {
        const r = await accionAgente(supabase, { draftId, tipo: "enviar", texto: t });
        if (!r.ok) throw new Error(r.error);
      } else {
        await enviarMensaje(supabase, chat, t);
      }
      setTimeout(cargar, 1200);
    } catch (e) {
      setPendientes((ps) => ps.filter((p) => p.id !== temporal.id));
      setTexto(t);
      setError(e instanceof Error ? e.message : "No se pudo enviar");
    }
  };

  return (
    <main className="mx-auto flex h-dvh max-w-2xl flex-col bg-bg">
      <header className="flex items-center gap-2 border-b border-line bg-bg px-2 pb-2 pt-safe">
        <button type="button" onClick={onCerrar} className="tap px-3 py-2 text-title" aria-label="Volver">
          ‹
        </button>
        <div className="min-w-0 flex-1 py-2">
          <p className="truncate text-label font-semibold">{chat.nombre}</p>
          {(chat.telefono || (chat.canal && chat.canal !== "whatsapp")) && (
            <p className="text-caption text-muted">
              {[chat.canal && chat.canal !== "whatsapp" ? CANALES[chat.canal].nombre : "", chat.telefono]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
        </div>
        {chat.telefono && (chat.canal ?? "whatsapp") === "whatsapp" && (
          <a
            href={`https://wa.me/${chat.telefono.replace(/\D/g, "")}`}
            className="tap shrink-0 rounded-full border border-line px-3 py-1.5 text-caption"
          >
            Abrir en WhatsApp
          </a>
        )}
      </header>

      <div
        ref={lista}
        onScroll={(e) => {
          const el = e.currentTarget;
          pegadoAbajo.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
        }}
        className="flex-1 space-y-1.5 overflow-y-auto overscroll-contain bg-surface px-3 py-3"
      >
        {!mensajes && !error && <p className="py-8 text-center text-caption text-muted">Cargando…</p>}
        {todos.map((m) => (
          <div key={m.id} className={`flex ${m.de === "tienda" ? "justify-end" : "justify-start"}`}>
            <div
              className={`max-w-[82%] rounded-2xl px-3 py-1.5 text-label shadow-sm ${
                m.de === "tienda" ? "bg-[#dcfce7] text-[#052e16]" : "bg-bg"
              } ${m.enviando ? "opacity-60" : ""}`}
            >
              {m.adjuntos.map((url) =>
                /\.(jpe?g|png|webp|gif)(\?|$)/i.test(url) ? (
                  <a key={url} href={url} target="_blank" rel="noreferrer">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={url} alt="Foto" onLoad={bajar} className="mb-1 max-h-64 rounded-lg" />
                  </a>
                ) : /\.(ogg|opus|mp3|m4a)(\?|$)/i.test(url) ? (
                  <audio key={url} src={url} controls className="mb-1 max-w-full" />
                ) : (
                  <a key={url} href={url} target="_blank" rel="noreferrer" className="block underline">
                    📎 Archivo
                  </a>
                ),
              )}
              {m.texto && <p className="whitespace-pre-wrap break-words">{m.texto}</p>}
              <p className="mt-0.5 text-right text-[0.65rem] opacity-60">
                {m.enviando ? "enviando…" : hora(m.fecha)}
              </p>
            </div>
          </div>
        ))}
      </div>

      <div className="border-t border-line bg-bg px-3 pb-safe pt-2">
        {error && <p className="mb-2 text-caption text-status-sold">{error}</p>}

        {borrador && !verRapidas && (
          <div className="mb-2 overflow-hidden rounded-xl border border-accent/40 bg-accent-soft">
            <button
              type="button"
              onClick={() => setVerAgente((v) => !v)}
              className="flex w-full items-start gap-2 p-2.5 text-left"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-caption font-semibold">
                  🤖 Agente
                  {borrador.itemMatches.some((p) => p.elegida) ? " · reconocí la prenda" : ""}
                  {borrador.suggestedAction === "reservar"
                    ? " · separó"
                    : borrador.suggestedAction === "pago_saldo"
                      ? " · pagó"
                      : ""}
                </span>
                {!verAgente && (
                  <span className="mt-0.5 line-clamp-2 block whitespace-pre-wrap text-caption">
                    {borrador.proposedReply || (borrador.humanNote ? `👀 ${borrador.humanNote}` : "Toca para ver las prendas y marcar")}
                  </span>
                )}
              </span>
              <span className="shrink-0 text-caption font-semibold text-accent">{verAgente ? "Cerrar ▴" : "Abrir ▾"}</span>
            </button>
            {!verAgente && borrador.proposedReply && !texto && (
              <button
                type="button"
                onClick={() => poner(borrador.proposedReply ?? "", borrador.id)}
                className="tap mx-2.5 mb-2.5 rounded-full bg-accent px-3 py-1.5 text-caption font-semibold text-accent-ink"
              >
                Usar esta respuesta
              </button>
            )}
            {verAgente && (
              <div className="max-h-[60dvh] overflow-y-auto border-t border-accent/20 bg-bg px-3 pb-3">
                <Tarjeta
                  key={borrador.id}
                  borrador={borrador}
                  storeId={storeId}
                  enChat
                  onListo={() => {
                    setVerAgente(false);
                    setTimeout(cargar, 800);
                  }}
                />
              </div>
            )}
          </div>
        )}

        {!borrador && !verRapidas && mensajes && (
          <button
            type="button"
            onClick={pedir}
            disabled={pidiendo}
            className="tap mb-2 w-full rounded-xl border border-dashed border-accent/50 px-3 py-2 text-caption font-medium text-accent disabled:opacity-60"
          >
            {pidiendo ? "🤖 El agente está leyendo el chat…" : "🤖 Pedir respuesta al agente (y marcar la prenda)"}
          </button>
        )}

        {verRapidas && (
          <div className="mb-2 grid grid-cols-2 gap-1.5">
            {RESPUESTAS_RAPIDAS.map((r) => (
              <button
                key={r.etiqueta}
                type="button"
                onClick={() => poner(r.texto)}
                className="tap rounded-xl border border-line bg-surface px-3 py-2 text-left text-caption font-medium"
              >
                {r.etiqueta}
              </button>
            ))}
          </div>
        )}

        <div className="flex items-end gap-2">
          <button
            type="button"
            onClick={() => setVerRapidas((v) => !v)}
            aria-label="Respuestas rápidas"
            className={`tap flex size-11 shrink-0 items-center justify-center rounded-full border text-title ${
              verRapidas ? "border-[#16a34a] bg-[#dcfce7]" : "border-line bg-surface"
            }`}
          >
            ⚡
          </button>
          <textarea
            ref={caja}
            value={texto}
            rows={1}
            onChange={(e) => {
              setTexto(e.target.value);
              e.target.style.height = "";
              e.target.style.height = `${Math.min(e.target.scrollHeight, 200)}px`;
            }}
            placeholder="Mensaje"
            className="min-h-11 flex-1 resize-none rounded-3xl border border-line bg-surface px-4 py-2.5 text-label outline-none focus:border-[#16a34a]"
          />
          <button
            type="button"
            onClick={enviar}
            disabled={!texto.trim()}
            aria-label="Enviar"
            className="tap flex size-11 shrink-0 items-center justify-center rounded-full bg-[#16a34a] text-title text-white disabled:opacity-40"
          >
            ➤
          </button>
        </div>
      </div>
    </main>
  );
}
