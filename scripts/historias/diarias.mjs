// Historias de American Vintage Club, de Percha a Instagram.
// Lo usa cada mañana la tarea «historias-av-a-instagram» del computador del dueño.
//
//   node scripts/historias/diarias.mjs preparar            dibuja, sube y aprueba las de anoche
//   node scripts/historias/diarias.mjs preparar --rehacer  vuelve a dibujar las aprobadas sin programar
//   node scripts/historias/diarias.mjs plan [horas ya ocupadas: 2027-01-02T08:00 ...]
//   node scripts/historias/diarias.mjs registrar <id>=<2027-01-02T08:00> ...
//
// El 01/01/2027 el dueño pidió 20 disponibles, 5 vendidas y relleno al día, y que salgan
// solas. Las reseñas de clientes no: esas solo salen cuando él las aprueba en Percha.
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const correr = promisify(execFile);
const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '../..');
const TIENDA = 'dc922a00-e298-4314-8c37-70233f6f1893';
const PUBLICO = `https://kygwgushdpishqrceygu.supabase.co/storage/v1/object/public/contenido/${TIENDA}`;
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const HORA = /^\d{4}-\d\d-\d\dT\d\d:\d\d$/;

async function sql(consulta, escribir = false) {
  const { stdout } = await correr(
    'npx',
    ['supabase', 'db', 'query', '--remote', escribir ? '--yes' : '--read-only', '-o', 'json', consulta],
    { cwd: RAIZ, maxBuffer: 64e6 },
  );
  return JSON.parse(stdout.slice(stdout.indexOf('{'))).rows ?? [];
}

// ── Preparar: dibujar con el mismo código de la app ─────────────────────

async function bajar(url, destino) {
  for (let n = 0; n < 3; n++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(25000) });
      if (r.ok) {
        writeFileSync(destino, Buffer.from(await r.arrayBuffer()));
        return true;
      }
    } catch {
      // se intenta otra vez
    }
  }
  return false;
}

