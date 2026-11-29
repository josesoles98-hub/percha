import type { Metadata, Viewport } from 'next';

/**
 * "Chats" se instala como su PROPIO atajo en el celular (ícono $ verde):
 * abre directo en los mensajes, sin barra de Percha.
 */
export const metadata: Metadata = {
  title: 'Chats',
  manifest: '/chats/manifest.webmanifest',
  icons: {
    icon: '/chats-icono-192.png',
    apple: '/chats-icono-180.png',
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'Chats',
  },
};

export const viewport: Viewport = {
  themeColor: '#16a34a',
};

export default function ChatsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
