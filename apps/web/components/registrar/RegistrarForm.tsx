'use client';

import { useEffect, useState } from 'react';
import { buildWhatsAppUrl, PACKAGE_TYPES, validarDocumento, type DocType, type PackageType } from '@percha/core';

import { LogoTienda } from '@/components/LogoTienda';
import {
  obtenerDatosTienda,
  obtenerPremio,
  registrarPedido,
  type Agencia,
  type DatosTiendaPublico,
  type GorraDelPremio,
} from '@/lib/registrar';
import { prepararFoto } from '@/lib/photos/prepare';
import { AvisoDatos, ComoNosConociste, cookiesMeta, type Origen } from '@/components/registrar/ComoNosConociste';
import { AvisoFaltaFoto, FotosDeLaCompra, ID_SECCION_FOTOS } from '@/components/registrar/FotosDeLaCompra';
import { dinero, PremioGorra } from '@/components/registrar/PremioGorra';

const TIPOS_DOC: DocType[] = ['DNI', 'RUC', 'CE'];
// Sin descripción de texto, la foto es la única forma de decir qué compró:
// tiene que alcanzar para clientes con pedidos grandes (10+ prendas).
const MAX_FOTOS = 20;

/**
 * Link único y fijo por tienda: el cliente registra su compra de punta a
 * punta (sin que la dueña tenga que crear el pedido primero). Pensado
 * sobre todo para prendas que se vendieron antes de subirlas al
 * catálogo — por eso pide una descripción y fotos.
 */
