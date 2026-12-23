'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { buildWhatsAppUrl } from '@percha/core';

import { useToast, vibrar } from '@/components/Toast';
import {
  RASTREO_SHALOM,
  diasQueQuedan,
  etapaDe,
  mensajeClave,
  mensajeCobro,
  partirCodigo,
  soles,
  type EnvioContraEntrega,
  type Etapa,
} from '@/lib/contraentrega';
import { cambiarEstadoPedido, marcarEnviados } from '@/lib/data/orders';
import { createClient } from '@/lib/supabase/client';

const ETAPAS: Array<{ id: Etapa; titulo: string; ayuda: string }> = [
  { id: 'cobrar', titulo: '💵 Llegaron: cobrar saldo', ayuda: 'Mándale el cobro y, cuando pague, toca «Ya pagó».' },
  { id: 'clave', titulo: '🔑 Pagaron: mandar clave', ayuda: 'Ya no deben nada. Mándales su clave de recojo.' },
  { id: 'camino', titulo: '🚚 En camino', ayuda: 'Revisa en Shalom si ya llegó y márcalo.' },
  { id: 'recoger', titulo: '📦 Con clave: falta recoger', ayuda: 'Cuando te confirme, márcalo como recogido.' },
  { id: 'decidir', titulo: '❓ ¿Cuánto deben?', ayuda: 'Hasta que respondas, Percha no incluye la clave en su aviso.' },
];

const principal = 'tap flex-1 rounded-[--radius-control] bg-accent px-3 py-2.5 text-center font-semibold text-accent-ink disabled:opacity-40';
const secundario = 'tap flex-1 rounded-[--radius-control] border border-line bg-bg px-3 py-2.5 text-center disabled:opacity-40';
const campo = 'min-w-0 flex-1 rounded-[--radius-control] border border-line bg-bg px-3 py-2.5 text-body outline-none focus:border-accent';

export function ContraEntrega({ envios }: { envios: EnvioContraEntrega[] }) {
  const porCobrar = envios.filter((e) => e.contraEntrega && !e.pagadoAt);
  const total = porCobrar.reduce((suma, e) => suma + (e.saldoCents ?? 0), 0);

  if (envios.length === 0) {
    return <p className="mt-6 text-muted">No hay envíos abiertos. Cuando registres un pedido aparecerá aquí.</p>;
  }

  return (
    <>
      <p className="mt-1 text-label text-muted">
        {porCobrar.length === 0
          ? 'Nadie te debe saldo por ahora.'
          : `Te deben ${soles(total)} en ${porCobrar.length} ${porCobrar.length === 1 ? 'pedido' : 'pedidos'}.`}
      </p>
      {ETAPAS.map((etapa) => {
        const lista = envios.filter((e) => etapaDe(e) === etapa.id);
        if (lista.length === 0) return null;
        return (
          <section key={etapa.id} className="mt-6">
            <h2 className="font-semibold">
              {etapa.titulo} ({lista.length})
            </h2>
            <p className="text-caption text-muted">{etapa.ayuda}</p>
            <ul className="mt-2 space-y-3">
              {lista.map((e) => (
                <Tarjeta key={`${e.id}-${etapa.id}`} envio={e} etapa={etapa.id} />
              ))}
            </ul>
          </section>
        );
      })}
      <SinDeuda envios={envios.filter((e) => etapaDe(e) === 'sindeuda')} />
    </>
  );
}

/** Plegado al final: están aquí solo por si se marcó uno por error. */
function SinDeuda({ envios }: { envios: EnvioContraEntrega[] }) {
  if (envios.length === 0) return null;
  return (
    <details className="mt-6">
      <summary className="tap cursor-pointer text-muted">✔️ No deben nada ({envios.length})</summary>
      <ul className="mt-2 space-y-3">
        {envios.map((e) => (
          <Tarjeta key={e.id} envio={e} etapa="sindeuda" />
        ))}
      </ul>
    </details>
  );
}

