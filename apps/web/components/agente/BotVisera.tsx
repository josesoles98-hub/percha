'use client';

import { useEffect, useRef, useState } from 'react';

import { useToast, vibrar } from '@/components/Toast';
import { createClient } from '@/lib/supabase/client';

interface Gorra {
  titulo: string;
  precio: number;
  disponible: boolean;
  foto: string | null;
  handle: string;
}
interface Respuesta {
  respuesta: string;
  necesitaOk: boolean;
  nota: string;
  gorras: Gorra[];
  cuenta: { subtotal: number; total: number; adelanto: number } | null;
}
interface Mensaje {
  id: number;
  de: 'cliente' | 'tienda';
  texto: string;
  foto?: string;
  detalle?: Respuesta;
}
interface Correccion {
  id: string;
  customer_message: string;
  final_reply: string;
}

const EJEMPLOS = [
  'Hola, vi el anuncio de 2x99',
  '¿Tienen gorras Nike negras?',
  '¿Cómo es lo de pagar contra entrega?',
  'Ya le yapeé',
  '¿Me la deja a 40?',
  'Mándeme la clave para recoger',
];

async function llamar<T>(body: Record<string, unknown>): Promise<{ data: T; error: null } | { data: null; error: string }> {
  const { data, error } = await createClient().functions.invoke('agente-visera', { body });
  if (!error) return { data: data as T, error: null };
  const cuerpo = await (error as { context?: Response }).context?.json().catch(() => null);
  return { data: null, error: (cuerpo?.error as string | undefined) ?? 'No se pudo conectar con el bot. Prueba otra vez.' };
}

/** Achica la foto a 1200 px y la pasa a JPEG: gasta menos datos y menos IA. */
async function aJpeg(archivo: File): Promise<string> {
  const img = await createImageBitmap(archivo);
  const escala = Math.min(1, 1200 / Math.max(img.width, img.height));
  const lienzo = document.createElement('canvas');
  lienzo.width = Math.round(img.width * escala);
  lienzo.height = Math.round(img.height * escala);
  lienzo.getContext('2d')!.drawImage(img, 0, 0, lienzo.width, lienzo.height);
  img.close();
  return lienzo.toDataURL('image/jpeg', 0.82).split(',')[1]!;
}

