// Plays one iPhone stream from a laptop relay over HLS. Used when WebRTC cannot reach the laptop (it sits behind a
// tunnel, which carries web requests but not WebRTC media). A few seconds behind live instead of about one.
// hls.js is loaded only when needed. Safari without Media Source plays HLS natively, with the pass in the address.
//
// Smooth over instant: the player keeps about two segments (~4 s) in hand, so a phone on mobile data that stalls
// for a moment does not freeze the tile, and it catches up by playing slightly faster instead of jumping (a jump
// skips frames). Short network or decode errors are recovered in place; only a stream that stays gone ends the
// session, so the tile does not flash black on every hiccup.
import type Hls from 'hls.js';

export interface HlsSession { video: HTMLVideoElement; close: () => void; resume: () => void }

/** In-place recoveries allowed within RECOVERY_WINDOW_MS before the session gives up and the caller reconnects. */
const MAX_RECOVERIES = 4;
const RECOVERY_WINDOW_MS = 30_000;

export async function playHls(url: string, auth: () => { user: string; pass: string }, onFail: () => void): Promise<HlsSession> {
  const video = document.createElement('video');
  video.className = 'lw-video';
  video.muted = true; video.autoplay = true; video.playsInline = true;
  video.setAttribute('playsinline', '');
  let closed = false, player: Hls | null = null;
  const fail = () => { if (closed) return; close(); onFail(); };
  const close = () => {
    if (closed) return;
    closed = true;
    player?.destroy();
    video.removeAttribute('src'); video.load();
  };
  const resume = () => {
    // A tile that was off screen for a long time falls far behind; jump back to live only then.
    const live = player?.liveSyncPosition;
    if (live && video.currentTime < live - 10) video.currentTime = live;
    void video.play().catch(() => {});
  };
  const { default: HlsPlayer } = await import('hls.js');
  if (HlsPlayer.isSupported()) {
    player = new HlsPlayer({
      lowLatencyMode: false,
      liveSyncDurationCount: 2,
      liveMaxLatencyDurationCount: 8,
      maxLiveSyncPlaybackRate: 1.15,
      backBufferLength: 10,
      maxBufferHole: 1,
      nudgeMaxRetry: 10,
      xhrSetup: xhr => { const { user, pass } = auth(); xhr.setRequestHeader('Authorization', 'Basic ' + btoa(user + ':' + pass)); },
    });
    const recoveries: number[] = [];
    player.on(HlsPlayer.Events.ERROR, (_event, data) => {
      if (!data.fatal || !player) return;
      const now = Date.now();
      while (recoveries.length && now - recoveries[0] > RECOVERY_WINDOW_MS) recoveries.shift();
      if (recoveries.length >= MAX_RECOVERIES) { fail(); return; }
      recoveries.push(now);
      // Keep the last picture on screen while the player finds the stream again.
      if (data.type === HlsPlayer.ErrorTypes.NETWORK_ERROR) window.setTimeout(() => { if (!closed) player?.startLoad(); }, 1500);
      else if (data.type === HlsPlayer.ErrorTypes.MEDIA_ERROR) player.recoverMediaError();
      else fail();
    });
    player.loadSource(url);
    player.attachMedia(video);
  } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
    const { user, pass } = auth();
    video.src = `${url}?user=${encodeURIComponent(user)}&pass=${encodeURIComponent(pass)}`;
    video.addEventListener('error', fail);
  } else {
    throw new Error('This browser cannot play the iPhone stream.');
  }
  resume();
  return { video, close, resume };
}
