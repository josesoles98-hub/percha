/**
 * Packs del catálogo: outfits armados con prendas únicas del inventario.
 *
 * Cada pack existe una sola vez. En el catálogo solo se muestra mientras TODAS
 * sus prendas sigan disponibles: al venderse una, el pack desaparece solo.
 * La foto de cada pack está en `public/packs/pack-NN.jpg`.
 *
 * Armados el 29/11/2026. Precios fijados por la dueña esa noche: Clásicos a
 * S/83–94 y Premium a S/134–204, siempre con envío gratis y con la tote bag
 * «AV CLUB Member.» de regalo.
 */

export interface Pack {
  /** Número con el que el cliente lo pide: "Pack 07". */
  numero: number;
  nivel: 'clasico' | 'premium';
  /** Para quién y talla: "Él · Talla L". */
  para: string;
  /** Qué trae, en palabras: "Camisa + Polo + Short". */
  prendas: string;
  /** Códigos de las prendas en Percha. */
  codigos: string[];
  /** Lo que costarían las prendas por separado (en soles). */
  suma: number;
  /** Precio del pack (en soles), con envío gratis. */
  precio: number;
}

export const PACKS_POR_CATALOGO: Record<string, Pack[]> = {
  'av-club': [
    { numero: 1, nivel: 'clasico', para: 'Él · Talla L', prendas: 'Camisa Aeropostale + Polo PGA Tour + Short cargo Izod', codigos: ['PR-000459', 'PR-000741', 'PR-000719'], suma: 112, precio: 83 },
    { numero: 2, nivel: 'clasico', para: 'Él · Talla XL', prendas: 'Camisa hawaiana + Polo Toy Story + Short cargo beige', codigos: ['PR-000466', 'PR-000688', 'PR-000684'], suma: 113, precio: 83 },
    { numero: 3, nivel: 'clasico', para: 'Ella · Talla S', prendas: 'Top Nike + Jogger Adidas + Polo Tweety', codigos: ['PR-000419', 'PR-000424', 'PR-000618'], suma: 113, precio: 83 },
    { numero: 4, nivel: 'clasico', para: 'Ella · Talla M', prendas: 'Polo Under Armour + Blusa Lee + Suéter lila', codigos: ['PR-000716', 'PR-000576', 'PR-000429'], suma: 105, precio: 83 },
    { numero: 5, nivel: 'clasico', para: 'Él · Talla L', prendas: 'Camisa hawaiana + Polo tejido verde + Short de baño', codigos: ['PR-000458', 'PR-000510', 'PR-000601'], suma: 102, precio: 83 },
    { numero: 6, nivel: 'clasico', para: 'Él · Talla L', prendas: 'Camisa a rayas + Polera Kolon Sport + Suéter Old Navy', codigos: ['PR-000740', 'PR-000529', 'PR-000608'], suma: 119, precio: 94 },
    { numero: 7, nivel: 'clasico', para: 'Él · Talla XL', prendas: 'Polo a rayas + Camisa negra + Jogger negro', codigos: ['PR-000448', 'PR-000516', 'PR-000545'], suma: 123, precio: 94 },
    { numero: 8, nivel: 'clasico', para: 'Él · Talla XL', prendas: 'Camiseta Adidas Tanzania + Camiseta Optima + Short azul', codigos: ['PR-000410', 'PR-000470', 'PR-000565'], suma: 110, precio: 83 },
    { numero: 9, nivel: 'clasico', para: 'Él · Talla M', prendas: 'Camisa a cuadros + Polo beige + Short marrón', codigos: ['PR-000655', 'PR-000434', 'PR-000534'], suma: 112, precio: 83 },
    { numero: 10, nivel: 'clasico', para: 'Él · Talla M', prendas: 'Camiseta F.C. Fun + Polo Madison + Short rojo', codigos: ['PR-000469', 'PR-000689', 'PR-000453'], suma: 109, precio: 83 },
    { numero: 11, nivel: 'clasico', para: 'Ella · Talla L', prendas: 'Camisa a cuadros + Cardigan negro + Top Jordan', codigos: ['PR-000650', 'PR-000464', 'PR-000452'], suma: 108, precio: 83 },
    { numero: 12, nivel: 'clasico', para: 'Ella · Talla S', prendas: 'Polo a rayas + Top amarillo + Falda blanca', codigos: ['PR-000575', 'PR-000432', 'PR-000610'], suma: 103, precio: 83 },
    { numero: 13, nivel: 'premium', para: 'Él · XL / 36', prendas: 'Covernat + Short Chaps + Bucket Fila', codigos: ['PR-000782', 'PR-000793', 'PR-000672'], suma: 209, precio: 184 },
    { numero: 14, nivel: 'premium', para: 'Él · XL / 36', prendas: 'Polo Ralph Lauren + Short Chaps + Bucket Ralph Lauren', codigos: ['PR-000796', 'PR-000744', 'PR-000695'], suma: 173, precio: 154 },
    { numero: 15, nivel: 'premium', para: 'Ella · M / 30', prendas: 'Polera Kirsh + Jean Lee + Bucket Champion', codigos: ['PR-000815', 'PR-000623', 'PR-000671'], suma: 186, precio: 164 },
    { numero: 16, nivel: 'premium', para: 'Ella · Talla M', prendas: 'Top Nike + Short Nike + Bucket Champion', codigos: ['PR-000441', 'PR-000579', 'PR-000676'], suma: 163, precio: 144 },
    { numero: 17, nivel: 'premium', para: 'Él · L / 33', prendas: 'Polera Phillies MLB + Short Lee + Bucket MLB', codigos: ['PR-000807', 'PR-000794', 'PR-000673'], suma: 210, precio: 184 },
    { numero: 18, nivel: 'premium', para: 'Él · Talla L', prendas: 'Lauren Ralph Lauren + Camisa blanca + Bucket Champion', codigos: ['PR-000788', 'PR-000658', 'PR-000674'], suma: 231, precio: 204 },
    { numero: 19, nivel: 'premium', para: 'Él · XL / 36', prendas: 'Hoodie Seahawks Nike + Jean Lands End + Bucket Chicago Bulls', codigos: ['PR-000714', 'PR-000628', 'PR-000679'], suma: 190, precio: 164 },
    { numero: 20, nivel: 'premium', para: 'Él · Talla L', prendas: 'Polera 49ers Super Bowl + Short Champion + Bucket Stussy', codigos: ['PR-000402', 'PR-000407', 'PR-000692'], suma: 213, precio: 194 },
    { numero: 21, nivel: 'premium', para: 'Él · XL / 36', prendas: 'Casaca Columbia + Short negro + Bucket Champion', codigos: ['PR-000498', 'PR-000479', 'PR-000682'], suma: 223, precio: 204 },
    { numero: 22, nivel: 'premium', para: 'Él · Talla M', prendas: 'Polera Nike SB + Pantalón K-Swiss + Bucket Puma', codigos: ['PR-000781', 'PR-000455', 'PR-000694'], suma: 200, precio: 174 },
    { numero: 23, nivel: 'premium', para: 'Él · L / 34', prendas: 'Polera 1993 Studio + Short durazno + Bucket Fila', codigos: ['PR-000791', 'PR-000561', 'PR-000681'], suma: 187, precio: 164 },
    { numero: 24, nivel: 'premium', para: 'Él · Talla XL', prendas: 'Polo Eddie Bauer + Short Lee + Bucket Nike', codigos: ['PR-000809', 'PR-000489', 'PR-000678'], suma: 155, precio: 134 },
    { numero: 25, nivel: 'premium', para: 'Ella · M / 28', prendas: 'Casaca Columbia + Jean azul + Bucket Adidas', codigos: ['PR-000499', 'PR-000632', 'PR-000693'], suma: 208, precio: 184 },
    { numero: 26, nivel: 'premium', para: 'Ella · Talla S', prendas: 'Top Under Armour + Leggings Under Armour + Visera Champion', codigos: ['PR-000572', 'PR-000418', 'PR-000598'], suma: 173, precio: 154 },
  ],
};

export const fotoDePack = (pack: Pack) => `/packs/pack-${String(pack.numero).padStart(2, '0')}.jpg`;
export const nombreDePack = (pack: Pack) => `Pack ${String(pack.numero).padStart(2, '0')}`;
