// Por dónde escribe el cliente. HighLevel junta WhatsApp, Instagram y
// Messenger en la misma bandeja; cada uno tiene su nombre para leer
// ("TYPE_…") y otro para enviar.

export type Canal = 'whatsapp' | 'instagram' | 'facebook';

export const REDES: Canal[] = ['instagram', 'facebook'];

export const TIPO_LECTURA: Record<Canal, string> = {
  whatsapp: 'TYPE_WHATSAPP',
  instagram: 'TYPE_INSTAGRAM',
  facebook: 'TYPE_FACEBOOK',
};

export const TIPO_ENVIO: Record<Canal, 'WhatsApp' | 'IG' | 'FB'> = {
  whatsapp: 'WhatsApp',
  instagram: 'IG',
  facebook: 'FB',
};

export const NOMBRE_CANAL: Record<Canal, string> = {
  whatsapp: 'WhatsApp',
  instagram: 'Instagram',
  facebook: 'Facebook Messenger',
};

/** Lo que venga de la app o de la base: cualquier cosa rara cuenta como WhatsApp. */
export function aCanal(valor: unknown): Canal {
  return valor === 'instagram' || valor === 'facebook' ? valor : 'whatsapp';
}

/** Instagram corta en 1000 caracteres. */
const MAXIMO_REDES = 1000;

/** El texto como se ve bien en cada canal: fuera de WhatsApp los *asteriscos* no son negrita. */
export function textoParaCanal(texto: string, canal: Canal): string {
  if (canal === 'whatsapp') return texto;
  const limpio = texto.replace(/\*([^*\n]+)\*/g, '$1');
  if (limpio.length > MAXIMO_REDES) {
    throw new Error(`El mensaje es muy largo para ${NOMBRE_CANAL[canal]} (máximo ${MAXIMO_REDES} letras)`);
  }
  return limpio;
}

/** Nombre del archivo del adjunto, sin lo que va después del "?" del link. */
function archivo(url: string) {
  return url.split(/[?#]/)[0] ?? '';
}

export function tipoDeAdjunto(url: string): 'foto' | 'audio' | 'video' | 'documento' {
  const a = archivo(url);
  if (/\.(ogg|mp3|m4a|opus|aac|wav)$/i.test(a)) return 'audio';
  if (/\.(mp4|mov|webm)$/i.test(a)) return 'video';
  if (/\.pdf$/i.test(a)) return 'documento';
  return 'foto';
}

/**
 * ¿Puede ser una foto? En Instagram y Messenger el link a veces viene sin
 * ".jpg"; quien la baja comprueba después que de verdad sea una imagen.
 */
export function puedeSerFoto(url: string, canal: Canal, formatos: RegExp): boolean {
  const a = archivo(url);
  if (formatos.test(a)) return true;
  return canal !== 'whatsapp' && !/\.[a-z0-9]{2,5}$/i.test(a);
}
