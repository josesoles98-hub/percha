'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { aJpeg } from '@/lib/photos/prepare';
import { createClient } from '@/lib/supabase/client';
import { useToast, vibrar } from './Toast';

export type AjustesRegistro = {
  activo: boolean;
  responder: boolean;
  grupoId: string | null;
  grupoNombre: string | null;
  webhook: string;
};

export type PrendaVista = { code: string; descripcion: string; precio: string; foto: string | null };

export type FilaRegistro = {
  id: string;
  autor: string | null;
  enviadoAt: string;
  foto: string | null;
  leido: string;
  estadoLeido: string | null;
  accion: string;
  detalle: string | null;
  deshecho: boolean;
  sePuedeDeshacer: boolean;
  prenda: PrendaVista | null;
  sugerida: PrendaVista | null;
  candidatas: PrendaVista[];
};

/** Fotos que se leen a la vez (cada una tarda unos segundos en la IA). */
const A_LA_VEZ = 3;
/** Lado máximo de la copia que se sube: alcanza para leer el sticker y pesa poco. */
const LADO = 1600;

function numero(code: string) {
  return code.replace(/^[A-Z]+-0*/, '');
}

function cuando(iso: string) {
  return new Date(iso).toLocaleString('es-PE', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Lima',
  });
}

function resultado(f: FilaRegistro) {
  if (f.deshecho) return '↩️ Deshecho';
  switch (f.accion) {
    case 'vendida':
      return '✅ Marcada vendida';
    case 'separada':
      return '🟡 Marcada separada';
    case 'ya_estaba':
      return `ℹ️ ${f.detalle ?? 'Ya estaba marcada'}`;
    case 'duda':
      return '❓ ¿Cuál es? Toca la correcta';
    case 'ignorada':
      return `— ${f.detalle ?? 'Sin sticker, no hizo nada'}`;
    case 'error':
      return `⚠️ ${f.detalle ?? 'Error'}`;
    default:
      return '⏳ Leyendo…';
  }
}