export function BotVisera({ storeId, esDueno }: { storeId: string; esDueno: boolean }) {
  const { mostrar } = useToast();
  const [mensajes, setMensajes] = useState<Mensaje[]>([]);
  const [texto, setTexto] = useState('');
  const [foto, setFoto] = useState<string | null>(null);
  const [pensando, setPensando] = useState(false);
  const [cerebro, setCerebro] = useState<string | null>(null);
  const [correcciones, setCorrecciones] = useState<Correccion[]>([]);
  const [guardando, setGuardando] = useState(false);
  const fin = useRef<HTMLDivElement>(null);
  const id = useRef(0);
  /** Cambia al reiniciar: una respuesta que llega tarde no entra al chat nuevo. */
  const vuelta = useRef(0);

  useEffect(() => {
    void llamar<{ cerebro: string; correcciones: Correccion[] }>({ tipo: 'inicio' }).then(({ data, error }) => {
      if (error !== null) return mostrar(error);
      setCerebro(data.cerebro);
      setCorrecciones(data.correcciones);
    });
  }, [mostrar]);

  useEffect(() => {
    if (mensajes.length) fin.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [mensajes.length, pensando]);

  async function enviar(contenido: string, conFoto: string | null = null) {
    if (pensando || (!contenido.trim() && !conFoto)) return;
    const mio: Mensaje = { id: ++id.current, de: 'cliente', texto: contenido.trim(), ...(conFoto ? { foto: conFoto } : {}) };
    const chat = [...mensajes, mio];
    const estaVuelta = vuelta.current;
    setMensajes(chat);
    setTexto('');
    setFoto(null);
    setPensando(true);
    const { data, error } = await llamar<Respuesta>({
      tipo: 'probar',
      mensajes: chat.map(({ de, texto: t, foto: f }) => ({ de, texto: t, foto: f })),
    });
    if (estaVuelta !== vuelta.current) return;
    setPensando(false);
    if (error !== null) {
      // Vuelve a la caja para no tener que escribirlo otra vez.
      setMensajes(mensajes);
      setTexto(contenido);
      setFoto(conFoto);
      return mostrar(error);
    }
    setMensajes([...chat, { id: ++id.current, de: 'tienda', texto: data.respuesta, detalle: data }]);
  }

  async function corregir(m: Mensaje, final: string): Promise<boolean> {
    const i = mensajes.findIndex((x) => x.id === m.id);
    let desde = i;
    while (desde > 0 && mensajes[desde - 1]!.de === 'cliente') desde--;
    const cliente = mensajes.slice(desde, i).map((x) => x.texto || '[foto]').join('\n');
    const { data, error } = await llamar<{ correccion: Correccion }>({
      tipo: 'corregir',
      cliente,
      propuesta: m.detalle?.respuesta ?? m.texto,
      final,
    });
    if (error !== null) {
      mostrar(error);
      return false;
    }
    setMensajes((previos) => previos.map((x) => (x.id === m.id ? { ...x, texto: final } : x)));
    setCorrecciones((previas) => [data.correccion, ...previas]);
    vibrar();
    mostrar('Aprendido 👌');
    return true;
  }

  async function olvidar(correccion: Correccion) {
    const { error } = await llamar({ tipo: 'olvidar', id: correccion.id });
    if (error !== null) return mostrar(error);
    setCorrecciones((previas) => previas.filter((c) => c.id !== correccion.id));
    mostrar('Corrección borrada');
  }

  async function guardarCerebro() {
    if (!cerebro?.trim()) return mostrar('Las instrucciones no pueden quedar vacías');
    setGuardando(true);
    const supabase = createClient();
    // Si ya hay fila solo se toca el texto; si no, se crea con todo apagado.
    const { data, error } = await supabase.from('agent_settings').update({ cerebro }).eq('store_id', storeId).select('store_id');
    const fallo =
      error ??
      (data.length
        ? null
        : (await supabase.from('agent_settings').insert({ store_id: storeId, cerebro, enabled: false, daily_summary: false })).error);
    setGuardando(false);
    mostrar(fallo ? 'No se guardó, prueba otra vez' : 'Instrucciones guardadas');
  }

  return (
    <>
      <p className="mt-2 rounded-[--radius-card] border border-status-available/40 bg-status-available/10 px-4 py-3 text-label">
        🧪 <strong>Modo prueba.</strong> Escribe como si fueras un cliente. Nada de esto le llega a nadie.
      </p>

      <section className="mt-4 rounded-[--radius-card] border border-line bg-surface p-3">
        {mensajes.length === 0 && (
          <div className="py-2">
            <p className="text-label text-muted">Toca un ejemplo o escribe el tuyo:</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {EJEMPLOS.map((e) => (
                <button
                  key={e}
                  type="button"
                  onClick={() => void enviar(e)}
                  className="tap rounded-[--radius-control] border border-line bg-bg px-3 py-2 text-left text-label"
                >
                  {e}
                </button>
              ))}
            </div>
          </div>
        )}
        <ul className="space-y-3">
          {mensajes.map((m) => (
            <Burbuja key={m.id} mensaje={m} onCorregir={esDueno ? corregir : null} />
          ))}
        </ul>
        {pensando && <p className="mt-3 text-label text-muted">El bot está escribiendo…</p>}
        <div ref={fin} />

        {foto && (
          <div className="mt-3 flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`data:image/jpeg;base64,${foto}`} alt="Foto por enviar" className="h-16 w-16 rounded object-cover" />
            <button type="button" onClick={() => setFoto(null)} className="tap text-label text-muted underline">
              Quitar foto
            </button>
          </div>
        )}
        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void enviar(texto, foto);
          }}
        >
          <label className="tap flex shrink-0 cursor-pointer items-center rounded-[--radius-control] border border-line bg-bg px-3">
            <span aria-hidden="true">📷</span>
            <span className="sr-only">Agregar foto de una gorra</span>
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={(e) => {
                const archivo = e.target.files?.[0];
                e.target.value = '';
                if (archivo) aJpeg(archivo).then(setFoto, () => mostrar('No se pudo abrir esa foto'));
              }}
            />
          </label>
          <input
            aria-label="Mensaje del cliente"
            placeholder="Escribe como cliente…"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            className="min-w-0 flex-1 rounded-[--radius-control] border border-line bg-bg px-3 py-2.5 text-body outline-none focus:border-accent"
          />
          <button
            type="submit"
            disabled={pensando || (!texto.trim() && !foto)}
            className="tap shrink-0 rounded-[--radius-control] bg-accent px-4 font-semibold text-accent-ink disabled:opacity-40"
          >
            Enviar
          </button>
        </form>
      </section>

      {mensajes.length > 0 && (
        <button
          type="button"
          onClick={() => {
            vuelta.current++;
            setMensajes([]);
            setPensando(false);
          }}
          className="tap mt-2 text-label text-muted underline"
        >
          Empezar otro chat
        </button>
      )}

      {esDueno && cerebro !== null && (
        <details className="mt-6">
          <summary className="tap cursor-pointer font-semibold">📖 Instrucciones del bot</summary>
          <p className="mt-1 text-caption text-muted">Esto es lo que sabe de tu negocio. Las gorras y sus precios los lee solo de tu web.</p>
          <textarea
            aria-label="Instrucciones del bot"
            value={cerebro}
            onChange={(e) => setCerebro(e.target.value)}
            rows={18}
            className="mt-2 w-full rounded-[--radius-control] border border-line bg-surface p-3 text-label outline-none focus:border-accent"
          />
          <button
            type="button"
            disabled={guardando}
            onClick={() => void guardarCerebro()}
            className="tap mt-2 w-full rounded-[--radius-control] bg-accent px-3 py-2.5 font-semibold text-accent-ink disabled:opacity-40"
          >
            Guardar instrucciones
          </button>
        </details>
      )}

      {esDueno && correcciones.length > 0 && (
        <details className="mt-4">
          <summary className="tap cursor-pointer font-semibold">✏️ Lo que le enseñaste ({correcciones.length})</summary>
          <ul className="mt-2 space-y-2">
            {correcciones.map((c) => (
              <li key={c.id} className="rounded-[--radius-card] border border-line bg-surface p-3 text-label">
                <p className="text-muted">Cliente: {c.customer_message}</p>
                <p className="mt-1 whitespace-pre-line">{c.final_reply}</p>
                <button type="button" onClick={() => void olvidar(c)} className="tap mt-1 text-caption text-muted underline">
                  Olvidar esto
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

function Burbuja({
  mensaje: m,
  onCorregir,
}: {
  mensaje: Mensaje;
  onCorregir: ((m: Mensaje, final: string) => Promise<boolean>) | null;
}) {
  const [edicion, setEdicion] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  if (m.de === 'cliente') {
    return (
      <li className="mr-10 w-fit max-w-[85%] rounded-[--radius-card] border border-line bg-bg px-3 py-2">
        {m.foto && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`data:image/jpeg;base64,${m.foto}`} alt="Foto del cliente" className="mb-1 max-h-48 rounded" />
        )}
        <p className="whitespace-pre-line break-words">{m.texto}</p>
      </li>
    );
  }

  const d = m.detalle;
  return (
    <li className="ml-auto w-fit max-w-[90%]">
      <div className="rounded-[--radius-card] bg-status-available/15 px-3 py-2">
        <p className="whitespace-pre-line break-words">{m.texto || 'No respondería nada.'}</p>
      </div>
      {d && (
        <div className="mt-1 text-caption">
          <p className={d.necesitaOk ? 'text-status-reserved' : 'text-status-available'}>
            {d.necesitaOk ? '✋ Esperaría tu OK' : '✅ Podría salir sola'}
          </p>
          {d.nota && <p className="text-muted">{d.nota}</p>}
          {d.gorras.map((g) => (
            <p key={g.handle} className="mt-1 flex items-center gap-2 text-muted">
              {g.foto && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={`${g.foto}${g.foto.includes('?') ? '&' : '?'}width=120`} alt="" className="h-10 w-10 rounded object-cover" />
              )}
              {g.titulo} · {g.disponible ? `S/ ${g.precio}` : 'agotada'}
            </p>
          ))}
          {d.cuenta && (
            <p className="mt-1 text-muted">
              🧮 Gorras S/ {d.cuenta.subtotal} + envío S/ 10 = S/ {d.cuenta.total}
            </p>
          )}
          {onCorregir && edicion === null && (
            <button type="button" onClick={() => setEdicion(m.texto)} className="tap mt-1 text-muted underline">
              ✏️ Yo lo diría así…
            </button>
          )}
        </div>
      )}
      {onCorregir && edicion !== null && (
        <div className="mt-2 text-label">
          <textarea
            aria-label="Cómo lo dirías tú"
            value={edicion}
            onChange={(e) => setEdicion(e.target.value)}
            rows={6}
            className="w-full rounded-[--radius-control] border border-line bg-bg p-3 outline-none focus:border-accent"
          />
          <div className="mt-1 flex gap-2">
            <button type="button" onClick={() => setEdicion(null)} className="tap flex-1 rounded-[--radius-control] border border-line px-3 py-2">
              Cancelar
            </button>
            <button
              type="button"
              disabled={ocupado || !edicion.trim() || edicion.trim() === m.texto}
              onClick={async () => {
                setOcupado(true);
                const listo = await onCorregir(m, edicion.trim());
                setOcupado(false);
                if (listo) setEdicion(null);
              }}
              className="tap flex-1 rounded-[--radius-control] bg-accent px-3 py-2 font-semibold text-accent-ink disabled:opacity-40"
            >
              Enseñarle
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
