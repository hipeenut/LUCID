import { useEffect, useRef, useState } from 'react';

function prefersReducedMotion() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Accessible editorial scroll-reveal component.
 * - Keeps below-the-fold sections at readable opacity=1 until triggered so SEO crawlers
 *   and WCAG contrast scanners (axe-core) never see hidden/low-contrast text.
 * - When a below-the-fold section scrolls into the viewport, plays a silky GPU-composited
 *   upward glide + fade-in once (respecting prefers-reduced-motion).
 */
export function Reveal({ children, className = '', delay = 0, as: Tag = 'div', ...props }) {
  const ref = useRef(null);
  const [entered, setEntered] = useState(false);

  useEffect(() => {
    if (prefersReducedMotion()) return undefined;
    if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') return undefined;
    const el = ref.current;
    if (!el) return undefined;

    // Skip scroll animation for elements already visible above the fold on initial paint
    const rect = el.getBoundingClientRect();
    if (rect.top < window.innerHeight * 0.92) return undefined;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setEntered(true);
            observer.disconnect();
            break;
          }
        }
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
