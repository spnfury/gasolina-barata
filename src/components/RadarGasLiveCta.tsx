'use client';

import React from 'react';
import { trackCrossSiteClick } from '@/lib/analytics';

const CROSS_SITE_PLACEMENT = 'cross-site-live';

function radarGasLiveUrl(): string {
  const url = new URL('https://radargas.com');
  url.searchParams.set('utm_source', 'gasolinabarata');
  url.searchParams.set('utm_medium', 'web');
  url.searchParams.set('utm_campaign', CROSS_SITE_PLACEMENT);
  return url.toString();
}

// Enlace editorial hacia la web hermana RadarGas (mapa en vivo y alertas de precio).
// No es publicidad: es una salida útil para quien quiere el mapa o las alertas.
export default function RadarGasLiveCta({ place }: { place?: string }) {
    const href = radarGasLiveUrl();

    return (
        <aside
            aria-label="Mapa en vivo y alertas de RadarGas"
            style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: '12px 16px',
                margin: '32px 0 0',
                padding: '16px 20px',
                maxWidth: '100%',
                boxSizing: 'border-box',
                background: 'var(--rg-bg-alt)',
                border: '1px solid var(--rg-border)',
                borderRadius: 'var(--rg-radius-sm)',
            }}
        >
            <span aria-hidden="true" style={{ fontSize: '1.6rem', lineHeight: 1 }}>🗺️</span>
            <p
                style={{
                    flex: '1 1 260px',
                    minWidth: 0,
                    margin: 0,
                    color: 'var(--rg-text-secondary)',
                    fontSize: '0.95rem',
                    lineHeight: 1.5,
                    overflowWrap: 'anywhere',
                }}
            >
                ¿Prefieres ver el mapa en vivo{place ? ` de ${place}` : ''} o recibir alertas cuando baje tu gasolinera?{' '}
                <a
                    href={href}
                    onClick={() => trackCrossSiteClick({ placement: CROSS_SITE_PLACEMENT, destinationUrl: href })}
                    style={{ color: 'var(--rg-primary)', fontWeight: 600, textDecoration: 'underline' }}
                >
                    Abre RadarGas
                </a>{' '}
                (web y app gratis, sin anuncios).
            </p>
        </aside>
    );
}
