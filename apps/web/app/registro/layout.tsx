import type { Metadata, Viewport } from 'next';

/**
 * "Registro" se instala como su PROPIO atajo en el celular (ícono naranja):
 * abre directo en «Subir fotos con sticker», sin barra de Percha.
 */
export const metadata: Metadata = {
  title: 'Registro',
  manifest: '/registro/manifest.webmanifest',
  icons: {
    icon: '/registro-icono-192.png',
    apple: '/registro-icono-180.png',
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'Registro',
  },
};

export const viewport: Viewport = {
  themeColor: '#ea580c',
};

export default function RegistroLayout({ children }: { children: React.ReactNode }) {
  return children;
}