async function preparar(rehacer) {
  const piezas = await sql(
    `select id, titulo, datos, prendas from piezas_contenido where store_id='${TIENDA}' and tipo='historia'
     and datos->>'sello' in ('disponible','vendida','interaccion') and datos ? 'diseno' and datos->>'programada_at' is null
     and ${rehacer ? "estado='aprobada' and coalesce(datos->'imagenes'->>0,'') not like '%-hd.jpg'" : "estado='borrador'"} order by created_at limit 90`,
  );
  if (!piezas.length) return console.log('Nada nuevo por preparar.');
  const dir = mkdtempSync(join(tmpdir(), 'historias-'));
  mkdirSync(join(dir, 'fotos'));
  mkdirSync(join(dir, 'piezas'));
  const navegadores = [];
  let servidor;
  try {
    // 1. Fotos grandes al disco: dibujar con las fotos remotas falla si la red está lenta.
    const bajas = [];
    const sinFoto = new Set();
    for (const p of piezas) {
      for (const f of (p.prendas ?? []).flatMap((x) => x.fotos ?? [])) {
        const nombre = `${createHash('md5').update(f.url).digest('hex')}.jpg`;
        bajas.push({ nombre, url: f.url, mediana: f.mediana, pieza: p });
        f.url = `/fotos/${nombre}`;
        f.mediana = null;
      }
    }
    const unicas = [...new Map(bajas.map((b) => [b.nombre, b])).values()];
    const fallo = new Set();
    await Promise.all(
      Array.from({ length: 8 }, async () => {
        for (let b = unicas.pop(); b; b = unicas.pop()) {
          const destino = join(dir, 'fotos', b.nombre);
          if (!(await bajar(b.url, destino)) && !(b.mediana && (await bajar(b.mediana, destino)))) fallo.add(b.nombre);
        }
      }),
    );
    for (const b of bajas) if (fallo.has(b.nombre)) sinFoto.add(b.pieza.id);
    const listas = piezas.filter((p) => !sinFoto.has(p.id));

    // 2. El dibujo de la app, empaquetado para el navegador.
    const web = join(RAIZ, 'apps/web');
    const codigo = `${readFileSync(join(web, 'components/OficinaContenido.tsx'), 'utf8')}\nexport { dibujarDiapositiva };\n`;
    const { build } = await import(join(RAIZ, 'node_modules/esbuild/lib/main.js'));
    await build({
      stdin: { contents: codigo, loader: 'tsx', resolveDir: join(web, 'components'), sourcefile: 'OficinaContenido.tsx' },
      bundle: true,
      format: 'iife',
      globalName: 'OC',
      jsx: 'automatic',
      tsconfig: join(web, 'tsconfig.json'),
      define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' },
      outfile: join(dir, 'oc.js'),
      logLevel: 'error',
    });
    const pagina = `<meta charset=utf-8><script src=/oc.js></script><script>(async()=>{const R=await(await fetch('/piezas.json')).json();
for(let n=+location.hash.slice(1);n<R.length;n+=3){const p=R[n],q=p.datos.diapositivas[0];let b;
try{b=await OC.dibujarDiapositiva('historia',q,p.prendas.find(x=>x.code===q.prenda),'americanvintage.club',p.datos,p.prendas)}catch(e){b='error '+e}
await fetch('/listo/'+n,{method:'POST',body:b})}})()</script>`;
    const hechas = new Set();
    const errores = [];
    servidor = createServer(async (req, res) => {
      if (req.method === 'POST') {
        const trozos = [];
        for await (const t of req) trozos.push(t);
        const n = Number(req.url.split('/').pop());
        const cuerpo = Buffer.concat(trozos).toString();
        if (cuerpo.startsWith('data:image/jpeg;base64,')) {
          writeFileSync(join(dir, 'piezas', `${listas[n].id}-hd.jpg`), Buffer.from(cuerpo.split(',')[1], 'base64'));
          hechas.add(n);
        } else errores.push(`${listas[n]?.titulo}: ${cuerpo.slice(0, 200)}`);
        return res.writeHead(204).end();
      }
      const tipos = { '/': 'text/html', '/oc.js': 'text/javascript', '/piezas.json': 'application/json' };
      try {
        if (req.url === '/') return res.writeHead(200, { 'content-type': tipos['/'] }).end(pagina);
        if (req.url === '/piezas.json') return res.writeHead(200, { 'content-type': tipos[req.url] }).end(JSON.stringify(listas));
        if (req.url === '/oc.js' || /^\/fotos\/[0-9a-f]{32}\.jpg$/.test(req.url)) {
          return res.writeHead(200, { 'content-type': tipos[req.url] ?? 'image/jpeg' }).end(readFileSync(join(dir, req.url)));
        }
      } catch {
        // cae al 404
      }
      res.writeHead(404).end();
    });
    await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
    for (let k = 0; k < Math.min(3, listas.length); k++) {
      navegadores.push(
        spawn(
          CHROME,
          ['--headless=new', '--disable-gpu', '--no-first-run', `--user-data-dir=${join(dir, `perfil${k}`)}`, `http://127.0.0.1:${servidor.address().port}/#${k}`],
          { stdio: 'ignore' },
        ),
      );
    }
    for (let s = 0; s < 150 && hechas.size + errores.length < listas.length; s++) await new Promise((ok) => setTimeout(ok, 1000));

    // 3. Subir y, solo si la imagen abre en su link público, aprobar.
    if (hechas.size) {
      await correr(
        'npx',
        ['supabase', 'storage', 'cp', '-r', join(dir, 'piezas'), `ss:///contenido/${TIENDA}/`, '--remote', '--experimental', '--yes', '-j', '6', '--content-type', 'image/jpeg'],
        { cwd: RAIZ, maxBuffer: 64e6 },
      );
    }
    const buenas = [];
    for (const n of hechas) {
      const { id } = listas[n];
      const r = await fetch(`${PUBLICO}/piezas/${id}-hd.jpg`, { method: 'HEAD' });
      if (r.ok) buenas.push(id);
      else errores.push(`${listas[n].titulo}: no subió`);
    }
    if (buenas.length) {
      await sql(
        `update piezas_contenido set estado='aprobada', decidido_at=coalesce(decidido_at, now()),
         datos = datos || jsonb_build_object('imagenes', jsonb_build_array('${PUBLICO}/piezas/'||id||'-hd.jpg'))
         where id in (${buenas.map((i) => `'${i}'`).join(',')}) and estado='${rehacer ? 'aprobada' : 'borrador'}' returning id`,
        true,
      );
    }
    console.log(`Preparadas: ${buenas.length} de ${piezas.length}.`);
    if (sinFoto.size) console.log(`Sin foto: ${piezas.filter((p) => sinFoto.has(p.id)).map((p) => p.titulo).join('; ')}`);
    for (const e of errores) console.log(`Error: ${e}`);
  } finally {
    const cerrados = navegadores.map((n) => new Promise((ok) => (n.exitCode === null ? n.once('exit', ok) : ok())));
    for (const n of navegadores) n.kill();
    await Promise.race([Promise.all(cerrados), new Promise((ok) => setTimeout(ok, 5000))]);
    servidor?.close();
    servidor?.closeAllConnections?.();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
}

// ── Plan: 25 al día, de 8:00 a 22:00 cada 35 minutos ────────────────────

const HORARIOS = Array.from({ length: 25 }, (_, n) => {
  const m = 480 + n * 35;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
});
const VENDIDAS = new Set([6, 17]);
const RELLENO = new Map([
  [3, ['seleccion', 'info', 'resena']],
  [11, ['info', 'resena', 'seleccion']],
  [21, ['resena', 'info', 'seleccion']],
]);

/** Hora de Lima (sin horario de verano) como «2027-01-02T08:00». */
const enLima = (ms) => new Date(ms - 5 * 3600000).toISOString().slice(0, 16);

async function plan(ocupadas) {
  const filas = await sql(
    `select p.id, p.titulo, p.datos->>'sello' sello, p.datos->>'diseno' diseno, p.datos->'imagenes'->>0 imagen,
       p.prendas->0->>'marca' marca,
       coalesce(p.datos->>'sello' in ('disponible','interaccion') and exists (
         select 1 from jsonb_array_elements(p.prendas) x
         left join items i on i.store_id=p.store_id and i.code=x->>'code' and i.deleted_at is null
         where (p.datos->>'diseno' not in ('comprar','grupo')) and (i.id is null or i.status<>'available'
           or round(i.price_cents/100.0)<>(x->>'precio')::numeric)), false) vencida
     from piezas_contenido p where p.store_id='${TIENDA}' and p.tipo='historia' and p.estado='aprobada'
       and p.datos->>'programada_at' is null and jsonb_array_length(coalesce(p.datos->'imagenes','[]'::jsonb))>0
     order by p.created_at`,
  );
  const sirven = filas.filter((f) => !f.vencida);
  const colas = {
    disponible: sirven.filter((f) => f.sello === 'disponible'),
    vendida: sirven.filter((f) => f.sello === 'vendida').reverse(),
    seleccion: sirven.filter((f) => f.diseno === 'seleccion'),
    info: sirven.filter((f) => f.diseno === 'comprar' || f.diseno === 'grupo'),
    resena: sirven.filter((f) => f.sello === 'resena'),
  };
  const desde = enLima(Date.now() + 10 * 60000);
  const hasta = enLima(Date.now() + 26 * 3600000);
  const tomadas = new Set(ocupadas);
  const salen = [];
  let marca = null;
  for (const dia of [desde.slice(0, 10), hasta.slice(0, 10)]) {
    HORARIOS.forEach((h, n) => {
      const hora = `${dia}T${h}`;
      if (hora < desde || hora > hasta || tomadas.has(hora)) return;
      const orden = VENDIDAS.has(n) ? ['vendida'] : (RELLENO.get(n) ?? []);
      const cola = [...orden, 'disponible'].map((c) => colas[c]).find((c) => c.length);
      if (!cola) return;
      // Dos prendas de la misma marca no salen seguidas.
      const otra = cola === colas.disponible ? cola.findIndex((f) => f.marca !== marca) : 0;
      const [f] = cola.splice(Math.max(0, otra), 1);
      if (f.sello === 'disponible') marca = f.marca;
      salen.push({ hora, id: f.id, titulo: f.titulo, sello: f.sello, imagen: f.imagen });
      tomadas.add(hora);
    });
  }
  const quedan = Object.fromEntries(Object.entries(colas).map(([c, v]) => [c, v.length]));
  console.log(JSON.stringify({ salen, quedan, vencidas: filas.filter((f) => f.vencida).map((f) => f.titulo) }, null, 1));
}

async function registrar(pares) {
  const filas = pares.map((p) => p.split('='));
  if (!filas.length || filas.some(([id, h]) => !UUID.test(id) || !HORA.test(h ?? ''))) throw new Error('Uso: registrar <id>=<2027-01-02T08:00> ...');
  const hechas = await sql(
    `update piezas_contenido p set estado='publicada', datos = p.datos || jsonb_build_object('programada_at', v.h)
     from (values ${filas.map(([id, h]) => `('${id}'::uuid,'${h}:00-05:00')`).join(',')}) v(id,h)
     where p.id=v.id and p.store_id='${TIENDA}' and p.estado='aprobada' returning p.id`,
    true,
  );
  console.log(`Registradas: ${hechas.length} de ${filas.length}.`);
  if (hechas.length !== filas.length) process.exitCode = 1;
}

const [accion, ...resto] = process.argv.slice(2);
if (accion === 'preparar') await preparar(resto.includes('--rehacer'));
else if (accion === 'plan') await plan(resto);
else if (accion === 'registrar') await registrar(resto);
else throw new Error('Acciones: preparar, plan, registrar');