function Tarjeta({ envio, etapa }: { envio: EnvioContraEntrega; etapa: Etapa }) {
  const router = useRouter();
  const { mostrar } = useToast();
  const [ocupado, setOcupado] = useState(false);
  const [saldo, setSaldo] = useState('');
  const [clave, setClave] = useState('');

  async function guardar(cambios: Record<string, unknown>, aviso: string): Promise<boolean> {
    setOcupado(true);
    // Con .select(): si no se actualizó ninguna fila, también es un fallo.
    const { data, error } = await createClient().from('shipments').update(cambios).eq('id', envio.id).select('id');
    setOcupado(false);
    if (error || !data?.length) {
      mostrar('No se guardó, prueba otra vez');
      return false;
    }
    vibrar();
    mostrar(aviso);
    router.refresh();
    return true;
  }

  function guardarSaldo() {
    const cents = Math.round(Number(saldo.replace(',', '.')) * 100);
    if (!Number.isFinite(cents) || cents <= 0) return mostrar('Escribe cuánto debe, por ejemplo 59');
    void guardar({ contra_entrega: true, saldo_cents: cents }, `Debe ${soles(cents)}`);
  }

  function guardarClave() {
    if (!/^\d{4}$/.test(clave)) return mostrar('La clave tiene 4 números');
    void guardar({ clave_recojo: clave }, 'Clave guardada');
  }

  async function recogio() {
    if (!confirm(`¿${envio.cliente} ya recogió su pedido? Saldrá de esta lista.`)) return;
    setOcupado(true);
    const supabase = createClient();
    // Si nadie lo marcó enviado, pasa antes por ahí para que las prendas y
    // el historial del cliente queden bien.
    const enviado = await marcarEnviados(supabase, [envio.orderId]);
    const { error } = enviado.error
      ? enviado
      : await cambiarEstadoPedido(supabase, envio.orderId, 'delivered');
    setOcupado(false);
    if (error) return mostrar('No se guardó, prueba otra vez');
    vibrar();
    mostrar('Entregado 🎉');
    router.refresh();
  }

  async function copiar(texto: string, que: string) {
    try {
      await navigator.clipboard.writeText(texto);
      mostrar(`${que} copiado`);
    } catch {
      mostrar('No se pudo copiar');
    }
  }

  const ahora = () => new Date().toISOString();
  const whatsapp = (texto: string) => buildWhatsAppUrl(texto, envio.telefono ?? undefined);
  const codigo = partirCodigo(envio.trackingCode);
  const quedan = envio.llegoAt ? diasQueQuedan(envio.llegoAt) : null;

  return (
    <li className="rounded-[--radius-card] border border-line bg-surface p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold">{envio.cliente}</p>
          <p className="text-label text-muted">
            <Link href={`/pedidos/${envio.orderCode}`} className="underline">
              {envio.orderCode}
            </Link>
            {envio.agencia && ` · ${envio.agencia}`}
          </p>
        </div>
        {envio.saldoCents !== null && (
          <div className="shrink-0 text-right">
            <p className="font-semibold tabular-nums">{soles(envio.saldoCents)}</p>
            <p className={`text-caption ${envio.pagadoAt ? 'text-status-available' : 'text-muted'}`}>
              {envio.pagadoAt ? 'pagado' : 'por cobrar'}
            </p>
          </div>
        )}
      </div>

      {quedan !== null && (etapa === 'cobrar' || etapa === 'clave' || etapa === 'recoger') && (
        <p className={`mt-2 text-label font-medium ${quedan <= 1 ? 'text-status-sold' : 'text-status-reserved'}`}>
          {quedan < 0
            ? '⚠️ Pasaron los 3 días: puede estar regresando'
            : quedan === 0
              ? '⚠️ Hoy es el último día para recoger'
              : `⏳ Le ${quedan === 1 ? 'queda 1 día' : `quedan ${quedan} días`} para recoger`}
        </p>
      )}

      {etapa === 'decidir' && (
        <div className="mt-3 text-label">
          <div className="flex gap-2">
            <input
              aria-label={`Saldo que debe ${envio.cliente}`}
              inputMode="decimal"
              placeholder="Saldo, ej. 59"
              value={saldo}
              onChange={(e) => setSaldo(e.target.value)}
              className={campo}
            />
            <button type="button" disabled={ocupado} onClick={guardarSaldo} className={principal}>
              Debe esto
            </button>
          </div>
          <button
            type="button"
            disabled={ocupado}
            onClick={() => void guardar({ contra_entrega: false, saldo_cents: null }, 'Listo: no debe nada')}
            className={`${secundario} mt-2 w-full`}
          >
            Ya pagó todo
          </button>
        </div>
      )}

      {etapa === 'camino' && (
        <div className="mt-3 text-label">
          {codigo ? (
            <>
              <div className="flex gap-2">
                <button type="button" onClick={() => void copiar(codigo.guia, 'N° de orden')} className={secundario}>
                  📋 Orden {codigo.guia}
                </button>
                <button type="button" onClick={() => void copiar(codigo.codigo, 'Código')} className={secundario}>
                  📋 Código {codigo.codigo}
                </button>
              </div>
              <div className="mt-2 flex gap-2">
                <a href={RASTREO_SHALOM} target="_blank" rel="noopener noreferrer" className={secundario}>
                  🔎 Ver en Shalom
                </a>
                <button
                  type="button"
                  disabled={ocupado}
                  onClick={() => void guardar({ llego_at: ahora() }, 'Llegó: toca cobrar')}
                  className={principal}
                >
                  ✅ Ya llegó
                </button>
              </div>
            </>
          ) : (
            <p className="text-muted">
              {envio.trackingCode ? `Código: ${envio.trackingCode}` : 'Falta su boleta: súbela en Envíos para poder rastrearlo.'}
            </p>
          )}
          <Deshacer
            texto="Cambiar el saldo"
            ocupado={ocupado}
            onClick={() => void guardar({ contra_entrega: null, saldo_cents: null }, 'Pon el saldo otra vez')}
          />
        </div>
      )}

      {etapa === 'cobrar' && (
        <div className="mt-3 text-label">
          <div className="flex gap-2">
            <a
              href={whatsapp(mensajeCobro(envio))}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => void guardar({ cobro_avisado_at: ahora() }, 'Abriendo WhatsApp')}
              className={envio.cobroAvisadoAt ? secundario : principal}
            >
              {envio.cobroAvisadoAt ? '🔁 Recordar cobro' : '💬 Cobrar por WhatsApp'}
            </a>
            <button
              type="button"
              disabled={ocupado}
              onClick={() => {
                if (confirm(`¿Ya te llegaron los ${soles(envio.saldoCents ?? 0)} de ${envio.cliente}?`))
                  void guardar({ saldo_pagado_at: ahora() }, 'Pagado: ya puedes mandar la clave');
              }}
              className={envio.cobroAvisadoAt ? principal : secundario}
            >
              💵 Ya pagó
            </button>
          </div>
          <Deshacer texto="Todavía no llegó" ocupado={ocupado} onClick={() => void guardar({ llego_at: null, cobro_avisado_at: null }, 'Vuelve a «En camino»')} />
        </div>
      )}

      {etapa === 'clave' && (
        <div className="mt-3 text-label">
          {envio.clave ? (
            <a
              href={whatsapp(mensajeClave(envio))}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => void guardar({ clave_enviada_at: ahora() }, 'Abriendo WhatsApp')}
              className={`${principal} block`}
            >
              🔑 Mandar clave {envio.clave}
            </a>
          ) : (
            <div className="flex gap-2">
              <input
                aria-label={`Clave de recojo de ${envio.cliente}`}
                inputMode="numeric"
                maxLength={4}
                placeholder="Clave de recojo"
                value={clave}
                onChange={(e) => setClave(e.target.value.replace(/\D/g, '').slice(0, 4))}
                className={campo}
              />
              <button type="button" disabled={ocupado} onClick={guardarClave} className={principal}>
                Guardar clave
              </button>
            </div>
          )}
          <Deshacer texto="Todavía no pagó" ocupado={ocupado} onClick={() => void guardar({ saldo_pagado_at: null }, 'Vuelve a «Cobrar»')} />
        </div>
      )}

      {etapa === 'sindeuda' && (
        <Deshacer
          texto="Sí debe saldo"
          ocupado={ocupado}
          onClick={() => void guardar({ contra_entrega: null, saldo_cents: null }, 'Pon cuánto debe')}
        />
      )}

      {etapa === 'recoger' && (
        <div className="mt-3 flex gap-2 text-label">
          <a href={whatsapp(mensajeClave(envio))} target="_blank" rel="noopener noreferrer" className={secundario}>
            🔁 Reenviar clave
          </a>
          <button type="button" disabled={ocupado} onClick={() => void recogio()} className={principal}>
            🎉 Ya recogió
          </button>
        </div>
      )}
    </li>
  );
}

function Deshacer({ texto, ocupado, onClick }: { texto: string; ocupado: boolean; onClick: () => void }) {
  return (
    <button type="button" disabled={ocupado} onClick={onClick} className="tap mt-2 text-caption text-muted underline">
      ↩︎ {texto}
    </button>
  );
}
