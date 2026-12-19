'use client';

import { IconoWhatsApp } from './CatalogoCliente';
import { eventoPixel } from './PixelMeta';

/** Botón verde «La quiero» de la página de una prenda (avisa al píxel al tocarlo). */
export function BotonLaQuiero({ href, codigo, precio }: { href: string; codigo: string; precio: number }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      onClick={() => eventoPixel('Contact', { content_ids: [codigo], value: precio, currency: 'PEN' })}
      className="tap flex items-center justify-center gap-2.5 rounded-full bg-[#1fa855] px-5 py-4 text-body font-semibold text-white shadow-[0_10px_24px_-10px_rgb(31_168_85/0.7)] transition-transform active:scale-[0.98]"
    >
      <IconoWhatsApp />
      La quiero · pedir por WhatsApp
    </a>
  );
}
