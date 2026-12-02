/**
 * The gap between this device's clock and the server's, from the HTTP Date header of a tiny same-origin request.
 * Invite codes expire on server time (Firestore rules use request.time), so a phone or PC whose clock is a few
 * minutes off would otherwise show a countdown that is wrong and keep showing a QR that no longer works.
 */
let pending: Promise<number> | null = null;

export function serverClockOffset(): Promise<number> {
  if (!pending) pending = (async () => {
    try {
      const sent = Date.now();
      const response = await fetch(`${window.location.origin}/?clock=${sent}`, { method: 'HEAD', cache: 'no-store' });
      const received = Date.now();
      const date = Date.parse(response.headers.get('date') || '');
      // The Date header has whole seconds; +500 ms centres it, the round trip midpoint is when it was stamped.
      return Number.isFinite(date) ? date + 500 - (sent + received) / 2 : 0;
    } catch { return 0; }
  })();
  return pending;
}

/** Milliseconds on the server's clock (best estimate). */
export async function serverNow() { return Date.now() + await serverClockOffset(); }