/** Foto → JPEG de máximo 1600 px (las del iPhone pueden venir en HEIC; las capturas, en PNG). */
async function aJpegLiviano(file: File): Promise<Blob> {
  const fuente = /hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name) ? await aJpeg(file) : file;
  const url = URL.createObjectURL(fuente);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const escala = Math.min(1, LADO / Math.max(img.naturalWidth, img.naturalHeight));
    const lienzo = document.createElement('canvas');
    lienzo.width = Math.round(img.naturalWidth * escala);
    lienzo.height = Math.round(img.naturalHeight * escala);
    lienzo.getContext('2d')!.drawImage(img, 0, 0, lienzo.width, lienzo.height);
    return await new Promise<Blob>((ok, mal) =>
      lienzo.toBlob((b) => (b ? ok(b) : mal(new Error('No se pudo preparar la foto'))), 'image/jpeg', 0.85),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Subir fotos con sticker + lo que leyó (con Deshacer y «¿cuál es?») + el grupo de WhatsApp (opcional). */
export function RegistroWhatsApp({
  storeId,
  ajustes,
  filas,
}: {
  storeId: string;
  ajustes: AjustesRegistro | null;
  filas: FilaRegistro[];
}) {
  const router = useRouter();
  const { mostrar } = useToast();
  const entrada = useRef<HTMLInputElement>(null);
  const [deshechas, setDeshechas] = useState<Record<string, true>>({});
  const [conf, setConf] = useState(ajustes);
  const [progreso, setProgreso] = useState<{ total: number; listas: number } | null>(null);
  const [eligiendo, setEligiendo] = useState<string | null>(null);
  const fallidas = filas.filter((f) => f.accion === 'error' && !!f.foto && !f.sePuedeDeshacer);

  async function subir(archivos: File[]) {
    if (!archivos.length) return;
    const supabase = createClient();
    setProgreso({ total: archivos.length, listas: 0 });
    let fallidas = 0;
    const cola = [...archivos];

    async function trabajador() {
      for (let archivo = cola.shift(); archivo; archivo = cola.shift()) {
        try {
          const jpeg = await aJpegLiviano(archivo);
          const ruta = `${storeId}/_registro/app-${crypto.randomUUID()}.jpg`;
          const { error: errorSubida } = await supabase.storage
            .from('item-photos')
            .upload(ruta, jpeg, { contentType: 'image/jpeg' });
          if (errorSubida) throw errorSubida;
          const { error } = await supabase.functions.invoke('registro-whatsapp', { body: { subida: { storeId, ruta } } });
          if (error) throw error;
        } catch {
          fallidas++;
        }
        setProgreso((p) => (p ? { ...p, listas: p.listas + 1 } : p));
        router.refresh();
      }
    }

    await Promise.all(Array.from({ length: Math.min(A_LA_VEZ, archivos.length) }, trabajador));
    setProgreso(null);
    vibrar();
    mostrar(fallidas ? `Listo, pero ${fallidas} no se pudieron subir. Intenta de nuevo.` : 'Listo ✅');
    router.refresh();
  }

  async function elegir(f: FilaRegistro, code: string | null) {
    setEligiendo(f.id);
    const { data, error } = await createClient().functions.invoke('registro-whatsapp', {
      body: { confirmar: { filaId: f.id, code } },
    });
    setEligiendo(null);
    if (error || data?.error) {
      mostrar(data?.error ?? 'No se pudo marcar. Intenta de nuevo.');
      return;
    }
    vibrar();
    router.refresh();
  }

  async function reintentar(lista: FilaRegistro[]) {
    if (!lista.length) return;
    const supabase = createClient();
    setProgreso({ total: lista.length, listas: 0 });
    let fallidas = 0;
    const cola = [...lista];
    async function trabajador() {
      for (let f = cola.shift(); f; f = cola.shift()) {
        const { data, error } = await supabase.functions.invoke('registro-whatsapp', { body: { reintentar: { filaId: f.id } } });
        if (error || data?.error || data?.accion === 'error') fallidas++;
        setProgreso((p) => (p ? { ...p, listas: p.listas + 1 } : p));
        router.refresh();
      }
    }
    await Promise.all(Array.from({ length: Math.min(A_LA_VEZ, lista.length) }, trabajador));
    setProgreso(null);
    vibrar();
    mostrar(fallidas ? `${fallidas} siguen sin poder leerse.` : 'Listo ✅');
    router.refresh();
  }

  async function deshacer(f: FilaRegistro) {
    const { data, error } = await createClient().rpc('registro_deshacer', { p_id: f.id });
    if (error || data !== 'ok') {
      mostrar(data === 'la prenda cambió después' ? 'La prenda cambió después: corrígela a mano.' : 'No se pudo deshacer.');
      return;
    }
    vibrar();
    setDeshechas((d) => ({ ...d, [f.id]: true }));
    router.refresh();
  }

  async function cambiar(campo: 'activo' | 'responder', valor: boolean) {
    if (!conf) return;
    const { error } = await createClient()
      .from('registro_ajustes')
      .update({ [campo]: valor, updated_at: new Date().toISOString() })
      .eq('store_id', storeId);
    if (error) {
      mostrar('No se pudo guardar.');
      return;
    }
    setConf({ ...conf, [campo]: valor });
  }

  async function copiar(texto: string) {
    try {
      await navigator.clipboard.writeText(texto);
      mostrar('Link copiado');
    } catch {
      mostrar('No se pudo copiar: mantén apretado el link para copiarlo.');
    }
  }

  return (
    <>
      <input
        ref={entrada}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          const archivos = Array.from(e.target.files ?? []);
          e.target.value = '';
          void subir(archivos);
        }}
      />
      <button
        type="button"
        disabled={!!progreso}
        onClick={() => entrada.current?.click()}
        className="tap mt-4 w-full rounded-[--radius-card] bg-ink px-4 py-5 text-title font-semibold text-bg disabled:opacity-70"
      >
        {progreso ? `⏳ Leyendo ${progreso.listas} de ${progreso.total}…` : '📤 Subir fotos con sticker'}
      </button>
      <p className="mt-2 text-center text-caption text-muted">Puedes elegir varias a la vez.</p>

      <section className="mt-6">
        <h2 className="text-label font-semibold">Últimas fotos</h2>
        {fallidas.length > 1 && (
          <button
            type="button"
            disabled={!!progreso}
            onClick={() => void reintentar(fallidas)}
            className="tap mt-2 w-full rounded-[--radius-control] border border-line bg-surface px-3 py-2 text-label disabled:opacity-50"
          >
            🔄 Reintentar las {fallidas.length} que fallaron
          </button>
        )}
        {filas.length === 0 && <p className="mt-2 text-caption text-muted">Todavía no subiste ninguna foto.</p>}
        <ul className="mt-2 space-y-3">
          {filas.map((f) => {
            const deshecha = f.deshecho || !!deshechas[f.id];
            const prenda = f.prenda;
            const enDuda = f.accion === 'duda' && !deshecha;
            const opciones = enDuda
              ? [f.sugerida, ...f.candidatas]
                  .filter((x): x is PrendaVista => !!x)
                  .filter((x, i, todas) => todas.findIndex((y) => y.code === x.code) === i)
                  .slice(0, 6)
              : [];
            return (
              <li key={f.id} className="rounded-[--radius-card] border border-line bg-surface p-3">
                <div className="flex gap-3">
                  <div className="w-20 shrink-0">
                    {f.foto ? (
                      <a href={f.foto} target="_blank" rel="noreferrer">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={f.foto} alt="" loading="lazy" className="aspect-[3/4] w-full rounded-[--radius-control] object-cover" />
                      </a>
                    ) : (
                      <div className="aspect-[3/4] w-full rounded-[--radius-control] bg-line/40" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-label font-semibold">{resultado({ ...f, deshecho: deshecha })}</p>
                    {prenda && (
                      <Link href={`/prenda/${prenda.code}`} className="tap mt-0.5 flex items-center gap-2 text-caption">
                        {prenda.foto && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={prenda.foto} alt="" className="h-9 w-9 rounded object-cover" />
                        )}
                        <span className="truncate">
                          #{numero(prenda.code)} · {prenda.descripcion}
                        </span>
                      </Link>
                    )}
                    {f.leido && <p className="mt-0.5 truncate text-caption text-muted">Leyó: {f.leido}</p>}
                    <p className="text-caption text-muted">
                      {f.autor ? `${f.autor} · ` : ''}
                      {cuando(f.enviadoAt)}
                    </p>
                    {f.accion === 'error' && !!f.foto && !f.sePuedeDeshacer && (
                      <button
                        type="button"
                        disabled={!!progreso}
                        onClick={() => void reintentar([f])}
                        className="tap mt-2 rounded-[--radius-control] border border-line px-3 py-1.5 text-caption disabled:opacity-50"
                      >
                        🔄 Reintentar
                      </button>
                    )}
                    {f.sePuedeDeshacer && !deshecha && (
                      <button
                        type="button"
                        onClick={() => void deshacer(f)}
                        className="tap mt-2 rounded-[--radius-control] border border-line px-3 py-1.5 text-caption"
                      >
                        ↩️ Deshacer
                      </button>
                    )}
                  </div>
                </div>

                {enDuda && (
                  <div className="mt-3">
                    {opciones.length > 0 && (
                      <div className="grid grid-cols-3 gap-2">
                        {opciones.map((o) => (
                          <button
                            key={o.code}
                            type="button"
                            disabled={eligiendo === f.id}
                            onClick={() => void elegir(f, o.code)}
                            className="tap rounded-[--radius-control] border border-line p-1 text-left disabled:opacity-50"
                          >
                            {o.foto ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={o.foto} alt="" loading="lazy" className="aspect-[3/4] w-full rounded object-cover" />
                            ) : (
                              <div className="aspect-[3/4] w-full rounded bg-line/40" />
                            )}
                            <p className="mt-1 truncate text-caption font-semibold">#{numero(o.code)}</p>
                            <p className="truncate text-caption text-muted">{o.precio}</p>
                          </button>
                        ))}
                      </div>
                    )}
                    <button
                      type="button"
                      disabled={eligiendo === f.id}
                      onClick={() => void elegir(f, null)}
                      className="tap mt-2 w-full rounded-[--radius-control] border border-line px-3 py-2 text-caption"
                    >
                      Ninguna es (la marco a mano)
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {conf && (
        <details className="mt-8 rounded-[--radius-card] border border-line bg-surface p-4">
          <summary className="tap text-label font-semibold">
            💬 Grupo de WhatsApp (opcional){' '}
            <span className="font-normal text-muted">
              {conf.grupoId ? (conf.activo ? `· leyendo «${conf.grupoNombre ?? 'Registro'}»` : '· en pausa') : '· sin conectar'}
            </span>
          </summary>
          <p className="mt-2 text-caption text-muted">
            Para que también lea solo las fotos del grupo Registro, sin subirlas aquí. Cuesta US$29 al mes en Whapi.
          </p>
          {conf.grupoId && (
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void cambiar('activo', !conf.activo)}
                className="tap rounded-[--radius-control] border border-line px-2 py-2 text-label"
              >
                {conf.activo ? '⏸️ Pausar' : '▶️ Reanudar'}
              </button>
              <button
                type="button"
                onClick={() => void cambiar('responder', !conf.responder)}
                className="tap rounded-[--radius-control] border border-line px-2 py-2 text-label"
              >
                {conf.responder ? '💬 Responde en el grupo' : '🤫 No responde'}
              </button>
            </div>
          )}
          <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-caption">
            <li>Un chip aparte (no tu número principal) y una cuenta en Whapi.Cloud con ese número (se conecta con QR).</li>
            <li>
              En Whapi → <b>Settings → Webhooks</b>: pega este link y marca el evento <b>messages</b>.
              <button
                type="button"
                onClick={() => void copiar(conf.webhook)}
                className="tap mt-1 block w-full truncate rounded-[--radius-control] border border-line bg-bg px-2 py-2 text-left font-mono text-caption"
              >
                📋 Copiar link
              </button>
            </li>
            <li>La clave de Whapi (token) se guarda en Percha una sola vez; pídesela a Claude.</li>
            <li>
              Agrega ese número al grupo Registro y escribe ahí: <b>activar registro</b>.
            </li>
          </ol>
        </details>
      )}
    </>
  );
}
