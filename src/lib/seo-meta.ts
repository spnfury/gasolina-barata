// Helpers de SEO para títulos y descripciones dinámicos (precio mínimo real + fecha de los datos).
// El servidor está en UTC y con locale en-US, así que siempre se fija 'es-ES' y la zona Europe/Madrid.

const TZ = 'Europe/Madrid';

/** Fecha de la última sincronización MITECO (o la fecha nacional más reciente). */
export function fechaDatos(data: any): Date {
    const hist = (data?.historicoNacional || []) as any[];
    const last = hist.length ? hist[hist.length - 1]?.date : null;
    const src = last || data?.lastUpdated;
    const d = src ? new Date(src) : new Date();
    return isNaN(d.getTime()) ? new Date() : d;
}

/** "29 dic" */
export function fechaCorta(data: any): string {
    return new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', timeZone: TZ })
        .format(fechaDatos(data))
        .replace('.', '');
}

/** "29/12/2026" */
export function fechaNumerica(iso: string | number | Date): string {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: TZ }).format(d);
}

/** "1,249 €/L" */
export function precioL(n: number | null | undefined): string | null {
    return n != null && n > 0 ? n.toFixed(3).replace('.', ',') + ' €/L' : null;
}

/** Ahorro en un depósito de 50 L entre el precio de referencia y el mínimo: "10,15 €" (null si no hay ahorro). */
export function ahorroDeposito(referencia: number | null | undefined, minimo: number | null | undefined, litros = 50): string | null {
    if (!referencia || !minimo || referencia <= minimo) return null;
    const a = (referencia - minimo) * litros;
    if (a < 0.5) return null;
    return a.toFixed(2).replace('.', ',') + ' €';
}

const tc = (s: string) =>
    s.toLowerCase().replace(/(^|[\s(/-])([a-záéíóúñàèòçïü])/g, (_, p, c) => p + c.toUpperCase());

/**
 * Nombre corto y legible: quita la variante cooficial tras "/" o el paréntesis final
 * y pasa a formato título. "CASTELLÓN / CASTELLÓ" → "Castellón", "PALMAS (LAS)" → "Las Palmas".
 */
export function nombreCorto(nombre: string): string {
    let s = (nombre || '').trim();
    const paren = s.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
    if (paren) {
        const inner = paren[2].trim();
        // "PALMAS (LAS)" → "LAS PALMAS"; "l')" artículos catalanes al final se descartan
        if (/^(las|los|la|el|les|els|a)$/i.test(inner)) s = inner + ' ' + paren[1];
        else s = paren[1];
    }
    if (s.includes('/')) s = s.split('/')[0];
    s = s.replace(/\s*\([^)]*\)\s*$/, '').trim();
    const t = tc(s);
    return t
        .split(' ')
        .map((w, i) => (i > 0 && /^(De|Del|La|Las|Los|El|Y|I)$/.test(w) ? w.toLowerCase() : w))
        .join(' ');
}

/** Estación más barata (gasolina 95) dentro de una lista de localidades. */
export function estacionMasBarata(localidades: any[]): { precio: number; rotulo: string; localidad: string } | null {
    let best: { precio: number; rotulo: string; localidad: string } | null = null;
    for (const loc of localidades || []) {
        for (const st of loc.top5 || []) {
            const p = st?.precio95;
            if (p != null && p > 0 && (!best || p < best.precio)) {
                best = { precio: p, rotulo: st.rotulo, localidad: loc.nombre };
            }
        }
    }
    return best;
}

/** Recorta una descripción a ~160 caracteres sin cortar palabras. */
export function recortar(s: string, max = 160): string {
    if (s.length <= max) return s;
    const cut = s.slice(0, max - 1);
    return cut.slice(0, cut.lastIndexOf(' ')).replace(/[,;:]$/, '') + '…';
}

/** Primera descripción que cabe en ~155 caracteres; si ninguna cabe, recorta la última. */
export function elegirDescripcion(candidatas: string[], max = 155): string {
    const ok = candidatas.find((c) => c.length <= max);
    return ok ?? recortar(candidatas[candidatas.length - 1], max);
}

/** Nombre de estación legible: "CANARY OIL, S.L." → "Canary Oil"; "PLENERGY" → "Plenergy". */
export function rotuloCorto(rotulo: string): string {
    let s = (rotulo || '').replace(/,?\s+(S\.?L\.?U?\.?|S\.?A\.?U?\.?|S\.?C\.?|C\.?B\.?)\s*$/i, '').trim();
    if (s.length > 3 && s === s.toUpperCase() && !s.includes('.')) s = nombreCorto(s);
    return s;
}
