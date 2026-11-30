'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  buildShareText,
  buildWhatsAppUrl,
  calidadFoto,
  type Item,
  type StoreSettings,
} from '@percha/core';

import { firmarFotos } from '@/lib/data/inventory';
import { registrarCompartido } from '@/lib/data/mutations';
import { createClient } from '@/lib/supabase/client';

import { useToast, vibrar } from './Toast';

/**
 * Baja una foto y la deja lista como archivo. Comprueba que la respuesta sea
 * buena: sin esto, una URL vencida o un corte de red devolvía un JSON de
 * error que se enviaba a WhatsApp disfrazado de foto (le llega rota al grupo).
 */
async function descargarFoto(url: string, nombre: string): Promise<File> {
  let ultimoError: unknown;
  for (let intento = 0; intento < 2; intento += 1) {
    try {
      const respuesta = await fetch(url);
      if (!respuesta.ok) throw new Error(`HTTP ${respuesta.status}`);
      const blob = await respuesta.blob();
      if (blob.size === 0) throw new Error('Foto vacía');
      return new File([blob], nombre, { type: 'image/jpeg' });
    } catch (error) {
      ultimoError = error;
    }
  }
  throw ultimoError;
}

/** Datos de la copia HD de cada foto, en el mismo orden que `fotoUrls`. */
export interface FotoHdInfo {
  hdPath: string | null;
  hdWidth: number | null;
  hdHeight: number | null;
}

/** Una foto ya bajada y lista para compartir, y si es la copia HD o la normal. */
interface FotoLista {
  archivo: File;
  hd: boolean;
}

/**
 * Hoja de compartir.
 *
 * ⚠️ Limitación real de WhatsApp: la Web Share API permite enviar archivos y
 * texto juntos, pero WhatsApp en iOS a menudo se queda solo con las imágenes
 * y DESCARTA el texto. No es algo que podamos arreglar desde el código.
 *
 * La estrategia es de tres capas:
 *   1. Copiar siempre el mensaje al portapapeles antes de abrir el share
 *      sheet, y avisarlo. Si el texto se pierde, un pegado largo lo recupera.
 *   2. Botón "Solo texto a WhatsApp" (wa.me), donde el texto va garantizado.
 *   3. (Fase 4) Imagen única con los datos incrustados, para que el mensaje
 *      viaje dentro de la foto y no se pueda perder.
 */
