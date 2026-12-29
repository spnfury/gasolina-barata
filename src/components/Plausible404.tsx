"use client";

import { useEffect } from 'react';

type PlausibleFn = (event: string, options?: { props?: Record<string, string> }) => void;

export default function Plausible404() {
    useEffect(() => {
        const w = window as unknown as { plausible?: PlausibleFn };
        w.plausible?.('404', { props: { path: document.location.pathname } });
    }, []);
    return null;
}
