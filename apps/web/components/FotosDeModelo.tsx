'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

import { TIPOS_PRENDA } from '@/lib/data/agente';
import { firmarFotos } from '@/lib/data/inventory';
import { urlMediana } from '@/lib/fotos';
import {
  aJpeg,
  prepararFotoHd,
  selloDeSubida,
} from '@/lib/photos/prepare';
import { guardarFotoDeModelo, leerBancoDeModelos, miniaturaDeModelo } from '@/lib/photos/foto-modelo';
import { createClient } from '@/lib/supabase/client';

import { useToast, vibrar } from './Toast';

/**
 * Fotos de modelo (18/12/2026).
 *
 * Lista de las prendas disponibles SIN foto de modelo (las más nuevas
 * primero). Al tocar una se abre con su foto ya cargada (si tiene varias,
 * se elige cuál usa la IA tocando su miniatura; por defecto, la primera) y:
 *   · elige la foto de un modelo y toca «Generar»: la IA le pone la prenda
 *     (Función Edge `foto-modelo`), o
 *   · sube una foto que ya tiene con la prenda puesta («Ya tengo la foto»).
 * «Guardar» la deja PRIMERA y marca la prenda «con modelo» (RPC
 * `poner_foto_de_modelo`); luego pasa sola a la siguiente. Nunca toca el
 * estado de la prenda (reservada o vendida se queda igual).
 */

interface FotoFila {
  position: number;
  storage_path: string;
  thumb_path: string | null;
}

interface Prenda {
  id: string;
  code: string;
  aiDesc: string | null;
  fotos: FotoFila[];
  mini: string | null;
}

interface Resultado {
  fuente: 'ia' | 'propia';
  url: string;
  /** Archivo temporal de la IA en Storage (se borra al guardar o descartar). */
  path?: string;
  file?: File;
}

const LOTE = 60;
/** Notas rápidas para la IA (21/12); se pueden combinar y editar a mano. */
const NOTAS_RAPIDAS = ['Short no tan corto', 'Más suelto', 'Por fuera del pantalón', 'Con el cierre cerrado'];
const SIN_MODELO = 'ai_tipo.is.null,ai_tipo.not.in.(accesorio,zapatilla)';
const MAX_MODELOS = 8;
const claveModelos = (storeId: string) => `percha-modelos-ia:${storeId}`;

const COLUMNAS = 'id, code, created_at, ai_desc, item_photos(position, storage_path, thumb_path)';

function aPrenda(fila: Record<string, unknown>): Prenda {
  const fotos = ((fila.item_photos as FotoFila[] | null) ?? []).slice().sort((a, b) => a.position - b.position);
  const thumb = fotos[0]?.thumb_path;
  return {
    id: fila.id as string,
    code: fila.code as string,
    aiDesc: (fila.ai_desc as string | null) ?? null,
    fotos,
    mini: urlMediana(thumb && thumb !== 'x' ? thumb : null),
  };
}

/** "PR-000983" → "#983", como la dueña nombra las prendas. */
function corto(code: string): string {
  const n = code.match(/(\d+)$/)?.[1];
  return n ? `#${Number(n)}` : code;
}

