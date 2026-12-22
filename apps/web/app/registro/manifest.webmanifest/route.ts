/** Manifiesto propio del atajo "Registro": otro ícono en la pantalla de inicio. */
export function GET() {
  return Response.json(
    {
      id: '/registro',
      name: 'Registro · Percha',
      short_name: 'Registro',
      description: 'Sube las fotos con sticker SEPARADO o VENDIDO y se marcan solas.',
      start_url: '/registro',
      scope: '/registro',
      display: 'standalone',
      orientation: 'portrait',
      background_color: '#ffffff',
      theme_color: '#ea580c',
      lang: 'es-PE',
      icons: [
        { src: '/registro-icono-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/registro-icono-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: '/registro-icono-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    },
    { headers: { 'Content-Type': 'application/manifest+json' } },
  );
}
