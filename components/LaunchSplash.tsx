'use client';

import { useEffect } from 'react';
import IllamLogo from '@/components/IllamLogo';
import { FromAatra } from '@/components/FromAatra';
import { SPLASH_ATTR } from '@/lib/splash';

/** The least time the splash is on screen, counted from when the page started loading. */
const MIN_SHOWN_MS = 700;

/**
 * The launch screen: the Illam mark in the middle and "from Aatra" at the bottom.
 * It is in the server HTML, so it appears before the app loads, and stays until React has
 * hydrated, so nothing shows that does not yet answer a tap. On a slow first open it leaves as
 * soon as the app is ready; on a fast one it stays MIN_SHOWN_MS so it does not flash. A CSS
 * timeout (globals.css) hides it anyway if the app's scripts fail to load.
 */
export function LaunchSplash() {
  useEffect(() => {
    const wait = Math.max(0, MIN_SHOWN_MS - performance.now());
    const t = setTimeout(() => document.documentElement.removeAttribute(SPLASH_ATTR), wait);
    return () => clearTimeout(t);
  }, []);

  return (
    <div id="launch-splash" aria-hidden className="fixed inset-0 z-[100] flex-col items-center justify-between bg-gray-50 py-12">
      <span />
      <IllamLogo size={72} />
      <FromAatra link={false} />
    </div>
  );
}
