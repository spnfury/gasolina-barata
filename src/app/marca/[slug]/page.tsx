import React from 'react';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import Link from 'next/link';
import locationsData from '@/data/locations.json';
import Navbar from '@/components/Navbar';
import Breadcrumbs from '@/components/Breadcrumbs';
import SmartDownloadButton from '@/components/SmartDownloadButton';
import { SUPPORTED_BRANDS, brandProvinces, collectBrandStations } from '@/lib/brands';
import { fechaCorta, precioL, ahorroDeposito, nombreCorto, elegirDescripcion, rotuloCorto } from '@/lib/seo-meta';
import RadarGasLiveCta from '@/components/RadarGasLiveCta';

export async function generateMetadata(
    { params }: { params: Promise<{ slug: string }> }
): Promise<Metadata> {
    const { slug } = await params;
    const brand = SUPPORTED_BRANDS.find(b => b.slug === slug);
    if (!brand) return { title: 'No encontrado' };

    const stations = collectBrandStations(locationsData as any, brand)
        .filter((s) => s.precio95 != null && s.precio95 > 0)
        .sort((a, b) => (a.precio95 as number) - (b.precio95 as number));
    const cheapest = stations[0];
    const cheapStr = precioL(cheapest?.precio95 ?? null);
    const fecha = fechaCorta(locationsData);
    const avg = stations.length ? stations.reduce((a, s) => a + (s.precio95 as number), 0) / stations.length : 0;
    const ahorro = cheapest ? ahorroDeposito(avg, cheapest.precio95) : null;

    const candidatos = cheapStr
        ? [
              `${brand.name}: gasolina desde ${cheapStr} hoy (${fecha})`,
              `${brand.name}: desde ${cheapStr} hoy (${fecha})`,
              `${brand.name} desde ${cheapStr} (${fecha})`,
          ]
        : [`Gasolina barata en ${brand.name} hoy | Precios y gasolineras más económicas`];
    const ogTitle = candidatos.find((t) => t.length <= 62) ?? candidatos[candidatos.length - 1];
    const title = { absolute: ogTitle };
    const ahorroTxt = ahorro ? ` Ahorra hasta ${ahorro} por depósito de 50 L frente a la media ${brand.name}.` : '';
    const description = cheapStr && cheapest
        ? elegirDescripcion([
              `${brand.name} más barata de España hoy ${fecha}: ${rotuloCorto(cheapest.rotulo)} en ${nombreCorto(cheapest.localidad)} (${nombreCorto(cheapest.provincia)}), a ${cheapStr}.${ahorroTxt}`,
              `${brand.name} más barata de España hoy ${fecha}: ${nombreCorto(cheapest.localidad)} (${nombreCorto(cheapest.provincia)}), a ${cheapStr}.${ahorroTxt}`,
              `${brand.name} más barata de España hoy ${fecha}, a ${cheapStr}.${ahorroTxt}`,
              `${brand.name} hoy ${fecha}: desde ${cheapStr}.`,
          ])
        : `Descubre cuáles son las gasolineras ${brand.name} más baratas de España hoy. Compara precios del diésel y la gasolina 95 y ahorra en tu ruta preferida.`;

    return {
        title,
        description,
        alternates: { canonical: `https://gasolinabarata.org/marca/${slug}` },
        openGraph: {
            title: ogTitle,
            description,
            type: 'website',
            locale: 'es_ES',
            url: `https://gasolinabarata.org/marca/${slug}`,
            siteName: 'Gasolina Barata',
        },
    };
}

export async function generateStaticParams() {
    return SUPPORTED_BRANDS.map((b) => ({
        slug: b.slug,
    }));
}