export function FotosDeModelo({
  storeId,
  inicial,
  soloIds,
  pestanas,
}: {
  storeId: string;
  inicial: string | null;
  /** «A mano» (26/12): solo las que el dueño apartó para hacerlas él. */
  soloIds?: string[];
  /** Pestañas de /modelos, arriba de la lista. */
  pestanas?: ReactNode;
}) {
  const { mostrar } = useToast();

  // ── Lista ────────────────────────────────────────────────────────────
  const [tipo, setTipo] = useState<string | null>(null); // null = toda la ropa
  const [lista, setLista] = useState<Prenda[]>([]);
  const [faltan, setFaltan] = useState<number | null>(null);
  // Lo pone en true quien pide la carga (al abrir, al cambiar de tipo, «Ver más»).
  const [cargando, setCargando] = useState(true);
  const [hayMas, setHayMas] = useState(false);
  const [hechas, setHechas] = useState(0);

  /** Solo consulta; el estado lo pone `aplicar` (así el efecto no lo toca directo). */
  const consultar = useCallback(
    async (desde: number, tipoActual: string | null) => {
      const supabase = createClient();
      let consulta = supabase
        .from('items')
        .select(COLUMNAS)
        .eq('store_id', storeId)
        .eq('status', 'available')
        .eq('con_modelo', false)
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .order('code', { ascending: false })
        .range(desde, desde + LOTE - 1);
      let conteo = supabase
        .from('items')
        .select('id', { count: 'exact', head: true })
        .eq('store_id', storeId)
        .eq('status', 'available')
        .eq('con_modelo', false)
        .is('deleted_at', null);
      if (tipoActual) {
        consulta = consulta.eq('ai_tipo', tipoActual);
        conteo = conteo.eq('ai_tipo', tipoActual);
      } else {
        consulta = consulta.or(SIN_MODELO);
        conteo = conteo.or(SIN_MODELO);
      }
      if (soloIds) {
        consulta = consulta.in('id', soloIds);
        conteo = conteo.in('id', soloIds);
      }
      const [{ data, error }, { count }] = await Promise.all([consulta, conteo]);
      return {
        desde,
        error: error?.message ?? null,
        nuevas: (data ?? []).map((f) => aPrenda(f as Record<string, unknown>)),
        count: count ?? null,
      };
    },
    [storeId, soloIds],
  );

  const aplicar = useCallback(
    (r: Awaited<ReturnType<typeof consultar>>) => {
      setCargando(false);
      if (r.error) {
        mostrar(r.error);
        return;
      }
      setLista((previa) =>
        r.desde === 0 ? r.nuevas : [...previa, ...r.nuevas.filter((n) => !previa.some((p) => p.id === n.id))],
      );
      setFaltan(r.count);
      setHayMas(r.nuevas.length === LOTE);
    },
    [mostrar],
  );

  const cargar = useCallback(
    (desde: number, tipoActual: string | null) => consultar(desde, tipoActual).then(aplicar),
    [consultar, aplicar],
  );

  useEffect(() => {
    let vigente = true;
    void consultar(0, tipo).then((r) => {
      if (vigente) aplicar(r);
    });
    return () => {
      vigente = false;
    };
  }, [consultar, aplicar, tipo]);

  // ── Prenda abierta ───────────────────────────────────────────────────
  const [abierta, setAbierta] = useState<Prenda | null>(null);
  const [urlPrenda, setUrlPrenda] = useState<string | null>(null);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [generando, setGenerando] = useState(false);
  const [inicioGeneracion, setInicioGeneracion] = useState(0);
  const [ahora, setAhora] = useState(0);
  const segundos = Math.max(0, Math.round((ahora - inicioGeneracion) / 1000));
  const [guardando, setGuardando] = useState(false);
  // Nota para la IA de ESTA prenda (ej. «short no tan corto»); se borra al pasar a otra.
  const [nota, setNota] = useState('');
  // Cuál de las fotos de la prenda usa la IA (position). null = la primera.
  const [fotoElegida, setFotoElegida] = useState<number | null>(null);
  const generacionRef = useRef(0);
  const fotoActual = abierta ? (abierta.fotos.find((f) => f.position === fotoElegida) ?? abierta.fotos[0]) : undefined;
  const rutaPrenda = fotoActual?.storage_path;
  const miniActual = fotoActual?.thumb_path && fotoActual.thumb_path !== 'x' ? urlMediana(fotoActual.thumb_path) : null;

  const abrir = useCallback((prenda: Prenda | null) => {
    generacionRef.current += 1; // una generación en curso de otra prenda ya no sirve
    setAbierta(prenda);
    setResultado(null);
    setGenerando(false);
    setUrlPrenda(null);
    setNota('');
    setFotoElegida(null);
    if (typeof window !== 'undefined') window.scrollTo({ top: 0 });
  }, []);

  // Foto grande de la prenda abierta (la mediana se ve mientras llega).
  useEffect(() => {
    if (!rutaPrenda) return;
    let vigente = true;
    void firmarFotos(createClient(), [rutaPrenda]).then((urls) => {
      if (vigente) setUrlPrenda(urls.get(rutaPrenda) ?? null);
    });
    return () => {
      vigente = false;
    };
  }, [rutaPrenda]);

  const elegirFoto = (position: number) => {
    if (position === fotoActual?.position) return;
    setUrlPrenda(null);
    setFotoElegida(position);
  };

  // Desde la ficha de una prenda: ?prenda=PR-000983 la abre directo.
  useEffect(() => {
    if (!inicial) return;
    void (async () => {
      const { data } = await createClient()
        .from('items')
        .select(COLUMNAS)
        .eq('store_id', storeId)
        .eq('code', inicial)
        .is('deleted_at', null)
        .maybeSingle();
      if (data) abrir(aPrenda(data as Record<string, unknown>));
    })();
  }, [inicial, storeId, abrir]);

  const siguiente = useCallback(
    (quitar: boolean) => {
      if (!abierta) return;
      const indice = lista.findIndex((p) => p.id === abierta.id);
      const proxima = indice >= 0 ? lista[indice + 1] : lista[0];
      if (quitar) {
        setLista((previa) => previa.filter((p) => p.id !== abierta.id));
        setFaltan((n) => (n === null ? n : Math.max(0, n - 1)));
      }
      abrir(proxima ?? null);
      if (indice >= lista.length - 5 && hayMas && !cargando) {
        setCargando(true);
        void cargar(lista.length, tipo);
      }
    },
    [abierta, lista, abrir, hayMas, cargando, cargar, tipo],
  );

  // ── Modelos guardados (las fotos de persona que usa la dueña) ────────
  const [modelos, setModelos] = useState<Array<{ path: string; url: string | null }>>([]);
  const [modelo, setModelo] = useState<string | null>(null);
  const [subiendoModelo, setSubiendoModelo] = useState(false);

  useEffect(() => {
    let rutas: string[] = [];
    try {
      const guardadas = JSON.parse(localStorage.getItem(claveModelos(storeId)) ?? '[]');
      if (Array.isArray(guardadas)) rutas = guardadas.filter((r) => typeof r === 'string').slice(0, MAX_MODELOS);
    } catch {
      /* sin modelos guardados */
    }
    void (async () => {
      const supabase = createClient();
      const urls = await firmarFotos(supabase, rutas, 24 * 3600);
      const recientes = rutas.map((path) => ({ path, url: urls.get(path) ?? null }));
      setModelos(recientes);
      setModelo((elegido) => elegido ?? rutas[0] ?? null);
      // 26/12: también las del banco; antes, en un equipo nuevo no salía ninguna.
      const banco = await leerBancoDeModelos(supabase, storeId).catch(() => []);
      const delBanco = await Promise.all(
        banco
          .filter((m) => !rutas.includes(m.path))
          .map(async (m) => ({ path: m.path, url: await miniaturaDeModelo(supabase, m.path) })),
      );
      setModelos((previa) => [...previa, ...delBanco.filter((m) => !previa.some((p) => p.path === m.path))]);
      setModelo((elegido) => elegido ?? delBanco[0]?.path ?? null);
    })();
  }, [storeId]);

  const recordarModelos = (lista: Array<{ path: string; url: string | null }>) => {
    try {
      localStorage.setItem(claveModelos(storeId), JSON.stringify(
          // Las del banco ya viven en la base: aquí solo las recientes de este equipo.
          lista.map((m) => m.path).filter((r) => !/_modelos\/(dama|varon)\//.test(r)).slice(0, MAX_MODELOS),
        ));
    } catch {
      /* el navegador no deja guardar: igual sirve mientras siga abierta */
    }
  };

  const subirModelo = async (archivo: File | undefined) => {
    if (!archivo) return;
    setSubiendoModelo(true);
    try {
      const jpeg = await aJpeg(archivo);
      // La foto de la persona va en buena calidad: de ella sale la cara.
      const hd = await prepararFotoHd(jpeg);
      const path = `${storeId}/_modelos/${selloDeSubida()}.jpg`;
      const supabase = createClient();
      const { error } = await supabase.storage
        .from('item-photos')
        .upload(path, hd.blob, { contentType: 'image/jpeg' });
      if (error) throw error;
      const url = (await firmarFotos(supabase, [path], 24 * 3600)).get(path) ?? null;
      const nuevos = [{ path, url }, ...modelos.filter((m) => m.path !== path)];
      setModelos(nuevos);
      setModelo(path);
      recordarModelos(nuevos);
    } catch (e) {
      mostrar(e instanceof Error ? e.message : 'No se pudo subir la foto del modelo');
    } finally {
      setSubiendoModelo(false);
    }
  };

  const olvidarModelo = (path: string) => {
    const nuevos = modelos.filter((m) => m.path !== path);
    setModelos(nuevos);
    recordarModelos(nuevos);
    if (modelo === path) setModelo(nuevos[0]?.path ?? null);
  };

  // ── Generar / usar foto propia / guardar ─────────────────────────────
  useEffect(() => {
    if (!generando) return;
    const t = setInterval(() => setAhora(Date.now()), 1000);
    return () => clearInterval(t);
  }, [generando]);

  const borrarTemporal = (r: Resultado | null) => {
    if (r?.fuente === 'ia' && r.path) void createClient().storage.from('item-photos').remove([r.path]);
    if (r?.fuente === 'propia') URL.revokeObjectURL(r.url);
  };

  const generar = async () => {
    if (!abierta || !modelo) return;
    const turno = ++generacionRef.current;
    borrarTemporal(resultado);
    setResultado(null);
    const ya = Date.now();
    setInicioGeneracion(ya);
    setAhora(ya);
    setGenerando(true);
    try {
      const { data, error } = await createClient().functions.invoke('foto-modelo', {
        body: { itemId: abierta.id, personaPath: modelo, nota: nota.trim(), fotoPosicion: fotoActual?.position },
      });
      if (turno !== generacionRef.current) return;
      if (error || !data?.ok) {
        mostrar((data?.error as string | undefined) ?? 'No se pudo generar. Prueba otra vez.');
        return;
      }
      setResultado({ fuente: 'ia', url: data.url as string, path: data.path as string });
      vibrar();
    } catch {
      if (turno === generacionRef.current) mostrar('No se pudo generar. Revisa tu internet.');
    } finally {
      if (turno === generacionRef.current) setGenerando(false);
    }
  };

  const usarPropia = (archivo: File | undefined) => {
    if (!archivo) return;
    borrarTemporal(resultado);
    setResultado({ fuente: 'propia', url: URL.createObjectURL(archivo), file: archivo });
  };

  const descartar = () => {
    borrarTemporal(resultado);
    setResultado(null);
  };

  const guardar = async () => {
    if (!abierta || !resultado) return;
    setGuardando(true);
    try {
      const jpeg =
        resultado.fuente === 'propia' && resultado.file
          ? await aJpeg(resultado.file)
          : new File([await (await fetch(resultado.url)).blob()], 'modelo.jpg', { type: 'image/jpeg' });

      const supabase = createClient();
      await guardarFotoDeModelo(supabase, storeId, abierta.id, jpeg);
      // Si estaba apuntada para hacerla a mano, ya está hecha.
      await supabase.from('fotos_modelo_cola').delete().eq('item_id', abierta.id);

      borrarTemporal(resultado);
      vibrar([10, 40, 10]);
      mostrar(`✓ ${corto(abierta.code)} ya tiene foto de modelo`);
      setHechas((n) => n + 1);
      siguiente(true);
    } catch (e) {
      mostrar(e instanceof Error ? e.message : 'No se pudo guardar');
    } finally {
      setGuardando(false);
    }
  };

  // ── Pantallas ────────────────────────────────────────────────────────
  const chips = (
    <div className="-mx-1 mt-3 flex gap-1.5 overflow-x-auto px-1 pb-1">
      {[{ tipo: null as string | null, etiqueta: 'Toda la ropa', emoji: '👕' }, ...TIPOS_PRENDA].map((t) => (
        <button
          key={t.tipo ?? 'todo'}
          type="button"
          onClick={() => {
            if (t.tipo === tipo) return;
            setCargando(true);
            setTipo(t.tipo);
          }}
          className={`tap shrink-0 rounded-full border px-3 py-1.5 text-caption ${
            tipo === t.tipo ? 'border-accent bg-accent-soft font-medium' : 'border-line bg-bg'
          }`}
        >
          {t.emoji} {t.etiqueta}
        </button>
      ))}
    </div>
  );

  if (!abierta) {
    return (
      <div className="mx-auto max-w-3xl px-4 pb-24 pt-safe">
        <header className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-bg/95 py-3 backdrop-blur">
          <Link href="/" className="tap text-label text-muted">
            ‹ Salir
          </Link>
          <p className="text-label font-semibold" role="status">
            {faltan === null ? 'Cargando…' : `Faltan ${faltan}`}
            {hechas > 0 && <span className="font-normal text-muted"> · hechas {hechas}</span>}
          </p>
          <span className="w-12" />
        </header>
        {pestanas}
        <h1 className="mt-3 text-title">{soloIds ? '✋ Las hago yo' : '📸 Falta foto de modelo'}</h1>
        <p className="text-caption text-muted">
          {soloIds ? 'Las que apartaste para hacerlas a mano' : 'Disponibles sin foto de modelo · las nuevas primero'}
        </p>
        {chips}

        {lista.length === 0 && !cargando ? (
          <p className="py-16 text-center text-label text-muted">{soloIds ? 'No tienes ninguna apartada para hacer a mano.' : 'Todas tienen foto de modelo 🎉'}</p>
        ) : (
          <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
            {lista.map((p) => (
              <button key={p.id} type="button" onClick={() => abrir(p)} className="tap text-left">
                <div
                  className="aspect-[3/4] w-full rounded-[--radius-control] bg-line bg-cover bg-center"
                  style={p.mini ? { backgroundImage: `url("${p.mini}")` } : undefined}
                />
                <p className="mt-1 text-caption font-medium">{corto(p.code)}</p>
              </button>
            ))}
          </div>
        )}
        {hayMas && (
          <button
            type="button"
            onClick={() => {
              setCargando(true);
              void cargar(lista.length, tipo);
            }}
            disabled={cargando}
            className="tap mt-4 w-full rounded-[--radius-control] border border-line bg-surface py-3 text-label"
          >
            {cargando ? 'Cargando…' : 'Ver más'}
          </button>
        )}
      </div>
    );
  }

  const grande = resultado?.url ?? urlPrenda;

  const campoNota = (
    <div className="mt-4">
      <label htmlFor="nota-ia" className="text-label font-medium">
        Nota para la IA <span className="font-normal text-muted">(opcional)</span>
      </label>
      <input
        id="nota-ia"
        type="text"
        value={nota}
        maxLength={200}
        onChange={(e) => setNota(e.target.value)}
        placeholder="Ej: short no tan corto, polo por fuera"
        className="mt-1.5 w-full rounded-[--radius-control] border border-line bg-surface px-3 py-2.5 text-label"
      />
      <div className="-mx-1 mt-2 flex gap-1.5 overflow-x-auto px-1 pb-1">
        {NOTAS_RAPIDAS.map((n) => (
          <button
            key={n}
            type="button"
            onClick={() =>
              setNota((previa) =>
                previa.toLowerCase().includes(n.toLowerCase())
                  ? previa
                  : previa.trim()
                    ? `${previa.trim()}, ${n.toLowerCase()}`
                    : n,
              )
            }
            className="tap shrink-0 rounded-full border border-line bg-bg px-3 py-1.5 text-caption"
          >
            + {n}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <div className="mx-auto max-w-3xl px-4 pb-24 pt-safe">
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-bg/95 py-3 backdrop-blur">
        <button type="button" onClick={() => abrir(null)} className="tap text-label text-muted">
          ‹ Lista
        </button>
        <p className="text-label font-semibold">
          {corto(abierta.code)}
          {faltan !== null && <span className="font-normal text-muted"> · faltan {faltan}</span>}
        </p>
        <button
          type="button"
          onClick={() => {
            descartar();
            siguiente(false);
          }}
          className="tap text-label text-accent"
        >
          Saltar ›
        </button>
      </header>

      <div className="relative mt-3">
        <div
          className="flex h-[50dvh] w-full items-center justify-center overflow-hidden rounded-[--radius-card] bg-line bg-contain bg-center bg-no-repeat"
          style={!resultado && miniActual ? { backgroundImage: `url("${miniActual}")` } : undefined}
        >
          {grande && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={grande} alt={resultado ? 'Foto con modelo' : 'Foto de la prenda'} className="h-full w-full object-contain" />
          )}
          {generando && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-[--radius-card] bg-bg/80 text-center">
              <span className="text-title" aria-hidden>
                ✨
              </span>
              <p className="text-label font-semibold">Poniéndole la prenda al modelo…</p>
              <p className="text-caption text-muted">{segundos} s · suele tardar 30–60 s</p>
            </div>
          )}
        </div>
        <span className="absolute left-2 top-2 rounded-full bg-bg/90 px-2.5 py-1 text-caption font-medium">
          {resultado ? (resultado.fuente === 'ia' ? '✨ Generada' : '📷 Tu foto') : 'Prenda'}
        </span>
        {resultado && miniActual && (
          <div
            className="absolute bottom-2 right-2 h-24 w-[72px] rounded-[--radius-control] border-2 border-bg bg-line bg-cover bg-center shadow"
            style={{ backgroundImage: `url("${miniActual}")` }}
            aria-label="Prenda"
          />
        )}
      </div>

      {resultado ? (
        <div className="mt-4 space-y-2">
          {resultado.fuente === 'ia' && (
            <p className="text-caption text-muted">
              ¿No quedó bien? Escribe una nota abajo y toca «Otra vez».
            </p>
          )}
          <button
            type="button"
            onClick={() => void guardar()}
            disabled={guardando}
            className="tap w-full rounded-[--radius-control] bg-accent py-3.5 font-medium text-accent-ink disabled:opacity-50"
          >
            {guardando ? 'Guardando…' : '✅ Guardar · va primera'}
          </button>
          <div className="flex gap-2">
            {resultado.fuente === 'ia' && (
              <button
                type="button"
                onClick={() => void generar()}
                disabled={guardando}
                className="tap flex-1 rounded-[--radius-control] border border-line bg-surface py-3 text-label"
              >
                🔄 Otra vez
              </button>
            )}
            <button
              type="button"
              onClick={descartar}
              disabled={guardando}
              className="tap flex-1 rounded-[--radius-control] border border-line bg-surface py-3 text-label"
            >
              ✕ Descartar
            </button>
          </div>
          {resultado.fuente === 'ia' && campoNota}
        </div>
      ) : (
        <>
          {abierta.fotos.length > 1 && (
            <>
              <p className="mt-4 text-label font-medium">
                Foto de la prenda <span className="font-normal text-muted">(la que usa la IA)</span>
              </p>
              <div className="-mx-1 mt-2 flex gap-2 overflow-x-auto px-1 pb-1">
                {abierta.fotos.map((f, i) => {
                  const mini = f.thumb_path && f.thumb_path !== 'x' ? urlMediana(f.thumb_path) : null;
                  const elegida = f.position === fotoActual?.position;
                  return (
                    <button
                      key={f.storage_path}
                      type="button"
                      onClick={() => elegirFoto(f.position)}
                      disabled={generando}
                      aria-pressed={elegida}
                      aria-label={`Usar la foto ${i + 1}`}
                      className={`tap relative block h-20 w-16 shrink-0 rounded-[--radius-control] bg-line bg-cover bg-center ${
                        elegida ? 'ring-2 ring-accent ring-offset-2 ring-offset-bg' : 'opacity-60'
                      }`}
                      style={mini ? { backgroundImage: `url("${mini}")` } : undefined}
                    >
                      <span className="absolute bottom-0.5 left-0.5 rounded bg-bg/90 px-1 text-[11px] font-medium leading-tight">
                        {i + 1}
                      </span>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          <p className="mt-4 text-label font-medium">Modelo</p>
          <div className="-mx-1 mt-2 flex gap-2 overflow-x-auto px-1 pb-1">
            <label className="tap flex h-20 w-16 shrink-0 cursor-pointer flex-col items-center justify-center rounded-[--radius-control] border border-dashed border-line bg-surface text-center text-caption text-muted">
              <span className="text-title leading-none">{subiendoModelo ? '…' : '+'}</span>
              Subir
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                disabled={subiendoModelo}
                onChange={(e) => {
                  void subirModelo(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </label>
            {modelos.map((m) => (
              <div key={m.path} className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => setModelo(m.path)}
                  aria-pressed={modelo === m.path}
                  className={`tap block h-20 w-16 rounded-[--radius-control] bg-line bg-cover bg-center ${
                    modelo === m.path ? 'ring-2 ring-accent ring-offset-2 ring-offset-bg' : 'opacity-70'
                  }`}
                  style={m.url ? { backgroundImage: `url("${m.url}")` } : undefined}
                  aria-label="Elegir este modelo"
                />
                <button
                  type="button"
                  onClick={() => olvidarModelo(m.path)}
                  className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full border border-line bg-bg text-[11px] leading-none text-muted"
                  aria-label="Quitar este modelo"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
          {modelos.length === 0 && (
            <p className="mt-1 text-caption text-muted">
              Sube la foto de una persona (de frente, de cuerpo entero o de la cintura para arriba). Queda guardada para las
              siguientes prendas.
            </p>
          )}

          {campoNota}

          <div className="mt-4 space-y-2">
            <button
              type="button"
              onClick={() => void generar()}
              disabled={!modelo || generando}
              className="tap w-full rounded-[--radius-control] bg-accent py-3.5 font-medium text-accent-ink disabled:opacity-40"
            >
              {generando ? 'Generando…' : '✨ Generar foto con modelo'}
            </button>
            <label className="tap flex w-full cursor-pointer items-center justify-center rounded-[--radius-control] border border-line bg-surface py-3 text-label">
              📷 Ya tengo la foto con modelo
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={(e) => {
                  usarPropia(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
          {abierta.aiDesc && <p className="mt-4 text-caption text-muted">{abierta.aiDesc}</p>}
        </>
      )}
    </div>
  );
}