export function RegistrarForm({ storeId }: { storeId: string }) {
  const [cargando, setCargando] = useState(true);
  const [datos, setDatos] = useState<DatosTiendaPublico | null>(null);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);

  const [nombre, setNombre] = useState('');
  const [tipoDoc, setTipoDoc] = useState<DocType>('DNI');
  const [documento, setDocumento] = useState('');
  const [telefono, setTelefono] = useState('');
  const [agencia, setAgencia] = useState<Agencia | null>(null);
  const [paquete, setPaquete] = useState<PackageType>('PAQUETE XS');
  const [selectorAbierto, setSelectorAbierto] = useState(false);
  const [terminoAgencia, setTerminoAgencia] = useState('');

  const [fotos, setFotos] = useState<Array<{ blob: Blob; previewUrl: string }>>([]);
  const [procesandoFoto, setProcesandoFoto] = useState(false);
  // La foto es obligatoria: si toca el botón sin foto, aviso grande y la sección en rojo.
  const [avisoSinFoto, setAvisoSinFoto] = useState(false);
  const [intentoSinFoto, setIntentoSinFoto] = useState(false);
  const [origen, setOrigen] = useState<Origen | null>(null);

  const [enviando, setEnviando] = useState(false);
  const [codigo, setCodigo] = useState<string | null>(null);
  const [fueCorreccion, setFueCorreccion] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Recordatorio de avisar por WhatsApp: como algunos clientes tocan el
  // botón pero no llegan a darle "Enviar" en WhatsApp, cuando vuelven a esta
  // pestaña (visibilitychange) se les pregunta si ya avisaron. Si dicen que
  // no, se les vuelve a abrir el link — el "reenviar" que pidió la dueña.
  const [avisoTocado, setAvisoTocado] = useState(false);
  const [mostrarRecordatorio, setMostrarRecordatorio] = useState(false);
  const [confirmoAviso, setConfirmoAviso] = useState(false);

  // Premio del registro: gorras a precio especial (Más › Premio del registro).
  // Se elige dentro del formulario, antes de «Registrar mi pedido».
  const [premio, setPremio] = useState<GorraDelPremio[]>([]);
  const [gorraPremioId, setGorraPremioId] = useState<string | null>(null);
  useEffect(() => {
    let cancelado = false;
    void obtenerPremio(storeId).then((g) => {
      if (!cancelado) setPremio(g);
    });
    return () => {
      cancelado = true;
    };
  }, [storeId]);
  const gorraPremio = premio.find((g) => g.id === gorraPremioId) ?? null;
  const textoGorraPremio = gorraPremio
    ? `${gorraPremio.code}${gorraPremio.marca ? ` (${gorraPremio.marca})` : ''} a ${gorraPremio.simbolo}${dinero(gorraPremio.premioCents)}`
    : null;

  useEffect(() => {
    if (!avisoTocado || confirmoAviso) return;
    function alVolver() {
      if (document.visibilityState === 'visible') setMostrarRecordatorio(true);
    }
    document.addEventListener('visibilitychange', alVolver);
    return () => document.removeEventListener('visibilitychange', alVolver);
  }, [avisoTocado, confirmoAviso]);

  useEffect(() => {
    let cancelado = false;
    void (async () => {
      const { data, error: errorDatos } = await obtenerDatosTienda(storeId);
      if (cancelado) return;
      if (!data) {
        setErrorCarga(errorDatos ?? 'No se pudo cargar');
      } else {
        setDatos(data);
        if (PACKAGE_TYPES.includes(data.defaultPackageType as PackageType)) {
          setPaquete(data.defaultPackageType as PackageType);
        }
      }
      setCargando(false);
    })();
    return () => {
      cancelado = true;
    };
  }, [storeId]);

  const errorDoc = documento.trim() ? validarDocumento(tipoDoc, documento) : null;
  const puedeEnviar =
    nombre.trim() !== '' &&
    documento.trim() !== '' &&
    !errorDoc &&
    telefono.trim() !== '' &&
    agencia !== null &&
    !enviando;

  async function agregarFotos(files: FileList) {
    const disponibles = MAX_FOTOS - fotos.length;
    if (disponibles <= 0) return;
    setProcesandoFoto(true);
    try {
      const preparadas = await Promise.all(
        Array.from(files)
          .slice(0, disponibles)
          .map(async (file) => {
            const p = await prepararFoto(file);
            return { blob: p.blob, previewUrl: p.previewUrl };
          }),
      );
      setFotos((previas) => [...previas, ...preparadas]);
    } finally {
      setProcesandoFoto(false);
    }
  }

  function agregarDesdeAviso(files: FileList) {
    setAvisoSinFoto(false);
    void agregarFotos(files);
    setTimeout(() => document.getElementById(ID_SECCION_FOTOS)?.scrollIntoView({ behavior: 'smooth' }), 60);
  }

  function cerrarAvisoSinFoto() {
    setAvisoSinFoto(false);
    setTimeout(() => document.getElementById(ID_SECCION_FOTOS)?.scrollIntoView({ behavior: 'smooth' }), 60);
  }

  function quitarFoto(indice: number) {
    setFotos((previas) => previas.filter((_, i) => i !== indice));
  }

  async function enviar() {
    if (!puedeEnviar || !agencia) return;
    if (fotos.length === 0) {
      setIntentoSinFoto(true);
      setAvisoSinFoto(true);
      return;
    }
    setEnviando(true);
    setError(null);

    const form = new FormData();
    form.set('fullName', nombre);
    form.set('docType', tipoDoc);
    form.set('docNumber', documento);
    form.set('phone', telefono);
    form.set('destinyAgencyId', String(agencia.id));
    form.set('packageType', paquete);
    form.set('packagesCount', '1');
    if (origen) form.set('origen', origen);
    if (textoGorraPremio) form.set('nota', `🎁 Premio del registro: quiere la gorra ${textoGorraPremio}`);
    const { fbp, fbc } = cookiesMeta();
    if (fbp) form.set('fbp', fbp);
    if (fbc) form.set('fbc', fbc);
    fotos.forEach((f, i) => form.append('fotos', f.blob, `foto-${i + 1}.jpg`));

    const { code, esCorreccion, error: errorEnvio } = await registrarPedido(storeId, form);
    setEnviando(false);

    if (!code) {
      setError(errorEnvio ?? 'No se pudo registrar');
      return;
    }
    setCodigo(code);
    setFueCorreccion(esCorreccion);
  }

  const agenciasFiltradas = (datos?.agencias ?? []).filter((a) =>
    a.name.toLowerCase().includes(terminoAgencia.toLowerCase()),
  );

  if (cargando) return <Centro>Cargando…</Centro>;

  if (errorCarga) {
    return (
      <Centro>
        <p className="text-title">😕</p>
        <p className="mt-2 text-label text-muted">{errorCarga}</p>
      </Centro>
    );
  }

  if (!datos) return null;

  if (codigo) {
    const primerNombre = nombre.trim().split(' ')[0] ?? '';
    const mensajeWhatsApp =
      `¡Hola! Soy ${primerNombre}, ya registré mi pedido ${codigo} en ${datos.storeName} ✅` +
      (textoGorraPremio && !fueCorreccion ? ` y quiero agregar mi gorra de premio 🎁 ${textoGorraPremio}` : '');
    const linkWhatsApp = datos.whatsappNumber
      ? buildWhatsAppUrl(mensajeWhatsApp, datos.whatsappNumber)
      : null;

    function reenviarAviso() {
      setMostrarRecordatorio(false);
      if (linkWhatsApp) window.open(linkWhatsApp, '_blank', 'noopener');
    }

    return (
      <Centro>
        <LogoTienda url={datos.logoUrl} oscuro={datos.logoDark} nombre={datos.storeName} variante="chico" />
        <div className="text-5xl" aria-hidden>
          ✅
        </div>
        <p className="mt-3 text-title">{fueCorreccion ? '¡Actualizado!' : '¡Registrado!'}</p>
        <p className="mt-1 text-label text-muted">
          {fueCorreccion ? (
            <>
              Ya corregimos los datos de tu pedido{' '}
              <strong className="text-ink">{codigo}</strong> — no se creó uno nuevo.
            </>
          ) : (
            <>
              Tu pedido <strong className="text-ink">{codigo}</strong> quedó registrado.
            </>
          )}{' '}
          {datos.storeName} se encargará del resto.
        </p>

        {linkWhatsApp && !confirmoAviso && (
          <div className="mt-6 w-full rounded-[--radius-card] border-2 border-[#25D366] bg-[#25D366]/10 p-4">
            <p className="text-label font-bold text-ink">📲 Último paso: avísanos por WhatsApp</p>
            <p className="mt-1 text-caption text-muted">
              Así nos aseguramos de no pasar por alto tu pedido.
            </p>
            {textoGorraPremio && !fueCorreccion && (
              <p className="mt-2 rounded-[--radius-control] bg-[#fff8e1] px-2 py-1.5 text-caption font-semibold text-ink">
                🎁 El mensaje incluye tu gorra {textoGorraPremio}
              </p>
            )}
            <a
              href={linkWhatsApp}
              target="_blank"
              rel="noopener"
              onClick={() => setAvisoTocado(true)}
              className={`tap mt-3 flex w-full items-center justify-center gap-2 rounded-[--radius-control] bg-[#25D366] px-4 py-4 text-label font-bold text-white ${
                avisoTocado ? '' : 'animate-pulse'
              }`}
            >
              👉 TOCA AQUÍ PARA AVISAR
            </a>

            {mostrarRecordatorio && (
              <div className="mt-3 rounded-[--radius-control] border-2 border-amber-400 bg-amber-50 p-3 text-left">
                <p className="text-label font-semibold text-ink">¿Ya le diste ENVIAR al mensaje?</p>
                <div className="mt-2.5 flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmoAviso(true);
                      setMostrarRecordatorio(false);
                    }}
                    className="tap flex-1 rounded-[--radius-control] bg-accent px-3 py-2.5 text-label font-medium text-accent-ink"
                  >
                    Sí, ya envié
                  </button>
                  <button
                    type="button"
                    onClick={reenviarAviso}
                    className="tap flex-1 rounded-[--radius-control] border border-line bg-surface px-3 py-2.5 text-label font-medium"
                  >
                    🔁 No, reenviar
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {confirmoAviso && (
          <p className="mt-6 text-label font-semibold text-ink">✅ ¡Gracias por avisarnos!</p>
        )}
      </Centro>
    );
  }

  return (
    <div className="mx-auto max-w-md px-4 pb-10 pt-safe">
      <header className="pb-2 pt-6 text-center">
        <LogoTienda url={datos.logoUrl} oscuro={datos.logoDark} nombre={datos.storeName} variante="cabecera" />
        <h1 className="mt-5 text-title tracking-tight">Registra tu pedido</h1>
        <p className="mt-1 text-label text-muted">
          Pon tus datos y sube una foto de lo que compraste, para poder enviártelo.
        </p>
        {premio.length > 0 && (
          <p className="mt-3 rounded-[--radius-control] border-2 border-[#f5c542] bg-[#fff8e1] px-3 py-2 text-label font-bold text-[#111]">
            🎁 Tienes un premio por tu compra: lo ves al final, antes de registrar
          </p>
        )}
      </header>

      <div className="space-y-5">
        <div>
          <label htmlFor="nombre" className="mb-1.5 block text-label">
            Nombre completo
          </label>
          <input
            id="nombre"
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            placeholder="María Quispe"
            className="tap w-full rounded-[--radius-control] border border-line bg-surface px-4 py-3 outline-none focus:border-accent"
          />
        </div>

        <div>
          <span className="mb-1.5 block text-label">Documento</span>
          <div className="flex gap-2">
            <div className="flex gap-1">
              {TIPOS_DOC.map((tipo) => (
                <button
                  key={tipo}
                  type="button"
                  onClick={() => setTipoDoc(tipo)}
                  aria-pressed={tipoDoc === tipo}
                  className={`tap rounded-[--radius-control] border px-3 text-label transition-colors ${
                    tipoDoc === tipo ? 'border-accent bg-accent text-accent-ink' : 'border-line bg-surface'
                  }`}
                >
                  {tipo}
                </button>
              ))}
            </div>
            <input
              inputMode={tipoDoc === 'CE' ? 'text' : 'numeric'}
              value={documento}
              onChange={(e) => setDocumento(e.target.value)}
              placeholder={tipoDoc === 'DNI' ? '70503353' : tipoDoc === 'RUC' ? '20512345678' : 'A12345678'}
              aria-invalid={Boolean(errorDoc)}
              className="tap w-full flex-1 rounded-[--radius-control] border border-line bg-surface px-4 py-3 outline-none focus:border-accent"
            />
          </div>
          {errorDoc && (
            <p role="alert" className="mt-1 text-caption text-status-sold">
              {errorDoc}.
            </p>
          )}
        </div>

        <div>
          <label htmlFor="telefono" className="mb-1.5 block text-label">
            Teléfono
          </label>
          <input
            id="telefono"
            inputMode="tel"
            value={telefono}
            onChange={(e) => setTelefono(e.target.value)}
            placeholder="987654321"
            className="tap w-full rounded-[--radius-control] border border-line bg-surface px-4 py-3 outline-none focus:border-accent"
          />
        </div>

        <div>
          <span className="mb-1.5 block text-label">Agencia Shalom donde recoges</span>
          <button
            type="button"
            onClick={() => setSelectorAbierto(true)}
            className="tap flex w-full items-center justify-between rounded-[--radius-control] border border-line bg-surface px-4 py-3 text-left"
          >
            <span className={agencia ? '' : 'text-muted'}>{agencia?.name ?? 'Buscar agencia…'}</span>
            <span className="text-muted" aria-hidden>
              ▾
            </span>
          </button>
        </div>

        <div>
          <span className="mb-2 block text-label">Tamaño del paquete</span>
          <div className="flex flex-wrap gap-2">
            {PACKAGE_TYPES.map((tipo) => (
              <button
                key={tipo}
                type="button"
                onClick={() => setPaquete(tipo)}
                aria-pressed={paquete === tipo}
                className={`tap rounded-full border px-4 text-label transition-colors ${
                  paquete === tipo ? 'border-accent bg-accent text-accent-ink' : 'border-line bg-surface'
                }`}
              >
                {tipo.replace('PAQUETE ', '')}
              </button>
            ))}
          </div>
        </div>

        <div>
          <span className="block text-label">Cantidad de paquetes</span>
          <p className="mt-1 text-label">1 paquete</p>
          <p className="mt-1.5 text-caption text-muted">
            Todo tu pedido se envía en un solo paquete, sin importar cuántas prendas compres.
          </p>
        </div>

        <FotosDeLaCompra
          fotos={fotos}
          procesando={procesandoFoto}
          max={MAX_FOTOS}
          resaltar={intentoSinFoto}
          tienda={datos.storeName}
          onAgregar={(files) => void agregarFotos(files)}
          onQuitar={quitarFoto}
        />

        <ComoNosConociste valor={origen} onCambio={setOrigen} />

        <AvisoDatos />

        <PremioGorra gorras={premio} elegida={gorraPremioId} onElegir={setGorraPremioId} />

        {error && (
          <p role="alert" className="text-label text-status-sold">
            {error}
          </p>
        )}

        <button
          type="button"
          onClick={() => void enviar()}
          disabled={!puedeEnviar || procesandoFoto}
          className="tap w-full rounded-[--radius-control] bg-accent px-4 py-3.5 font-semibold text-accent-ink disabled:opacity-40"
        >
          {enviando ? 'Registrando…' : 'Registrar mi pedido'}
        </button>
      </div>

      {avisoSinFoto && <AvisoFaltaFoto onCerrar={cerrarAvisoSinFoto} onAgregar={agregarDesdeAviso} />}

      {selectorAbierto && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Elegir agencia"
          className="fixed inset-0 z-[75] flex items-end"
        >
          <button
            type="button"
            aria-label="Cerrar"
            onClick={() => setSelectorAbierto(false)}
            className="absolute inset-0 bg-black/50"
          />

          <div className="relative flex max-h-[85dvh] w-full flex-col rounded-t-[--radius-sheet] bg-bg pb-safe pt-3">
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-line" aria-hidden />

            <div className="px-4">
              <input
                autoFocus
                type="search"
                value={terminoAgencia}
                onChange={(e) => setTerminoAgencia(e.target.value)}
                placeholder="Escribe el nombre de la agencia"
                aria-label="Buscar agencia"
                className="tap w-full rounded-[--radius-control] border border-line bg-surface px-4 py-3 outline-none focus:border-accent"
              />
            </div>

            <ul className="mt-2 flex-1 overflow-y-auto px-4 pb-4">
              {agenciasFiltradas.length === 0 && (
                <li className="py-3 text-label text-muted">
                  Ninguna agencia coincide con «{terminoAgencia}».
                </li>
              )}
              {agenciasFiltradas.map((a) => (
                <li key={a.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setAgencia(a);
                      setSelectorAbierto(false);
                    }}
                    className={`tap w-full border-b border-line py-3 text-left ${
                      a.id === agencia?.id ? 'font-semibold' : ''
                    }`}
                  >
                    {a.name}
                    {a.id === agencia?.id && <span aria-hidden> ✓</span>}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}

function Centro({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-6 text-center">{children}</div>
  );
}
