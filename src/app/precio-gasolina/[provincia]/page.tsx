import React from 'react';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import type { Metadata } from 'next';
import locationsData from '@/data/locations.json';
import AppDownloadCta from '@/components/AppDownloadCta';
import Breadcrumbs from '@/components/Breadcrumbs';
import SmartDownloadButton from '@/components/SmartDownloadButton';
import Navbar from '@/components/Navbar';
import AffiliateCta from '@/components/AffiliateCta';
import { fechaCorta, precioL, ahorroDeposito, nombreCorto, estacionMasBarata, elegirDescripcion, rotuloCorto } from '@/lib/seo-meta';
import RadarGasLiveCta from '@/components/RadarGasLiveCta';

// Solo servir rutas pre-generadas; cualquier slug desconocido → 404 instantáneo
export const dynamicParams = false;

export async function generateMetadata(
    { params }: { params: Promise<{ provincia: string }> }
): Promise<Metadata> {
    const { provincia } = await params;
    const data = locationsData as any;
    const loc = data.locations.find((l: any) => l.provincia === provincia);
    if (!loc) return { title: 'No encontrado' };

    // Precio mínimo real de la provincia + fecha de los datos en el SERP → CTR
    const prov = nombreCorto(loc.nombreProvincia);
    const min = estacionMasBarata(loc.localidades);
    const cheapStr = precioL(min?.precio ?? null);
    const mediaStr = precioL(loc.precioMedioGasolina95);
    const dieselStr = precioL(loc.precioMedioDiesel);
    const fecha = fechaCorta(data);
    const ahorro = min ? ahorroDeposito(loc.precioMedioGasolina95, min.precio) : null;

    const candidatos = cheapStr
        ? [
              `Gasolina barata en ${prov}: desde ${cheapStr} hoy (${fecha})`,
              `Gasolina en ${prov}: desde ${cheapStr} hoy (${fecha})`,
              `${prov}: gasolina desde ${cheapStr} hoy (${fecha})`,
              `${prov}: desde ${cheapStr} (${fecha})`,
          ]
        : [`Gasolina barata en ${prov} hoy | Gasolineras más económicas`];
    const ogTitle = candidatos.find((t) => t.length <= 62) ?? candidatos[candidatos.length - 1];

    let description: string;
    if (cheapStr && min) {
        const donde = nombreCorto(min.localidad);
        const est = rotuloCorto(min.rotulo);
        const ahorroTxt = ahorro
            ? ` Ahorra hasta ${ahorro} por depósito de 50 L frente a la media provincial.`
            : mediaStr ? ` Media provincial: ${mediaStr}.` : '';
        const dieselTxt = dieselStr ? ` Diésel medio: ${dieselStr}.` : '';
        description = elegirDescripcion([
            `Gasolinera más barata de ${prov} hoy ${fecha}: ${est} en ${donde}, a ${cheapStr} la gasolina 95.${ahorroTxt}${dieselTxt}`,
            `Gasolinera más barata de ${prov} hoy ${fecha}: ${est} en ${donde}, a ${cheapStr} la gasolina 95.${ahorroTxt}`,
            `La más barata de ${prov} hoy ${fecha}: ${est} en ${donde}, a ${cheapStr}.${ahorroTxt}`,
            `La más barata de ${prov} hoy ${fecha}: ${donde}, a ${cheapStr}.${ahorroTxt}`,
            `Gasolina en ${prov} hoy ${fecha}: desde ${cheapStr}.${ahorroTxt}`,
        ]);
    } else {
        description = `Descubre dónde echar gasolina barata en la provincia de ${prov}. Compara precios de gasolina 95 y diésel hoy y ahorra en tu repostaje.`;
    }

    return {
        title: { absolute: ogTitle },
        description,
        alternates: { canonical: `https://gasolinabarata.org/precio-gasolina/${provincia}` },
        openGraph: {
            title: ogTitle,
            description,
            type: 'website',
            locale: 'es_ES',
            url: `https://gasolinabarata.org/precio-gasolina/${provincia}`,
            siteName: 'Gasolina Barata',
        },
        twitter: {
            card: 'summary_large_image',
            title: ogTitle,
            description,
        },
    };
}

export async function generateStaticParams() {
    const data = locationsData as any;
    return data.locations.map((loc: any) => ({
        provincia: loc.provincia,
    }));
}

