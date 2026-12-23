import { buildWhatsAppUrl } from '@percha/core';

import { soles } from '@/lib/contraentrega';

/**
 * El aviso al cliente cuando su pedido sale por Shalom. Lo usan el botón
 * de la ficha del pedido y la nota "Boletas por enviar", así los dos dicen
 * exactamente lo mismo.
 */
export function mensajeBoleta({
  nombre,
  tienda,
  boletaUrl,
  codigo,
  clave,
  saldoCents = null,
}: {
  nombre: string;
  tienda: string;
  boletaUrl: string | null;
  codigo: string | null;
  clave: string | null;
  /** Contra entrega sin pagar: se avisa el saldo y NUNCA va la clave. */
  saldoCents?: number | null;
}): string {
  if (saldoCents) {
    return [
      `¡Hola, ${nombre}! 😊`,
      '',
      'Su pedido ya está en camino 📦',
      '',
      boletaUrl ? 'Esta es su guía de envío:' : null,
      boletaUrl,
      boletaUrl ? '' : null,
      codigo ? `Código de pedido: ${codigo}` : null,
      `Saldo pendiente: *${soles(saldoCents)}*`,
      '',
      'Cuando llegue a su agencia le avisamos. Al cancelar el saldo le enviamos su clave de recojo.',
      '',
      `¡Gracias por elegir ${tienda}!`,
    ]
      .filter((linea): linea is string => linea !== null)
      .join('\n');
  }

  return [
    `¡Hola, ${nombre}! ☺️`,
    '',
    'Tu pedido ya está en camino 📦🚚',
    '',
    boletaUrl ? 'Te compartimos tu guía de envío:' : null,
    boletaUrl ? '' : null,
    boletaUrl,
    '',
    codigo ? `Clave de pedido: ${codigo}` : null,
    clave ? `🔑 Clave para recoger tu pedido: ${clave}` : null,
    '',
    `¡Gracias por elegir ${tienda}! Nos alegra mucho que hayas confiado en nosotros. 🤎`,
    '',
    'Cuando recibas tu pedido, nos encantaría conocer tu experiencia. Si puedes, envíanos una foto de tus prendas o de tu paquete; tu testimonio nos ayuda muchísimo y nos permite que esta familia siga creciendo. 📸',
  ]
    .filter((linea): linea is string => linea !== null)
    .join('\n');
}

export interface AvisoParaNota {
  tienda: string;
  cliente: string;
  telefono: string | null;
  agencia: string | null;
  codigo: string;
  clave: string | null;
  boletaUrl: string | null;
  /** Saldo contra entrega todavía sin pagar. */
  saldoCents?: number | null;
  /** La Visera: nadie dijo aún si debe saldo, así que va sin la clave. */
  faltaDecidirSaldo?: boolean;
}

/** "JUAN pérez" → "Juan Pérez". */
function nombrePropio(texto: string): string {
  return texto
    .trim()
    .toLocaleLowerCase('es')
    .split(/\s+/)
    .map((palabra) => palabra.charAt(0).toLocaleUpperCase('es') + palabra.slice(1))
    .join(' ');
}

function escaparHtml(texto: string): string {
  return texto
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * La nota "Boletas por enviar DD/MM" que la dueña pega en la app Notas:
 * un ☐ por cliente cuyo nombre abre WhatsApp con el aviso ya escrito.
 * Va en HTML (Notas conserva los links al pegar) y en texto simple por si
 * el portapapeles no acepta HTML.
 */
export function armarNotaBoletas(
  avisos: readonly AvisoParaNota[],
  fecha: Date = new Date(),
): { html: string; texto: string } {
  // "es-PE" ignora el 2-digit ("5/3"): se arma a mano para que salga "05/03".
  const partes = new Intl.DateTimeFormat('es-PE', {
    day: 'numeric',
    month: 'numeric',
    timeZone: 'America/Lima',
  }).formatToParts(fecha);
  const parte = (tipo: 'day' | 'month') =>
    (partes.find((p) => p.type === tipo)?.value ?? '').padStart(2, '0');
  const dia = `${parte('day')}/${parte('month')}`;
  const titulo = `Boletas por enviar ${dia}`;
  const claves = [...new Set(avisos.map((a) => a.clave).filter(Boolean))];
  const ayuda =
    'Toca cada nombre: se abre WhatsApp con el mensaje listo' +
    (claves.length ? ` (boleta + clave ${claves.join(' / ')})` : '') +
    '. Dale enviar.';

  const tiendas = [...new Set(avisos.map((a) => a.tienda))];
  const html: string[] = [
    `<div><b><span style="font-size: 24px">${escaparHtml(titulo)}</span></b></div>`,
    `<div>${escaparHtml(ayuda)}</div>`,
    '<div><br></div>',
  ];
  const texto: string[] = [titulo, ayuda, ''];

  for (const tienda of tiendas) {
    const deLaTienda = avisos.filter((a) => a.tienda === tienda);
    const encabezado =
      `${tienda} (${deLaTienda.length})` +
      (tiendas.length > 1 ? ` · desde el WhatsApp de ${tienda}` : '');
    html.push(`<div><b>${escaparHtml(encabezado)}</b></div>`);
    texto.push(encabezado);

    for (const aviso of deLaTienda) {
      const nombre = nombrePropio(aviso.cliente);
      const etiqueta =
        (aviso.agencia ? `${nombre} · ${nombrePropio(aviso.agencia)}` : nombre) +
        (aviso.saldoCents ? ` · debe ${soles(aviso.saldoCents)}` : '') +
        (aviso.faltaDecidirSaldo ? ' · ⚠️ va SIN clave: falta poner su saldo en Contra entrega' : '');
      const url = buildWhatsAppUrl(
        mensajeBoleta({
          nombre: nombre.split(' ')[0] ?? '',
          tienda: aviso.tienda,
          boletaUrl: aviso.boletaUrl,
          codigo: aviso.codigo,
          clave: aviso.clave,
          saldoCents: aviso.saldoCents,
        }),
        aviso.telefono ?? undefined,
      );
      html.push(`<div>☐ <a href="${escaparHtml(url)}">${escaparHtml(etiqueta)}</a></div>`, '<div><br></div>');
      texto.push(`☐ ${etiqueta}`, url, '');
    }
  }

  return { html: html.join('\n'), texto: texto.join('\n') };
}
