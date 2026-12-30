// Cliente de analítica unificada RadarGas.
//
// Cada clic de salida (store, radargas.com, afiliados) se envía a
// POST https://radargas.com/api/events con el contrato compartido, y
// además dispara el evento custom de Plausible que ya existía.
//
// sendBeacon con text/plain evita el preflight CORS. Si el navegador no
// encola el beacon, se reintenta con fetch silencioso. Nunca lanza ni
// bloquea la navegación.

export type AnalyticsEventName = 'store_click' | 'cross_site_click' | 'affiliate_click';
export type AnalyticsStore = 'app_store' | 'google_play';

export interface AnalyticsPayload {
  event: AnalyticsEventName;
  source: 'gasolinabarata';
  platform: 'web';
  store?: AnalyticsStore;
  placement: string;
  campaign: string;
  path: string;
  props?: Record<string, string>;
}

const DEFAULT_ENDPOINT = 'https://radargas.com/api/events';
const SOURCE = 'gasolinabarata' as const;

type PlausibleFn = (event: string, options?: { props?: Record<string, string> }) => void;

/** Convierte un placement a kebab-case minúsculas (`nav-movil`, `home-hero`). */
export function normalizePlacement(placement: string): string {
  const normalized = placement
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return normalized || 'unknown';
}

export function campaignFor(placement: string): string {
  return `${SOURCE}-${normalizePlacement(placement)}`;
}

export function analyticsEndpoint(): string {
  return process.env.NEXT_PUBLIC_ANALYTICS_ENDPOINT || DEFAULT_ENDPOINT;
}

function currentPath(): string {
  if (typeof window === 'undefined') return '';
  return window.location.pathname;
}

function sendToRadarGas(payload: AnalyticsPayload): void {
  try {
    const endpoint = analyticsEndpoint();
    const body = JSON.stringify(payload);
    const blob = new Blob([body], { type: 'text/plain;charset=UTF-8' });

    let queued = false;
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      queued = navigator.sendBeacon(endpoint, blob);
    }

    if (!queued && typeof fetch === 'function') {
      void fetch(endpoint, {
        method: 'POST',
        body,
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        keepalive: true,
        mode: 'cors',
      }).catch(() => {});
    }
  } catch {
    // El tracking nunca debe romper el clic.
  }
}

function firePlausible(event: string, props?: Record<string, string>): void {
  try {
    if (typeof window === 'undefined') return;
    const plausible = (window as unknown as { plausible?: PlausibleFn }).plausible;
    plausible?.(event, props ? { props } : undefined);
  } catch {
    // Plausible es best-effort.
  }
}

function track(
  payload: Omit<AnalyticsPayload, 'source' | 'platform' | 'path' | 'campaign'> & {
    campaign?: string;
  },
  plausibleEvent: string,
  plausibleProps: Record<string, string>,
): void {
  try {
    const placement = normalizePlacement(payload.placement);
    const full: AnalyticsPayload = {
      event: payload.event,
      source: SOURCE,
      platform: 'web',
      placement,
      campaign: payload.campaign || campaignFor(placement),
      path: currentPath(),
      props: payload.props,
    };
    if (payload.store) full.store = payload.store;
    sendToRadarGas(full);
    firePlausible(plausibleEvent, plausibleProps);
  } catch {
    // Nunca bloquear la navegación.
  }
}

/** Clic a App Store / Google Play. Plausible sigue recibiendo "Descarga". */
export function trackStoreClick(options: {
  store: 'ios' | 'android' | AnalyticsStore;
  placement: string;
  destinationUrl: string;
}): void {
  const store: AnalyticsStore =
    options.store === 'ios' || options.store === 'app_store' ? 'app_store' : 'google_play';
  const plausibleStore = store === 'app_store' ? 'ios' : 'android';
  const placement = normalizePlacement(options.placement);

  track(
    {
      event: 'store_click',
      store,
      placement,
      campaign: campaignFor(placement),
      props: { destination_url: options.destinationUrl },
    },
    'Descarga',
    { store: plausibleStore, placement },
  );
}

/** Clic al enlace "Abre RadarGas" hacia radargas.com. */
export function trackCrossSiteClick(options: {
  placement?: string;
  destinationUrl: string;
}): void {
  const placement = normalizePlacement(options.placement || 'cross-site-live');
  track(
    {
      event: 'cross_site_click',
      placement,
      campaign: campaignFor(placement),
      props: { destination_url: options.destinationUrl },
    },
    'CrossSite',
    { placement, destination: options.destinationUrl },
  );
}

/** Clic a una oferta afiliada (seguro, tarjeta, …). */
export function trackAffiliateClick(options: {
  partner: string;
  placement?: string;
  destinationUrl: string;
}): void {
  const partner = normalizePlacement(options.partner);
  const placement = normalizePlacement(options.placement || `affiliate-${partner}`);
  track(
    {
      event: 'affiliate_click',
      placement,
      campaign: campaignFor(placement),
      props: {
        destination_url: options.destinationUrl,
        partner,
      },
    },
    'Affiliate',
    { partner, placement },
  );
}