export default async function BrandPage({ params }: { params: Promise<{ slug: string }> }) {
    const { slug } = await params;
    const brand = SUPPORTED_BRANDS.find(b => b.slug === slug);
    
    if (!brand) {
        notFound();
    }

    const data = locationsData as any;
    const brandStations: any[] = [];

    // Recolectar todas las estaciones de esta marca que están en los top5
    data.locations.forEach((prov: any) => {
        prov.localidades.forEach((loc: any) => {
            if (loc.top5) {
                loc.top5.forEach((st: any) => {
                    const rotulo = (st.rotulo || '').toUpperCase();
                    if (brand.aliases.some(alias => rotulo.includes(alias))) {
                        brandStations.push({
                            ...st,
                            localidad: loc.nombre,
                            provincia: prov.nombreProvincia,
                            provSlug: prov.provincia,
                            locSlug: loc.slug
                        });
                    }
                });
            }
        });
    });

    const dedupedMap = new Map();
    for (const st of brandStations) {
        const key = `${st.rotulo}-${st.localidad}`;
        if (!dedupedMap.has(key)) {
            dedupedMap.set(key, st);
        }
    }
    
    const uniqueStations = Array.from(dedupedMap.values());
    
    // Sort by precio95 ascending
    const topCheapest = [...uniqueStations]
        .filter(st => st.precio95 && st.precio95 > 0)
        .sort((a, b) => a.precio95 - b.precio95)
        .slice(0, 15);

    // Provincias con presencia de la marca → páginas marca×provincia (long-tail SEO)
    const provincias = brandProvinces(data, brand, 2);

    // Análisis nacional único
    const conPrecio = uniqueStations.filter((s: any) => s.precio95 && s.precio95 > 0);
    const avg95 = conPrecio.length
        ? conPrecio.reduce((a: number, s: any) => a + s.precio95, 0) / conPrecio.length
        : 0;
    const cheapestNat = topCheapest[0];
    const eur = (n: number) => n.toFixed(3).replace('.', ',');
    const tc = (s: string) =>
        s.toLowerCase().replace(/(^|[\s(/-])([a-záéíóúñ])/g, (_: any, p: string, c: string) => p + c.toUpperCase());

    return (
        <div className="rg-landing">
            {topCheapest.length > 0 && (
                <script
                    type="application/ld+json"
                    dangerouslySetInnerHTML={{
                        __html: JSON.stringify({
                            '@context': 'https://schema.org',
                            '@type': 'ItemList',
                            name: `Gasolineras ${brand.name} más baratas de España`,
                            numberOfItems: topCheapest.length,
                            itemListElement: topCheapest.map((st: any, idx: number) => ({
                                '@type': 'ListItem',
                                position: idx + 1,
                                item: {
                                    '@type': 'GasStation',
                                    name: st.rotulo,
                                    address: {
                                        '@type': 'PostalAddress',
                                        addressLocality: st.localidad,
                                        addressRegion: st.provincia,
                                        addressCountry: 'ES',
                                    },
                                    ...(st.precio95
                                        ? { priceRange: `${st.precio95}€`, offers: { '@type': 'Offer', price: st.precio95, priceCurrency: 'EUR' } }
                                        : {}),
                                },
                            })),
                        }),
                    }}
                />
            )}
            <Navbar />

            <header className="blog-hero" style={{ paddingBottom: '32px' }}>
                <div className="rg-container">
                    <Breadcrumbs items={[
                        { name: 'Inicio', url: 'https://gasolinabarata.org' },
                        { name: `Gasolineras ${brand.name}`, url: `https://gasolinabarata.org/marca/${slug}` }
                    ]} />
                    <h1>Gasolina barata en <span className="green">{brand.name}</span> hoy</h1>
                    <p className="blog-hero-sub">
                        Descubre cuáles son las estaciones de servicio <strong>{brand.name}</strong> más baratas de España. 
                        Ahorra al máximo en tu surtidor favorito sin dar rodeos.
                    </p>
                </div>
            </header>

            <main className="rg-container" style={{ paddingBottom: '80px', minHeight: '60vh' }}>
                
                <div style={{ marginBottom: '48px', textAlign: 'center' }}>
                    <div style={{ background: 'var(--rg-surface)', border: '1px solid var(--rg-border)', borderRadius: 'var(--rg-radius)', padding: '24px', display: 'inline-block' }}>
                        <h2 style={{ fontSize: '2.5rem', margin: '0 0 8px', color: 'var(--rg-primary)' }}>{uniqueStations.length}</h2>
                        <span style={{ color: 'var(--rg-text-secondary)' }}>Gasolineras {brand.name} low-cost y premium encontradas</span>
                    </div>
                </div>

                <h2>Las 15 gasolineras {brand.name} más económicas de España</h2>
                <p style={{ color: 'var(--rg-text-secondary)', marginBottom: '24px' }}>
                    Esta lista se actualiza a diario con los precios oficiales. Mostramos las opciones más bajas registradas hoy en toda la red de {brand.name}.
                </p>

                {cheapestNat && avg95 > 0 && (
                    <p style={{ color: 'var(--rg-text-secondary)', lineHeight: 1.7, marginBottom: '32px' }}>
                        Hoy, la gasolinera <strong>{brand.name}</strong> más barata de España es{' '}
                        <strong>{cheapestNat.rotulo}</strong> en {cheapestNat.localidad} ({tc(cheapestNat.provincia)}),
                        con la gasolina 95 a <strong>{eur(cheapestNat.precio95)}€/L</strong>. La red {brand.name}{' '}
                        cuenta con {uniqueStations.length} estaciones repartidas en {provincias.length} provincias,
                        con un precio medio de {eur(avg95)}€/L en gasolina 95. Elegir la más barata frente a la
                        media puede ahorrarte hasta{' '}
                        {(Math.max(0, avg95 - cheapestNat.precio95) * 50).toFixed(2).replace('.', ',')}€ por
                        depósito de 50 litros.
                    </p>
                )}

                {topCheapest.length > 0 ? (
                    <div style={{ overflowX: 'auto', background: 'var(--rg-surface)', borderRadius: 'var(--rg-radius)', border: '1px solid var(--rg-border)', marginBottom: '48px' }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', minWidth: '600px' }}>
                            <thead>
                                <tr style={{ borderBottom: '1px solid var(--rg-border)', color: 'var(--rg-text-secondary)', fontSize: '0.9rem', backgroundColor: 'rgba(255,255,255,0.02)' }}>
                                    <th style={{ padding: '16px' }}>#</th>
                                    <th style={{ padding: '16px' }}>Gasolinera</th>
                                    <th style={{ padding: '16px' }}>Ubicación</th>
                                    <th style={{ padding: '16px' }}>Gasolina 95</th>
                                    <th style={{ padding: '16px' }}>Diésel</th>
                                    <th style={{ padding: '16px' }}>Comparar Localidad</th>
                                </tr>
                            </thead>
                            <tbody>
                                {topCheapest.map((st, i) => (
                                    <tr key={i} style={{ borderBottom: i === topCheapest.length - 1 ? 'none' : '1px solid var(--rg-border)', transition: 'background 0.2s' }}>
                                        <td style={{ padding: '16px', fontWeight: 600, color: 'var(--rg-text-secondary)' }}>
                                            {i + 1}
                                        </td>
                                        <td style={{ padding: '16px', fontWeight: 700, color: 'var(--rg-text)' }}>
                                            {st.rotulo.replace('Nº', 'Nº ')}
                                        </td>
                                        <td style={{ padding: '16px', fontSize: '0.85rem' }}>
                                            <span style={{ display: 'block', fontWeight: 600, color: 'var(--rg-primary)' }}>{st.localidad} ({st.provincia})</span>
                                            <span style={{ color: 'var(--rg-text-secondary)' }}>{st.direccion}</span>
                                        </td>
                                        <td style={{ padding: '16px', fontWeight: 800, fontSize: '1.2rem', color: 'var(--rg-primary)' }}>
                                            {st.precio95 ? `${st.precio95}€` : '-'}
                                        </td>
                                        <td style={{ padding: '16px', fontWeight: 800, fontSize: '1.2rem' }}>
                                            {st.precioDiesel ? `${st.precioDiesel}€` : '-'}
                                        </td>
                                        <td style={{ padding: '16px' }}>
                                            <Link 
                                                href={`/precio-gasolina/${st.provSlug}/${st.locSlug}`}
                                                className="rg-btn secondary"
                                                style={{ padding: '8px 16px', fontSize: '0.85rem' }}
                                            >
                                                Ver resto
                                            </Link>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                ) : (
                    <div style={{ padding: '40px', background: 'var(--rg-surface)', borderRadius: 'var(--rg-radius)', border: '1px solid var(--rg-border)', textAlign: 'center', marginBottom: '48px' }}>
                        <p style={{ color: 'var(--rg-text-secondary)' }}>No se encontraron gasolineras para esta marca hoy.</p>
                    </div>
                )}

                {provincias.length > 0 && (
                    <div style={{ marginBottom: '48px' }}>
                        <h2>Gasolineras {brand.name} baratas por provincia</h2>
                        <p style={{ color: 'var(--rg-text-secondary)', marginBottom: '24px' }}>
                            Consulta los precios de {brand.name} en tu provincia y encuentra la estación más económica cerca de ti.
                        </p>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
                            {provincias.map((p) => (
                                <Link
                                    key={p.slug}
                                    href={`/marca/${slug}/${p.slug}`}
                                    className="rg-btn secondary"
                                    style={{ padding: '8px 16px', fontSize: '0.9rem' }}
                                >
                                    {brand.name} en {p.nombre.charAt(0) + p.nombre.slice(1).toLowerCase()} ({p.count})
                                </Link>
                            ))}
                        </div>
                    </div>
                )}

                {/* Enlace útil a RadarGas: mapa en vivo y alertas de precio */}
                <RadarGasLiveCta />

                <div style={{ textAlign: 'center', background: 'var(--rg-bg-alt)', padding: '40px 20px', borderRadius: 'var(--rg-radius)', border: '1px solid var(--rg-border)' }}>
                    <h3 style={{ marginBottom: '16px' }}>¿Buscas un {brand.name} cerca de ti?</h3>
                    <p style={{ color: 'var(--rg-text-secondary)', marginBottom: '24px' }}>
                        Usa nuestra herramienta inteligente de geolocalización web o directamente nuestra aplicación iOS y Android para encontrar tu surtidor más cercano en ruta.
                    </p>
                    <div style={{ display: 'flex', gap: '16px', justifyContent: 'center', flexWrap: 'wrap', alignItems: 'center' }}>
                        <Link href="/cerca-de-mi" className="rg-btn secondary">
                            Activar "Cerca de mí" 📍
                        </Link>
                        <span style={{ color: 'var(--rg-text-secondary)' }}>o</span>
                        <SmartDownloadButton variant="primary" placement="marca" />
                    </div>
                </div>

            </main>

            <footer className="rg-footer">
                <div className="rg-footer-inner">
                    <div className="rg-footer-bottom">
                        <span>© {new Date().getFullYear()} Gasolina Barata — Directorio de Marcas</span>
                        <span>Precios orientativos extraídos del MITECO.</span>
                    </div>
                </div>
            </footer>
        </div>
    );
}
