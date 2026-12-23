'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { useToast, vibrar } from '@/components/Toast';
import { guardarClaveRecojo, importarBoleta } from '@/lib/data/orders';
import { formatearCodigoSeguimiento, leerBoletaShalom } from '@/lib/shipping/leer-boleta';
import { createClient } from '@/lib/supabase/client';

interface Resultado {
  archivo: string;
  ok: boolean;
  detalle: string;
  aviso?: string;
}

const ultimos9 = (telefono: string | null | undefined) => (telefono ?? '').replace(/\D/g, '').slice(-9);

/**
 * Sube varias boletas de Shalom (PDF) de una sola vez. Cada una se lee
 * sola —documento, número de orden y código— y se guarda en el pedido que
 * le corresponde, buscando en todas las tiendas de la cuenta (AV y La
 * Visera llegan mezcladas). La clave de recojo del lote se pide aquí una
 * vez y queda guardada para el mensaje de WhatsApp.
 */
export function ImportarBoletas({ storeIds }: { storeIds: string[] }) {
  const router = useRouter();
  const { mostrar } = useToast();
  const [clave, setClave] = useState('');
  const [procesando, setProcesando] = useState(false);
  const [progreso, setProgreso] = useState({ hecho: 0, total: 0 });
  const [resultados, setResultados] = useState<Resultado[]>([]);

  const claveValida = /^\d{4}$/.test(clave);

  async function procesarArchivos(archivos: FileList) {
    const lista = Array.from(archivos);
    setProcesando(true);
    setResultados([]);
    setProgreso({ hecho: 0, total: lista.length });

    const supabase = createClient();
    const nuevos: Resultado[] = [];
    const tiendasConBoleta = new Set<string>();

    for (const archivo of lista) {
      try {
        const datos = await leerBoletaShalom(archivo);
        const codigo = formatearCodigoSeguimiento(datos);

        if ((!datos.dni && !datos.telefono) || !codigo) {
          nuevos.push({
            archivo: archivo.name,
            ok: false,
            detalle: 'No se pudo leer el documento o el código en este PDF',
          });
        } else {
          const resultado = await importarBoleta(supabase, storeIds, datos, codigo, clave);

          // El PDF real, para poder compartirlo tal cual — algunos
          // clientes desconfían de solo un código escrito.
          let errorPdf: string | null = null;
          if (resultado.ok && resultado.shipmentId && resultado.storeId) {
            tiendasConBoleta.add(resultado.storeId);
            const { error } = await supabase.storage
              .from('boletas-shalom')
              .upload(`${resultado.storeId}/${resultado.shipmentId}.pdf`, archivo, {
                contentType: 'application/pdf',
                upsert: true,
              });
            if (error) errorPdf = error.message;
          }

          const otroCelular =
            resultado.ok &&
            datos.telefono &&
            resultado.telefonoPercha &&
            ultimos9(datos.telefono) !== ultimos9(resultado.telefonoPercha);

          nuevos.push({
            archivo: archivo.name,
            ok: resultado.ok,
            detalle: resultado.ok
              ? `${resultado.orderCode} · ${resultado.customerName}` +
                (errorPdf ? ` (⚠️ no se guardó el PDF: ${errorPdf})` : '')
              : (resultado.motivo ?? 'No se pudo emparejar'),
            aviso: otroCelular
              ? `En la boleta sale otro celular: ${datos.telefono} (en Percha: ${resultado.telefonoPercha})`
              : undefined,
          });
        }
      } catch {
        nuevos.push({ archivo: archivo.name, ok: false, detalle: 'No se pudo leer el archivo' });
      }

      setProgreso((p) => ({ ...p, hecho: p.hecho + 1 }));
    }

    if (tiendasConBoleta.size > 0) {
      const { error } = await guardarClaveRecojo(supabase, [...tiendasConBoleta], clave);
      if (error) mostrar('No se pudo guardar la clave de recojo');
    }

    setResultados(nuevos);
    setProcesando(false);
    vibrar();
    const exitosos = nuevos.filter((r) => r.ok).length;
    mostrar(`${exitosos} de ${nuevos.length} boletas emparejadas`);
    router.refresh();
  }

  return (
    <div>
      <label className="mb-2 block text-label">
        <span className="mb-1 block font-medium">Clave de recojo de este lote</span>
        <input
          inputMode="numeric"
          maxLength={4}
          placeholder="Ej. 1512"
          value={clave}
          disabled={procesando}
          onChange={(e) => setClave(e.target.value.replace(/\D/g, '').slice(0, 4))}
          className="w-full rounded-[--radius-control] border border-line bg-surface px-3 py-2.5 text-body tracking-[0.3em]"
        />
        <span className="mt-1 block text-caption text-muted">
          Los 4 números que pusiste en Shalom. Van en el mensaje de cada cliente.
        </span>
      </label>

      <label
        className={`tap flex items-center justify-center gap-2 rounded-[--radius-control] border border-dashed border-line bg-surface px-4 py-3.5 font-medium ${
          claveValida && !procesando ? 'cursor-pointer' : 'cursor-not-allowed opacity-50'
        }`}
        onClick={() => {
          if (!claveValida && !procesando) mostrar('Primero pon la clave de recojo (4 números)');
        }}
      >
        {procesando ? `Leyendo ${progreso.hecho}/${progreso.total}…` : '📄 Subir boletas (PDF)'}
        <input
          type="file"
          accept="application/pdf"
          multiple
          disabled={procesando || !claveValida}
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) void procesarArchivos(e.target.files);
            e.target.value = '';
          }}
        />
      </label>

      {resultados.length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {resultados.map((r, indice) => (
            <li
              key={indice}
              className={`rounded-[--radius-control] border p-2.5 text-label ${
                r.ok ? 'border-line bg-surface' : 'border-status-sold/40 bg-status-sold/10'
              }`}
            >
              <span aria-hidden>{r.ok ? '✅' : '⚠️'}</span> <strong>{r.archivo}</strong>
              <br />
              <span className="text-muted">{r.detalle}</span>
              {r.aviso && (
                <>
                  <br />
                  <span className="text-status-reserved">⚠️ {r.aviso}</span>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
