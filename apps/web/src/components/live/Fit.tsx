"use client";
import { useLayoutEffect, useRef, type ReactNode } from "react";

/**
 * In sala nessuno può scorrere la Proiezione: se il contenuto è più alto dello spazio,
 * viene rimpicciolito quanto basta (mai sotto `min`).
 */
export function Fit({ children, min = 0.3 }: { children: ReactNode; min?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const fit = () => {
    const b = box.current;
    const el = inner.current;
    if (!b || !el) return;
    el.style.width = "";
    el.style.transform = "";
    const s = Math.max(min, Math.min(1, b.clientHeight / el.offsetHeight));
    if (s < 1) {
      el.style.width = `${100 / s}%`;
      el.style.transform = `scale(${s})`;
    }
  };
  useLayoutEffect(fit);
  useLayoutEffect(() => {
    const ro = new ResizeObserver(fit);
    ro.observe(box.current!);
    // Font e immagini arrivano dopo il primo disegno e cambiano l'altezza.
    box.current!.addEventListener("load", fit, true);
    void document.fonts.ready.then(fit);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `fit` legge solo i ref e `min`, costante per ogni uso
  }, []);
  return (
    <div ref={box} className="min-h-0 w-full flex-1 overflow-hidden">
      <div ref={inner} className="grid min-h-full origin-top-left grid-cols-[minmax(0,1fr)]">
        {children}
      </div>
    </div>
  );
}