export default async function ProvinciaPage({ params }: { params: Promise<{ provincia: string }> }) {
    const { provincia } = await params;
    const data = locationsData as any;
    const location = data.locations.find((l: any) => l.provincia === provincia);

    if (!location) {
        notFound();
    }

    // Análisis único de provincia (contenido no-plantilla)
    const tcp = (s: string) =>
        s.toLowerCase().replace(/(^|[\s(/-])([a-záéíóúñ])/g, (_: any, p: string, c: string) => p + c.toUpperCase());
    const eur = (n: number) => n.toFixed(3).replace('.', ',');
    const conPrecio = (location.localidades || []).filter((l: any) => l.precioGasolina95 > 0);
    const barata = conPrecio.length
        ? conPrecio.reduce((m: any, l: any) => (l.precioGasolina95 < m.precioGasolina95 ? l : m), conPrecio[0])
        : null;
    const cara = conPrecio.length
        ? conPrecio.reduce((m: any, l: any) => (l.precioGasolina95 > m.precioGasolina95 ? l : m), conPrecio[0])
        : null;
    const spread = barata && cara ? Math.round((cara.precioGasolina95 - barata.precioGasolina95) * 100) : 0;
    const natHist = (data.historicoNacional || []) as any[];
    const natAvg = natHist.length ? natHist[natHist.length - 1].precioGasolina95 : 0;
    const vsNac = natAvg > 0 ? Math.round((location.precioMedioGasolina95 - natAvg) * 100) : null;

    return (
        <div className="rg-landing">
            <Navbar />

            <header className="blog-hero" style={{ paddingBottom: '32px' }}>
                <div className="rg-container">
                    <Breadcrumbs items={[
                        { name: 'Inicio', url: 'https://gasolinabarata.org' },
                        { name: `Gasolineras en ${location.nombreProvincia}`, url: `https://gasolinabarata.org/precio-gasolina/${provincia}` }
                    ]} />
                    <h1>Gasolina barata en <span className="green">{location.nombreProvincia}</span></h1>
                    <p className="blog-hero-sub">
                        Descubre las localidades y gasolineras más baratas para repostar hoy en {location.nombreProvincia}.
                        Ahorra al máximo en gasolina 95, 98 y Diésel en tu ruta.
                    </p>
                </div>
            </header>

            <main className="rg-container" style={{ paddingBottom: '80px' }}>
                <div style={{ display: 'grid', gap: '24px', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', marginBottom: '48px' }}>
                    <div style={{ background: 'var(--rg-surface)', border: '1px solid var(--rg-border)', borderRadius: 'var(--rg-radius)', padding: '24px', textAlign: 'center' }}>
                        <span style={{ display: 'block', color: 'var(--rg-text-secondary)', marginBottom: '8px' }}>Precio Medio Gasolina 95</span>
                        <span style={{ fontSize: '2rem', fontWeight: 800 }}>{location.precioMedioGasolina95}€/L</span>
                    </div>
                    <div style={{ background: 'var(--rg-surface)', border: '1px solid var(--rg-border)', borderRadius: 'var(--rg-radius)', padding: '24px', textAlign: 'center' }}>
                        <span style={{ display: 'block', color: 'var(--rg-text-secondary)', marginBottom: '8px' }}>Precio Medio Diésel</span>
                        <span style={{ fontSize: '2rem', fontWeight: 800 }}>{location.precioMedioDiesel}€/L</span>
                    </div>
                </div>

                {barata && cara && (
                    <section
                        style={{
                            background: 'var(--rg-surface)',
                            border: '1px solid var(--rg-border)',
                            borderRadius: 'var(--rg-radius)',
                            padding: '28px 24px',
                            marginBottom: '40px',
                        }}
                    >
                        <h2 style={{ marginTop: 0 }}>Dónde está la gasolina más barata de {tcp(location.nombreProvincia)}</h2>
                        <p style={{ color: 'var(--rg-text-secondary)', lineHeight: 1.7 }}>
                            La localidad más económica para repostar gasolina 95 en {tcp(location.nombreProvincia)} es{' '}
                            <strong>{barata.nombre}</strong>, con un precio medio de{' '}
                            <strong>{eur(barata.precioGasolina95)}€/L</strong>, mientras que en{' '}
                            <strong>{cara.nombre}</strong> sube hasta {eur(cara.precioGasolina95)}€/L. Eso supone una
                            diferencia de <strong>{spread} céntimos por litro</strong> dentro de la misma provincia:
                            hasta {((cara.precioGasolina95 - barata.precioGasolina95) * 50).toFixed(2).replace('.', ',')}€
                            de ahorro en un depósito de 50 litros solo por elegir bien dónde repostar.
                            {vsNac != null
                                ? ` La media provincial (${eur(location.precioMedioGasolina95)}€/L) está ${Math.abs(
                                      vsNac,
                                  )} céntimo${Math.abs(vsNac) === 1 ? '' : 's'} por ${
                                      vsNac < 0 ? 'debajo' : 'encima'
                                  } de la media nacional.`
                                : ''}
                            {' '}¿Repostas diésel? Consulta el{' '}
                            <Link href={`/precio-diesel/${provincia}`}>
                                precio del diésel (gasóleo A) en {tcp(location.nombreProvincia)}
                            </Link>.
                        </p>
                    </section>
                )}

                <AffiliateCta place={tcp(location.nombreProvincia)} />

                <h2>Localidades en {location.nombreProvincia}</h2>
                <div className="blog-grid" style={{ marginTop: '24px' }}>
                    {location.localidades.map((loc: any) => (
                        <Link 
                            key={loc.slug} 
                            href={`/precio-gasolina/${provincia}/${loc.slug}`} 
                            style={{ 
                                background: 'rgba(255,255,255,0.03)', 
                                padding: '24px', 
                                border: '1px solid var(--rg-border)', 
                                borderRadius: 'var(--rg-radius-sm)',
                                textDecoration: 'none',
                                color: 'var(--rg-text)',
                                transition: 'all 0.2s',
                            }}
                        >
                            <h3 style={{ margin: '0 0 12px', fontSize: '1.2rem', color: 'var(--rg-primary)' }}>{loc.nombre}</h3>
                            <p style={{ margin: 0, color: 'var(--rg-text-secondary)', fontSize: '0.9rem' }}>Encontrar gasolina barata aquí →</p>
                        </Link>
                    ))}
                </div>

                {/* Enlace útil a RadarGas: mapa en vivo y alertas de precio */}
                <RadarGasLiveCta place={location.nombreProvincia} />

                <AppDownloadCta locationName={location.nombreProvincia} placement="provincia" />
            </main>

            <footer className="rg-footer">
                <div className="rg-footer-inner">
                    <div className="rg-footer-bottom">
                        <span>© {new Date().getFullYear()} Gasolina Barata — Datos MITECO</span>
                        <span>Precios orientativos.</span>
                    </div>
                </div>
            </footer>
        </div>
    );
}
