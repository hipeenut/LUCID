import { useEffect, useRef, useState } from 'react';

function prefersReducedMotion() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Accessible editorial scroll-reveal component.
 * - Uses IntersectionObserver exclusively (zero synchronous getBoundingClientRect() on mount,
 *   preventing ForcedReflow layout thrashing).
 * - Keeps sections at opacity=1 until triggered so SEO crawlers and WCAG contrast scanners
 *   never observe hidden/low-contrast text.
 */
export function Reveal({ children, className = '', delay = 0, as: Tag = 'div', ...props }) {
  const ref = useRef(null);
  const [entered, setEntered] = useState(false);

  useEffect(() => {
    if (prefersReducedMotion()) return undefined;
    if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined')
      return undefined;
    const el = ref.current;
    if (!el) return undefined;

    let initialObservation = true;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            // Skip animating elements that were already above the fold on initial paint
            if (!initialObservation || entry.boundingClientRect.top >= window.innerHeight * 0.92) {
              setEntered(true);
            }
            observer.disconnect();
            return;
          }
        }
        initialObservation = false;
      },
      { rootMargin: '0px 0px -32px 0px', threshold: 0.04 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <Tag
      ref={ref}
      style={entered && delay ? { animationDelay: `${delay}ms` } : undefined}
      className={`${entered ? 'lux-scroll-enter' : ''} ${className}`.trim()}
      {...props}
    >
      {children}
    </Tag>
  );
}
