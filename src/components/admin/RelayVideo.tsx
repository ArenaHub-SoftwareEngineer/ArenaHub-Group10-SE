// One iPhone screen on the live wall, played from the iPhone relay (MediaMTX) instead of LiveKit, because Safari
// cannot share the screen. WebRTC first (about 1 s behind). A laptop relay sits behind a Cloudflare tunnel that
// carries web requests but not WebRTC media, so a wall elsewhere switches to HLS (a few seconds behind).
import React, { useEffect, useRef, useState } from 'react';
import { playWhep } from '../../lib/whep';
import { playHls } from '../../lib/hlsRelay';

/** Where one iPhone stream plays from. `hls` is set for laptop relays. Passes renew in `auth` without reconnecting. */
export interface RelayFeed { url: string; hls?: string; auth: React.MutableRefObject<{ user: string; pass: string }> }

type RelayState = 'connecting' | 'live' | 'retrying';
/**
 * One relay connection per iPhone, shared by every tile that shows it. Spotlight and full screen remount the tile;
 * without sharing, each remount would start a new connection and show black until the next key frame.
 */
interface SharedRelay {
  users: number; state: RelayState; busy: boolean; retry?: number; idle?: number; listeners: Set<() => void>;
  /** WebRTC gives a stream; HLS (laptop relay seen from elsewhere) gives its own video element, moved between tiles. */
  stream?: MediaStream; element?: HTMLVideoElement; resume?: () => void; close?: () => void;
  /** WebRTC could not reach this relay, so this wall plays HLS from now on. */
  hlsOnly: boolean;
  /** The video element of a tile showing the WebRTC stream now, for the frozen last picture. */
  view?: () => HTMLVideoElement | null;
  /** The last picture shown, kept on screen (frozen) while the stream reconnects instead of a black tile. */
  poster?: string;
}
const relayConnections = new WeakMap<RelayFeed, SharedRelay>();

// Relays this browser could not reach over WebRTC (a wall away from the laptop's Wi-Fi). Every new connection to
// them goes straight to HLS, instead of showing black for the 6 s WebRTC test again after each reconnect.
const WEBRTC_BLOCKED_KEY = 'arenahub.relay.webrtcBlocked';
const relayOrigin = (url: string) => { try { return new URL(url).origin; } catch { return url; } };
function webrtcBlocked(url: string) {
  try { return (JSON.parse(sessionStorage.getItem(WEBRTC_BLOCKED_KEY) || '[]') as string[]).includes(relayOrigin(url)); } catch { return false; }
}
function markWebrtcBlocked(url: string) {
  try {
    const list = new Set(JSON.parse(sessionStorage.getItem(WEBRTC_BLOCKED_KEY) || '[]') as string[]);
    list.add(relayOrigin(url));
    sessionStorage.setItem(WEBRTC_BLOCKED_KEY, JSON.stringify([...list]));
  } catch { /* private mode: the 6 s test simply runs again */ }
}

/** A small still of what the video shows now, or undefined when nothing has been drawn yet. */
function snapshot(video: HTMLVideoElement | null | undefined) {
  if (!video || video.readyState < 2 || !video.videoWidth) return undefined;
  try {
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 640 / video.videoWidth);
    canvas.width = Math.round(video.videoWidth * scale); canvas.height = Math.round(video.videoHeight * scale);
    canvas.getContext('2d')!.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.7);
  } catch { return undefined; }
}
function relayConnection(feed: RelayFeed) {
  let entry = relayConnections.get(feed);
  if (entry) return entry;
  const shared: SharedRelay = { users: 0, state: 'connecting', busy: false, hlsOnly: !!feed.hls && webrtcBlocked(feed.url), listeners: new Set() };
  relayConnections.set(feed, shared);
  const set = (state: RelayState) => { shared.state = state; shared.listeners.forEach(listener => listener()); };
  const fail = () => {
    shared.poster = snapshot(shared.element || shared.view?.()) || shared.poster;
    shared.stream = undefined; shared.element = undefined; shared.resume = undefined; shared.close = undefined;
    if (!shared.users) return;
    set('retrying');
    shared.retry = window.setTimeout(() => { shared.retry = undefined; start(); }, 3000);
  };
  function start() {
    if (shared.busy || shared.stream || shared.element || shared.retry !== undefined) return;
    shared.busy = true;
    if (shared.hlsOnly && feed.hls) {
      playHls(feed.hls, () => feed.auth.current, fail)
        .then(session => {
          shared.busy = false;
          if (!shared.users) { session.close(); return; }
          shared.element = session.video; shared.resume = session.resume; shared.close = session.close;
          set('live');
        })
        .catch(() => { shared.busy = false; fail(); });
      return;
    }
    const { user, pass } = feed.auth.current;
    playWhep(feed.url, user, pass, fail)
      .then(async session => {
        // A laptop relay is reachable over WebRTC only from the laptop itself or its Wi-Fi. Elsewhere, switch to HLS.
        if (feed.hls && !(await session.connected(6000))) {
          session.close();
          shared.busy = false; shared.hlsOnly = true;
          markWebrtcBlocked(feed.url);
          start();
          return;
        }
        shared.busy = false;
        if (!shared.users) { session.close(); return; }
        shared.stream = session.stream; shared.close = session.close;
        set('live');
      })
      .catch(() => { shared.busy = false; fail(); });
  }
  entry = Object.assign(shared, {
    acquire(listener: () => void) {
      shared.users++; shared.listeners.add(listener);
      window.clearTimeout(shared.idle);
      start();
      return () => {
        shared.users--; shared.listeners.delete(listener);
        // Wait a moment: a remounting tile picks the same connection up again.
        if (!shared.users) shared.idle = window.setTimeout(() => {
          if (shared.users) return;
          window.clearTimeout(shared.retry); shared.retry = undefined;
          shared.close?.(); shared.stream = undefined; shared.element = undefined; shared.resume = undefined; shared.close = undefined; shared.state = 'connecting';
        }, 3000);
      };
    },
  });
  return entry;
}

/** One iPhone screen from the relay. It reconnects by itself if the phone's connection drops for a moment. */
export function RelayVideo({ feed, label }: { feed: RelayFeed; label: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const holder = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<RelayState>('connecting');
  const [hls, setHls] = useState(false);
  const [poster, setPoster] = useState<string>();
  useEffect(() => {
    const connection = relayConnection(feed) as SharedRelay & { acquire: (listener: () => void) => () => void };
    connection.view = () => video.current;
    const sync = () => {
      setState(connection.state);
      setPoster(connection.poster);
      setHls(!!connection.element);
      if (video.current && video.current.srcObject !== (connection.stream || null)) video.current.srcObject = connection.stream || null;
      // HLS plays in one element per iPhone; it moves into whichever tile shows that iPhone now.
      const element = connection.element;
      if (element && holder.current && element.parentElement !== holder.current) {
        element.setAttribute('aria-label', label);
        holder.current.replaceChildren(element);
        connection.resume?.();
      }
    };
    const release = connection.acquire(sync);
    sync();
    return release;
  }, [feed, label]);
  return <>
    <video ref={video} className="lw-video" autoPlay muted playsInline aria-label={label} hidden={hls} />
    <div ref={holder} className="lw-video-holder" hidden={!hls} />
    {state !== 'live' && poster && <img className="lw-video lw-frozen" src={poster} alt="" aria-hidden="true" />}
    {state !== 'live' && <span className="lw-weak">{state === 'connecting' ? 'Connecting to iPhone…' : 'Reconnecting to iPhone…'}</span>}
  </>;
}
