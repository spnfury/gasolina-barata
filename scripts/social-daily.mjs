/**
 * Social Daily — Publicador automático de dato del día
 *
 * Lee locations.json, calcula el dato del día (precio medio nacional,
 * provincia más barata/cara en Península y Baleares) y publica en
 * Twitter/X y/o Bluesky.
 *
 * Env opcionales:
 *   X_API_KEY, X_API_SECRET, X_ACCESS_TOKEN, X_ACCESS_SECRET  → publica en X
 *   BSKY_HANDLE, BSKY_APP_PASSWORD                            → publica en Bluesky
 *   SOCIAL_DRY_RUN=1                                          → imprime texto, longitudes y facets; no publica
 *   SOCIAL_STATE_FILE                                         → ruta del guard diario (por defecto .social-daily-state.json)
 *
 * Si faltan credenciales de una red, se omite esa red y el script termina bien.
 */

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

const LOCATIONS_FILE = path.join(process.cwd(), 'src/data/locations.json');
const STATE_FILE = process.env.SOCIAL_STATE_FILE || path.join(process.cwd(), '.social-daily-state.json');
const SITE_URL = 'https://gasolinabarata.org';
const RADAR_URL = 'https://radargas.com/';
const TZ = 'Europe/Madrid';
const X_LIMIT = 280;
const BSKY_LIMIT = 300;
const DRY_RUN = process.env.SOCIAL_DRY_RUN === '1';

/** Territorios con fiscalidad distinta: se excluyen del ranking barata/cara. */
const EXCLUIDAS_RANKING = new Set([
    'palmas-las',
    'santa-cruz-de-tenerife',
    'ceuta',
    'melilla',
]);

const ARTICULOS_POSPUESTOS = /^(las|los|la|el|les|els|a|illes)$/i;
const PALABRAS_MINUSCULAS = new Set(['de', 'del', 'la', 'las', 'los', 'el', 'y', 'i']);

function titleCaseEs(s) {
    return s
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean)
        .map((w, i) => {
            if (i > 0 && PALABRAS_MINUSCULAS.has(w)) return w;
            return w.charAt(0).toUpperCase() + w.slice(1);
        })
        .join(' ');
}

/**
 * "PALMAS (LAS)" → "Las Palmas"
 * "CORUÑA (A)" → "A Coruña"
 * "RIOJA (LA)" → "La Rioja"
 * "BALEARS (ILLES)" → "Illes Balears"
 * "CASTELLÓN / CASTELLÓ" → "Castellón"
 */
export function nombreProvinciaLegible(raw) {
    let s = String(raw || '').trim();
    const paren = s.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
    if (paren) {
        const inner = paren[2].trim();
        if (ARTICULOS_POSPUESTOS.test(inner)) s = `${inner} ${paren[1]}`;
        else s = paren[1];
    }
    if (s.includes('/')) s = s.split('/')[0].trim();
    return titleCaseEs(s);
}

function precioL(n) {
    return `${Number(n).toFixed(3).replace('.', ',')} €/L`;
}

function fechaDeDatos(data) {
    const hist = data.historicoNacional || [];
    const lastHist = hist.length ? hist[hist.length - 1]?.date : null;
    const src = data.lastUpdated || lastHist;
    const d = src ? new Date(src) : null;
    if (!d || Number.isNaN(d.getTime())) {
        throw new Error('locations.json no tiene lastUpdated ni fecha en historicoNacional');
    }
    return d;
}

/** YYYY-MM-DD en Europe/Madrid, a partir de lastUpdated. */
export function fechaGuard(data) {
    const d = fechaDeDatos(data);
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: TZ,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).formatToParts(d);
    const get = (t) => parts.find((p) => p.type === t)?.value;
    return `${get('year')}-${get('month')}-${get('day')}`;
}

function etiquetaFecha(data) {
    return new Intl.DateTimeFormat('es-ES', {
        day: 'numeric',
        month: 'short',
        timeZone: TZ,
    })
        .format(fechaDeDatos(data))
        .replace('.', '');
}

