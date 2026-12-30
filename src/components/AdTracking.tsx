import { useEffect, useLayoutEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { adsAllowedOn } from '@shared/ad-tracking';
import { paths } from '@shared/site-paths';
import { useFeatures, useSiteSettings } from '@/hooks/useSiteContent';
import { AD_EVENT, type AdEvent } from '@/lib/ad-events';
import { chooseConsent, useConsent, type ConsentChoice } from '@/lib/consent';
import { startPixel, stopPixel, trackPixel } from '@/lib/meta-pixel';
import '@/styles/consent.css';

/**
 * The Meta Pixel and the question that comes first. Its own chunk, loaded only when the server
 * has a pixel (`features.metaPixelId`): without one there is no banner and no trace of Meta.
 */
export function AdTracking({ pixelId }: { pixelId: string }) {
  const { choice, reopened } = useConsent();
  const { pathname } = useLocation();
  const lastPage = useRef<string | null>(null);

  // A page view for each page, the one "Accept" was pressed on included. Not for a filter or a #section.
  useEffect(() => {
    if (choice !== 'accepted') return;
    startPixel(pixelId);
    if (lastPage.current === pathname) return;
    lastPage.current = pathname;
    trackPixel('PageView');
  }, [choice, pathname, pixelId]);

  useEffect(() => {
    if (choice !== 'accepted') return;
    const onEvent = (event: Event) => trackPixel((event as CustomEvent<AdEvent>).detail);
    // Every WhatsApp link on the public site, wherever it is.
    const onClick = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest('a[href^="https://wa.me/"]')) trackPixel('Contact');
    };
    window.addEventListener(AD_EVENT, onEvent);
    document.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener(AD_EVENT, onEvent);
      document.removeEventListener('click', onClick, true);
    };
  }, [choice]);

  if (!adsAllowedOn(pathname) || (choice !== null && !reopened)) return null;
  return <ConsentBanner choice={choice} reopened={reopened} />;
}

/**
 * "Accept" and "Decline", the same size and weight. Not a dialog: the page stays usable, and
 * nothing is taken as a yes but pressing Accept. It's right after the skip link for the
 * keyboard, and fixed to the bottom of the screen, so it moves nothing when it appears. The
 * floating buttons rise above it (`FloatingActions`), and the page gets room at its end. Short on
 * purpose: on a phone's first screen it must leave the hero's own buttons free.
 */
function ConsentBanner({ choice, reopened }: { choice: ConsentChoice | null; reopened: boolean }) {
  const ref = useRef<HTMLElement>(null);
  const settings = useSiteSettings();
  const { legal } = useFeatures();

  useLayoutEffect(() => {
    const banner = ref.current;
    if (!banner) return;
    const root = document.documentElement;
    const measure = () => root.style.setProperty('--consent-height', `${Math.ceil(banner.offsetHeight)}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(banner);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--consent-height');
    };
  }, []);

  // Opened from the footer: focus comes here, and goes back there afterwards.
  useEffect(() => {
    if (!reopened) return;
    const opener = document.activeElement;
    ref.current?.focus();
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [reopened]);

  const answer = (next: ConsentChoice) => {
    chooseConsent(next);
    if (next === 'declined') stopPixel();
  };
  const privacy = settings.privacyUrl ? <a href={settings.privacyUrl}>Privacy Policy</a> : legal.privacy ? <Link to={paths.privacy}>Privacy Policy</Link> : null;

  return (
    <section ref={ref} tabIndex={-1} aria-label="Advertising cookies" className="te-consent" data-consent-banner data-keep-clear>
      <p>
        May we use Meta’s cookies to measure our ads? Meta would see which pages you open, never what you type.
        {choice && <> You {choice} them before.</>}
        {privacy && <> {privacy}</>}
      </p>
      <div className="te-consent__actions">
        <button type="button" className="te-button te-button--secondary" onClick={() => answer('accepted')}>Accept</button>
        <button type="button" className="te-button te-button--secondary" onClick={() => answer('declined')}>Decline</button>
      </div>
    </section>
  );
}