export function ShareSheet({
  item,
  store,
  fotoUrls,
  fotosHd,
  abierto,
  onCerrar,
}: {
  item: Item;
  store: StoreSettings;
  fotoUrls: string[];
  fotosHd: FotoHdInfo[];
  abierto: boolean;
  onCerrar: () => void;
}) {
  const { mostrar } = useToast();
  const textoInicial = useMemo(() => buildShareText(item, store), [item, store]);
  const [texto, setTexto] = useState(textoInicial);
  const [editando, setEditando] = useState(false);
  const [seleccionadas, setSeleccionadas] = useState<number[]>(() =>
    fotoUrls.map((_, i) => i),
  );
  const [ocupado, setOcupado] = useState(false);

  // Las fotos se bajan al ABRIR la hoja, no al tocar "Compartir": con mala
  // señal la descarga tardaba lo bastante como para que el celular dejara de
  // considerar el toque como un gesto del usuario y rechazara el share. Así,
  // al tocar el botón ya están en memoria y se comparte al instante.
  const [archivos, setArchivos] = useState<Record<string, FotoLista>>({});
  const [fallidas, setFallidas] = useState<string[]>([]);
  const [intento, setIntento] = useState(0);

  useEffect(() => {
    if (!abierto) return;
    let cancelado = false;

    void (async () => {
      // Las URLs de la copia HD se firman aquí, al abrir la hoja: así son
      // frescas aunque la ficha lleve rato abierta, y la ficha no tiene que
      // firmarlas todas las veces que se ve sin compartir.
      const rutasHd = fotosHd.map((f) => f.hdPath).filter((r): r is string => Boolean(r));
      const firmadasHd =
        rutasHd.length > 0 ? await firmarFotos(createClient(), rutasHd, 900) : new Map<string, string>();

      fotoUrls.forEach((url, indice) => {
        void (async () => {
          const nombre = `${item.code}-${indice + 1}.jpg`;
          const hdPath = fotosHd[indice]?.hdPath;
          const urlHd = hdPath ? firmadasHd.get(hdPath) : undefined;

          try {
            let lista: FotoLista | null = null;

            // Primero la HD; si por lo que sea no baja, se usa la normal
            // (y la etiqueta de la foto lo dice, no se hace en silencio).
            // La HD va entera: se comparte a UN grupo y desde WhatsApp se
            // reenvía a los demás (ver el aviso de abajo). Compartir directo a
            // varios grupos grandes a la vez trababa WhatsApp en el iPhone; si
            // hiciera falta otra vez, `aligerarParaWhatsApp` la deja en 1600 px.
            if (urlHd) {
              try {
                lista = { archivo: await descargarFoto(urlHd, nombre), hd: true };
              } catch {
                lista = null;
              }
            }
            lista ??= { archivo: await descargarFoto(url, nombre), hd: false };

            const lista_ = lista;
            if (!cancelado) setArchivos((previos) => ({ ...previos, [url]: lista_ }));
          } catch {
            if (!cancelado) {
              setFallidas((previas) => (previas.includes(url) ? previas : [...previas, url]));
            }
          }
        })();
      });
    })();

    return () => {
      cancelado = true;
    };
  }, [abierto, fotoUrls, fotosHd, item.code, intento]);

  function reintentarFotos() {
    setFallidas([]);
    setIntento((n) => n + 1);
  }

  // Si cambia la prenda o la plantilla, el mensaje se regenera. Se ajusta
  // durante el render y no en un efecto para que nunca llegue a pintarse el
  // texto de la prenda anterior.
  const [ultimoInicial, setUltimoInicial] = useState(textoInicial);
  if (textoInicial !== ultimoInicial) {
    setUltimoInicial(textoInicial);
    setTexto(textoInicial);
    setEditando(false);
  }

  if (!abierto) return null;

  async function copiar(silencioso = false) {
    try {
      await navigator.clipboard.writeText(texto);
      if (!silencioso) mostrar('Texto copiado');
      return true;
    } catch {
      return false;
    }
  }

  // Solo se comparte cuando TODAS las fotos elegidas ya están bajadas y
  // bien: nunca se manda una prenda con menos fotos (o rotas) sin avisar.
  const preparando = seleccionadas.some((i) => {
    const url = fotoUrls[i];
    return url !== undefined && !(url in archivos) && !fallidas.includes(url);
  });
  const fotosListas = seleccionadas.every((i) => {
    const url = fotoUrls[i];
    return url === undefined || url in archivos;
  });

  // Lo que realmente va a salir: así se verifica, antes de enviar, qué fotos
  // van en HD y cuáles en calidad normal.
  const elegidasListas = seleccionadas
    .map((i) => archivos[fotoUrls[i] as string])
    .filter((f): f is FotoLista => Boolean(f));
  const enHd = elegidasListas.filter((f) => f.hd).length;
  const resumenCalidad =
    elegidasListas.length === 0 || preparando
      ? null
      : enHd === elegidasListas.length
        ? `✓ Se enviarán ${enHd} ${enHd === 1 ? 'foto' : 'fotos'} en HD`
        : enHd === 0
          ? 'Estas fotos no tienen copia HD: se enviarán en calidad normal.'
          : `${enHd} en HD y ${elegidasListas.length - enHd} en calidad normal.`;

  async function compartirConFotos() {
    setOcupado(true);
    try {
      const elegidos = seleccionadas
        .map((i) => archivos[fotoUrls[i] as string]?.archivo)
        .filter((f): f is File => Boolean(f));

      // Capa 1: el portapapeles como red de seguridad, SIEMPRE antes de abrir
      // el share sheet (después, el gesto del usuario ya se ha consumido).
      const copiado = await copiar(true);

      const datos: ShareData = { files: elegidos, text: texto, title: item.code };

      if (typeof navigator.canShare === 'function' && navigator.canShare(datos)) {
        await navigator.share(datos);
        vibrar();
        void marcarCompartido();
        mostrar(copiado ? 'Texto copiado — pégalo si no aparece' : 'Compartido');
        onCerrar();
        return;
      }

      // Escritorio: sin Web Share con archivos. Texto copiado + WhatsApp Web.
      mostrar('Texto copiado. Se abrirá WhatsApp Web.');
      window.open(buildWhatsAppUrl(texto), '_blank', 'noopener');
      void marcarCompartido();
      onCerrar();
    } catch (error) {
      // El usuario cancelando el share sheet lanza AbortError: no es un fallo.
      if (error instanceof Error && error.name === 'AbortError') return;
      mostrar('No se pudo compartir. El texto quedó copiado.');
      await copiar(true);
    } finally {
      setOcupado(false);
    }
  }

  function soloTexto() {
    void copiar(true);
    void marcarCompartido();
    window.open(buildWhatsAppUrl(texto), '_blank', 'noopener');
    onCerrar();
  }

  async function marcarCompartido() {
    const supabase = createClient();
    await registrarCompartido(supabase, item.id, item.shareCount);
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Compartir prenda"
      className="fixed inset-0 z-[70] flex items-end justify-center"
    >
      <button
        type="button"
        aria-label="Cerrar"
        onClick={onCerrar}
        className="absolute inset-0 bg-black/50"
      />

      <div className="relative max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-[--radius-sheet] border-t border-line bg-bg px-4 pb-safe pt-3">
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-line" aria-hidden />
        <h2 className="mb-3 text-title">Compartir prenda</h2>

        {editando ? (
          <textarea
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            rows={10}
            className="w-full rounded-[--radius-card] border border-line bg-surface p-3 text-label outline-none focus:border-accent"
          />
        ) : (
          <div className="relative rounded-[--radius-card] border border-line bg-surface p-3">
            <pre className="whitespace-pre-wrap break-words font-sans text-label">{texto}</pre>
            <button
              type="button"
              onClick={() => setEditando(true)}
              className="tap mt-2 text-caption text-muted underline underline-offset-2"
            >
              ✎ Editar
            </button>
          </div>
        )}

        {fotoUrls.length > 0 && (
          <div className="mt-4">
            <p className="mb-2 text-label font-medium">Fotos a enviar</p>
            <div className="flex gap-2">
              {fotoUrls.map((url, indice) => {
                const activa = seleccionadas.includes(indice);
                return (
                  <button
                    key={url}
                    type="button"
                    onClick={() =>
                      setSeleccionadas((previas) =>
                        activa ? previas.filter((i) => i !== indice) : [...previas, indice].sort(),
                      )
                    }
                    aria-pressed={activa}
                    className={`relative size-16 overflow-hidden rounded-[--radius-control] border-2 ${
                      activa ? 'border-accent' : 'border-line opacity-50'
                    }`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- URL firmada */}
                    <img src={url} alt={`Foto ${indice + 1}`} className="size-full object-cover" />
                    {activa && (
                      <span className="absolute bottom-0 right-0 bg-accent px-1 text-[10px] text-accent-ink">
                        ✓
                      </span>
                    )}
                    <span
                      className={`absolute left-0 top-0 rounded-br px-1 text-[9px] font-semibold leading-tight ${
                        archivos[url]?.hd ? 'bg-[#25D366] text-white' : 'bg-black/60 text-white'
                      }`}
                    >
                      {archivos[url]
                        ? archivos[url].hd
                          ? 'HD'
                          : calidadFoto(fotosHd[indice] ?? { hdPath: null, hdWidth: null, hdHeight: null }) === 'chica'
                            ? 'chica'
                            : 'normal'
                        : fallidas.includes(url)
                          ? '✕'
                          : '…'}
                    </span>
                  </button>
                );
              })}
            </div>

            {resumenCalidad && (
              <p className={`mt-2 text-caption ${enHd > 0 ? 'font-medium' : 'text-muted'}`}>
                {resumenCalidad}
              </p>
            )}

            {/* En el iPhone, WhatsApp abre una ventanita con poca memoria al
                compartir desde otra app: a varios grupos grandes a la vez se
                traba. Reenviar desde WhatsApp no vuelve a subir las fotos. */}
            <p className="mt-2 rounded-[--radius-control] bg-surface p-2.5 text-caption text-muted">
              💡 Envíala a <strong className="text-ink">1 solo grupo</strong>. Luego, en WhatsApp, mantén presionada la
              foto → Reenviar → elige los demás grupos. Así llega a todos, rápido y en HD.
            </p>

            {fallidas.length > 0 && (
              <div role="alert" className="mt-3 rounded-[--radius-control] border border-status-sold/40 bg-status-sold/10 p-3">
                <p className="text-label">
                  No se pudo cargar {fallidas.length === 1 ? 'una foto' : `${fallidas.length} fotos`}.
                  Revisa tu internet o vuelve a abrir la prenda.
                </p>
                <button
                  type="button"
                  onClick={reintentarFotos}
                  className="tap mt-1 text-label font-medium underline underline-offset-2"
                >
                  🔁 Reintentar
                </button>
              </div>
            )}
          </div>
        )}

        <div className="mt-5 space-y-2">
          <button
            type="button"
            onClick={() => void compartirConFotos()}
            disabled={ocupado || seleccionadas.length === 0 || !fotosListas}
            className="tap w-full rounded-[--radius-control] bg-accent px-4 py-3.5 font-semibold text-accent-ink disabled:opacity-40"
          >
            {ocupado ? 'Preparando…' : preparando ? 'Cargando fotos…' : '📤 Compartir con fotos'}
          </button>

          <button
            type="button"
            onClick={soloTexto}
            className="tap w-full rounded-[--radius-control] border border-line bg-surface px-4 py-3 font-medium"
          >
            💬 Solo texto a WhatsApp
          </button>

          <button
            type="button"
            onClick={() => void copiar()}
            className="tap w-full py-2 text-label text-muted"
          >
            📋 Copiar texto
          </button>
        </div>

        <p className="mt-3 pb-3 text-caption text-muted">
          WhatsApp a veces se queda solo con las fotos y quita el texto. Por eso lo copiamos
          siempre: si no aparece, mantén pulsado en el chat y pega.
        </p>
      </div>
    </div>
  );
}