function conUtm(base, source) {
    const u = new URL(base);
    u.searchParams.set('utm_source', source);
    u.searchParams.set('utm_medium', 'social');
    u.searchParams.set('utm_campaign', 'daily');
    return u.toString();
}

function sinEsquema(url) {
    return url.replace(/^https:\/\//, '');
}

function componerTexto({ fecha, media, barata, cara, precioBarata, precioCara, provinciaUrl, radarUrl, displayHttps, radarCta }) {
    const p = displayHttps ? provinciaUrl : sinEsquema(provinciaUrl);
    const r = displayHttps ? radarUrl : sinEsquema(radarUrl);
    const cta = radarCta ? `RadarGas: ${r}` : r;
    return (
        `⛽ ${fecha} · Media nacional ${precioL(media.g95)} · Diésel ${precioL(media.diesel)}\n` +
        `Península/Baleares: 🟢 ${barata} ${precioBarata} · 🔴 ${cara} ${precioCara}\n` +
        `${p}\n` +
        cta
    );
}

function precioCorto(n) {
    return Number(n).toFixed(3).replace('.', ',');
}

function mediaNacional(data, validG95, validDiesel) {
    const hist = data.historicoNacional || [];
    const last = hist.length ? hist[hist.length - 1] : null;
    if (last?.precioGasolina95 > 0 && last?.precioDiesel > 0) {
        return { g95: last.precioGasolina95, diesel: last.precioDiesel };
    }
    return {
        g95: validG95.reduce((s, l) => s + l.precioMedioGasolina95, 0) / validG95.length,
        diesel: validDiesel.reduce((s, l) => s + l.precioMedioDiesel, 0) / validDiesel.length,
    };
}

export function buildSnapshot(data, network) {
    const locs = data.locations || [];
    if (!locs.length) throw new Error('locations.json vacío');

    const validG95 = locs.filter((l) => l.precioMedioGasolina95 > 0);
    const validDiesel = locs.filter((l) => l.precioMedioDiesel > 0);
    if (!validG95.length) throw new Error('sin precios de Gasolina 95');

    const ranking = validG95.filter((l) => !EXCLUIDAS_RANKING.has(l.provincia));
    if (!ranking.length) throw new Error('ranking Península y Baleares vacío');

    const cheapest = [...ranking].sort((a, b) => a.precioMedioGasolina95 - b.precioMedioGasolina95)[0];
    const dearest = [...ranking].sort((a, b) => b.precioMedioGasolina95 - a.precioMedioGasolina95)[0];
    const media = mediaNacional(data, validG95, validDiesel);

    const source = network === 'bluesky' ? 'bluesky' : 'x';
    const provinciaUrl = conUtm(`${SITE_URL}/precio-gasolina/${cheapest.provincia}`, source);
    const radarUrl = conUtm(RADAR_URL, source);
    const fecha = etiquetaFecha(data);
    const barata = nombreProvinciaLegible(cheapest.nombreProvincia);
    const cara = nombreProvinciaLegible(dearest.nombreProvincia);
    const precioBarata = precioCorto(cheapest.precioMedioGasolina95);
    const precioCara = precioCorto(dearest.precioMedioGasolina95);

    const base = { fecha, media, barata, cara, precioBarata, precioCara, provinciaUrl, radarUrl };
    const variantes =
        network === 'bluesky'
            ? [
                  { displayHttps: true, radarCta: true },
                  { displayHttps: false, radarCta: true },
                  { displayHttps: true, radarCta: false },
                  { displayHttps: false, radarCta: false },
              ]
            : [
                  { displayHttps: true, radarCta: true },
                  { displayHttps: true, radarCta: false },
              ];

    let text = null;
    for (const v of variantes) {
        const candidate = componerTexto({ ...base, ...v });
        const cabe = network === 'bluesky' ? longitudGraphemes(candidate) <= BSKY_LIMIT : longitudX(candidate) <= X_LIMIT;
        if (cabe) {
            text = candidate;
            break;
        }
    }
    if (!text) {
        throw new Error(`no hay variante de texto que quepa en ${network}`);
    }

    return {
        text,
        provinciaUrl,
        radarUrl,
        cheapest,
        dearest,
        media,
        fechaGuard: fechaGuard(data),
        nombreBarata: barata,
        nombreCara: cara,
    };
}

/** Longitud ponderada de X: URLs = 23; la mayoría de latinos = 1; el resto (emoji) = 2. */
export function longitudX(text) {
    const urlRe = /https?:\/\/[^\s]+/g;
    let weighted = 0;
    let last = 0;
    let m;
    while ((m = urlRe.exec(text))) {
        weighted += pesoX(text.slice(last, m.index));
        weighted += 23;
        last = m.index + m[0].length;
    }
    weighted += pesoX(text.slice(last));
    return weighted;
}

function pesoX(chunk) {
    let n = 0;
    for (const ch of chunk) {
        const cp = ch.codePointAt(0);
        const light =
            (cp >= 0 && cp <= 4351) ||
            (cp >= 8192 && cp <= 8205) ||
            (cp >= 8208 && cp <= 8223) ||
            (cp >= 8242 && cp <= 8247);
        n += light ? 1 : 2;
    }
    return n;
}

export function longitudGraphemes(text) {
    return [...new Intl.Segmenter('es', { granularity: 'grapheme' }).segment(text)].length;
}

/**
 * Facets de enlace con offsets UTF-8 (byteStart inclusive, byteEnd exclusive).
 * En JS hay que convertir el índice UTF-16 de la regex a bytes UTF-8.
 */
const URL_EN_TEXTO =
    /(?:https?:\/\/)?(?:gasolinabarata\.org|radargas\.com)\/[^\s]*/g;

export function facetsEnlaces(text, uriPorDisplay = null) {
    const facets = [];
    const urlRe = new RegExp(URL_EN_TEXTO.source, 'g');
    let m;
    while ((m = urlRe.exec(text))) {
        let display = m[0];
        let utf16Start = m.index;
        let utf16End = m.index + display.length;
        if (/[.,;:!?]$/.test(display)) {
            display = display.slice(0, -1);
            utf16End -= 1;
        }
        const uri = uriPorDisplay?.get(display) || (display.startsWith('http') ? display : `https://${display}`);
        const byteStart = Buffer.byteLength(text.slice(0, utf16Start), 'utf8');
        const byteEnd = Buffer.byteLength(text.slice(0, utf16End), 'utf8');
        facets.push({
            index: { byteStart, byteEnd },
            features: [{ $type: 'app.bsky.richtext.facet#link', uri }],
        });
    }
    return facets;
}

export function verificarFacets(text, facets) {
    const buf = Buffer.from(text, 'utf8');
    for (const f of facets) {
        const slice = buf.subarray(f.index.byteStart, f.index.byteEnd).toString('utf8');
        const uri = f.features[0]?.uri;
        const esperado = slice.startsWith('http') ? slice : `https://${slice}`;
        if (esperado !== uri) {
            throw new Error(
                `facet UTF-8 incorrecto: bytes ${f.index.byteStart}-${f.index.byteEnd} = ${JSON.stringify(slice)} → ${JSON.stringify(uri)}`,
            );
        }
        if (!uri.includes('utm_source=') || !uri.includes('utm_medium=social') || !uri.includes('utm_campaign=daily')) {
            throw new Error(`facet sin UTM: ${uri}`);
        }
    }
}

function mapaUris(snap) {
    const map = new Map();
    for (const uri of [snap.provinciaUrl, snap.radarUrl]) {
        map.set(uri, uri);
        map.set(sinEsquema(uri), uri);
    }
    return map;
}

function leerEstado() {
    try {
        if (!fs.existsSync(STATE_FILE)) return null;
        return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    } catch {
        return null;
    }
}

function escribirEstado(estado) {
    fs.writeFileSync(STATE_FILE, JSON.stringify(estado, null, 2) + '\n');
}

function yaPublicado(fecha, red, estado) {
    return Boolean(estado && estado.date === fecha && estado[red] === 'ok');
}

// ── Twitter / X ──
async function postX(text) {
    const k = process.env.X_API_KEY;
    const ks = process.env.X_API_SECRET;
    const t = process.env.X_ACCESS_TOKEN;
    const ts = process.env.X_ACCESS_SECRET;
    if (!k || !ks || !t || !ts) {
        console.log('X creds ausentes, salto');
        return 'skipped';
    }
    const url = 'https://api.x.com/2/tweets';
    const method = 'POST';

    const oauth = {
        oauth_consumer_key: k,
        oauth_nonce: crypto.randomBytes(16).toString('hex'),
        oauth_signature_method: 'HMAC-SHA1',
        oauth_timestamp: Math.floor(Date.now() / 1000).toString(),
        oauth_token: t,
        oauth_version: '1.0',
    };

    const paramStr = Object.keys(oauth)
        .sort()
        .map((p) => `${encodeURIComponent(p)}=${encodeURIComponent(oauth[p])}`)
        .join('&');
    const baseStr = `${method}&${encodeURIComponent(url)}&${encodeURIComponent(paramStr)}`;
    const signingKey = `${encodeURIComponent(ks)}&${encodeURIComponent(ts)}`;
    oauth.oauth_signature = crypto.createHmac('sha1', signingKey).update(baseStr).digest('base64');

    const authHeader =
        'OAuth ' +
        Object.keys(oauth)
            .sort()
            .map((p) => `${encodeURIComponent(p)}="${encodeURIComponent(oauth[p])}"`)
            .join(', ');

    const res = await fetch(url, {
        method,
        headers: { Authorization: authHeader, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
    });
    const body = await res.text();
    if (!res.ok) throw new Error(`X ${res.status}: ${body}`);
    console.log('✅ X publicado:', body.slice(0, 100));
    return 'ok';
}

// ── Bluesky ──
async function postBluesky(text, facets) {
    const handle = process.env.BSKY_HANDLE;
    const password = process.env.BSKY_APP_PASSWORD;
    if (!handle || !password) {
        console.log('Bluesky creds ausentes, salto');
        return 'skipped';
    }
    const sess = await fetch('https://bsky.social/xrpc/com.atproto.server.createSession', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: handle, password }),
    }).then((r) => r.json());
    if (!sess.accessJwt) throw new Error('Bluesky sesión fail: ' + JSON.stringify(sess));

    const record = {
        $type: 'app.bsky.feed.post',
        text,
        createdAt: new Date().toISOString(),
        langs: ['es'],
    };
    if (facets.length) record.facets = facets;

    const res = await fetch('https://bsky.social/xrpc/com.atproto.repo.createRecord', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sess.accessJwt}` },
        body: JSON.stringify({
            repo: sess.did,
            collection: 'app.bsky.feed.post',
            record,
        }),
    });
    const body = await res.text();
    if (!res.ok) throw new Error(`Bluesky ${res.status}: ${body}`);
    console.log('✅ Bluesky publicado');
    return 'ok';
}

function imprimirDryRun(snapX, snapBsky, facets) {
    const xLen = longitudX(snapX.text);
    const bskyLen = longitudGraphemes(snapBsky.text);
    console.log('=== SOCIAL_DRY_RUN=1 (no se publica) ===\n');
    console.log('--- X ---');
    console.log(snapX.text);
    console.log(`\nLongitud X ponderada: ${xLen}/${X_LIMIT}  ${xLen <= X_LIMIT ? 'OK' : 'EXCEDE'}`);
    console.log('\n--- Bluesky ---');
    console.log(snapBsky.text);
    console.log(`\nLongitud Bluesky (graphemes): ${bskyLen}/${BSKY_LIMIT}  ${bskyLen <= BSKY_LIMIT ? 'OK' : 'EXCEDE'}`);
    console.log('\n--- Bluesky facets (UTF-8) ---');
    console.log(JSON.stringify(facets, null, 2));
    verificarFacets(snapBsky.text, facets);
    const buf = Buffer.from(snapBsky.text, 'utf8');
    for (const f of facets) {
        const slice = buf.subarray(f.index.byteStart, f.index.byteEnd).toString('utf8');
        console.log(`  [${f.index.byteStart}, ${f.index.byteEnd}) → ${slice}`);
        console.log(`      uri: ${f.features[0].uri}`);
    }
    console.log('Facets UTF-8: OK');
}

async function main() {
    const data = JSON.parse(fs.readFileSync(LOCATIONS_FILE, 'utf-8'));
    const snapX = buildSnapshot(data, 'x');
    const snapBsky = buildSnapshot(data, 'bluesky');
    const facets = facetsEnlaces(snapBsky.text, mapaUris(snapBsky));
    verificarFacets(snapBsky.text, facets);
    if (facets.length < 2) throw new Error('se esperaban 2 facets de enlace en Bluesky');

    const xLen = longitudX(snapX.text);
    const bskyLen = longitudGraphemes(snapBsky.text);
    if (xLen > X_LIMIT) throw new Error(`texto X supera ${X_LIMIT} (${xLen})`);
    if (bskyLen > BSKY_LIMIT) throw new Error(`texto Bluesky supera ${BSKY_LIMIT} graphemes (${bskyLen})`);

    const fecha = snapX.fechaGuard;
    const estado = leerEstado();

    if (DRY_RUN) {
        imprimirDryRun(snapX, snapBsky, facets);
        if (estado?.date === fecha && (estado.x === 'ok' || estado.bluesky === 'ok')) {
            console.log(`\nGuard: ya publicado para ${fecha} (${STATE_FILE}). Un run real no volvería a publicar.`);
        } else {
            console.log(`\nGuard: ${fecha} aún no publicado (${STATE_FILE}).`);
        }
        return;
    }

    const skipX = yaPublicado(fecha, 'x', estado);
    const skipBsky = yaPublicado(fecha, 'bluesky', estado);
    if (skipX && skipBsky) {
        console.log(`Ya publicado para ${fecha}, salto (guard diario).`);
        return;
    }
    if (estado?.date === fecha && skipX) console.log(`X ya publicado para ${fecha}, salto`);
    if (estado?.date === fecha && skipBsky) console.log(`Bluesky ya publicado para ${fecha}, salto`);

    console.log('Texto X:\n' + snapX.text + '\n');
    console.log('Texto Bluesky:\n' + snapBsky.text + '\n');

    const next = {
        date: fecha,
        x: skipX ? 'ok' : estado?.date === fecha ? estado.x : undefined,
        bluesky: skipBsky ? 'ok' : estado?.date === fecha ? estado.bluesky : undefined,
    };

    if (!skipX) {
        try {
            next.x = await postX(snapX.text);
        } catch (e) {
            next.x = 'error';
            console.error('  ✘ X falló:', e?.message || e);
        }
    }
    if (!skipBsky) {
        try {
            next.bluesky = await postBluesky(snapBsky.text, facets);
        } catch (e) {
            next.bluesky = 'error';
            console.error('  ✘ Bluesky falló:', e?.message || e);
        }
    }

    if (next.x === 'ok' || next.bluesky === 'ok') {
        escribirEstado({ date: fecha, x: next.x, bluesky: next.bluesky });
    }

    if (next.x === 'error' || next.bluesky === 'error') {
        process.exitCode = 1;
    }
}

const isDirect = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (isDirect) {
    main().catch((e) => {
        console.error('❌ social-daily falló:', e);
        process.exit(1);
    });
}
