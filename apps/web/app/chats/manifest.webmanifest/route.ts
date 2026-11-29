/** Manifiesto propio del atajo "Chats": otro ícono en la pantalla de inicio. */
export function GET() {
  return Response.json(
    {
      id: '/chats',
      name: 'Chats · Percha',
      short_name: 'Chats',
      description: 'Responde los WhatsApp de tu tienda, rápido.',
      start_url: '/chats',
      scope: '/chats',
      display: 'standalone',
      orientation: 'portrait',
      background_color: '#ffffff',
      theme_color: '#16a34a',
      lang: 'es-PE',
      icons: [
        { src: '/chats-icono-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/chats-icono-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: '/chats-icono-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    },
    { headers: { 'Content-Type': 'application/manifest+json' } },
  );
}
