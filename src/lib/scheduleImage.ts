import type { BracketDraft, Match } from './types';
import { timeOrder } from './calendar';
import { clockLabel, scheduleTimeLabel } from './matchTiming';
import { matchName } from './matchName';
import { INSTITUTION_COLLEGES } from './colleges';

export interface ScheduleImageEntry { day: string; match: Match; bracket?: BracketDraft }

const dayHeading = new Intl.DateTimeFormat('en', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

function side(team: Match['team1']) {
  if (!team || team.isBye) return { name: 'To be determined', mono: '?', color: '#5b5b66', known: false };
  const code = (team.collegeCode || '').trim().toUpperCase();
  const color = INSTITUTION_COLLEGES.find(college => college.code.toUpperCase() === code)?.color || '#ff6600';
  return { name: team.name, mono: code || team.name.split(/\s+/).map(word => word[0]).join('').slice(0, 3).toUpperCase(), color, known: true };
}

/**
 * The schedule as one shareable PNG: a day heading, then one row per match with the same crest pair, start time
 * and teams the calendar shows. Colours come from the page theme, like the bracket image.
 */
export async function downloadScheduleImage(entries: ScheduleImageEntry[], source: HTMLElement, title: string, subtitle: string, fileName: string) {
  const css = getComputedStyle(source);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  const c = {
    bg: v('--bg-base', '#0b0b0d'), card: v('--surface', '#141417'), border: v('--border', '#2a2a30'),
    text: v('--text-primary', '#f4f4f5'), soft: v('--text-secondary', '#c4c4cc'), brand: v('--brand', '#f97316'), live: v('--live', '#ef4444'),
  };
  const font = getComputedStyle(document.body).fontFamily || 'system-ui, sans-serif';
  try { await document.fonts?.ready; } catch { /* draw with what is loaded */ }

  const sorted = [...entries].sort((a, b) => a.day.localeCompare(b.day) || timeOrder(a.match.scheduledTime || '') - timeOrder(b.match.scheduledTime || ''));
  const days = [...new Set(sorted.map(entry => entry.day))];
  const W = 1200, PAD = 48, HEAD = 128, DAY_H = 64, ROW_H = 76, GAP = 10;
  const H = HEAD + days.length * DAY_H + sorted.length * (ROW_H + GAP) + PAD;
  const scale = Math.min(2, 16000 / H);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(W * scale); canvas.height = Math.round(H * scale);
  const g = canvas.getContext('2d');
  if (!g) throw new Error('This browser cannot draw the image.');
  g.scale(scale, scale);
  g.fillStyle = c.bg; g.fillRect(0, 0, W, H);

  const text = (value: string, x: number, y: number, size: number, color: string, weight = 500, maxWidth?: number, align: CanvasTextAlign = 'left') => {
    g.font = `${weight} ${size}px ${font}`; g.fillStyle = color; g.textAlign = align; g.textBaseline = 'middle';
    let out = value;
    if (maxWidth && g.measureText(out).width > maxWidth) {
      while (out.length > 1 && g.measureText(`${out}…`).width > maxWidth) out = out.slice(0, -1);
      out = `${out}…`;
    }
    g.fillText(out, x, y);
  };
  const crest = (s: ReturnType<typeof side>, x: number, y: number) => {
    g.beginPath(); g.arc(x, y, 20, 0, Math.PI * 2);
    g.fillStyle = s.known ? s.color : c.card; g.fill();
    g.lineWidth = 2; g.strokeStyle = s.known ? c.bg : c.soft;
    if (!s.known) g.setLineDash([4, 3]);
    g.stroke(); g.setLineDash([]);
    text(s.mono, x, y + 1, s.mono.length > 3 ? 10 : 12, '#ffffff', 800, 36, 'center');
  };

  g.fillStyle = c.brand; g.fillRect(PAD, 40, 6, 52);
  text(title, PAD + 22, 56, 34, c.text, 800, W - PAD * 2 - 22);
  text(subtitle, PAD + 22, 86, 18, c.soft, 500, W - PAD * 2 - 22);

  let y = HEAD;
  for (const day of days) {
    text(dayHeading.format(new Date(`${day}T00:00:00Z`)), PAD, y + DAY_H / 2 + 4, 22, c.brand, 750);
    y += DAY_H;
    for (const { match } of sorted.filter(entry => entry.day === day)) {
      g.fillStyle = c.card; g.strokeStyle = match.status === 'live' ? c.live : c.border; g.lineWidth = match.status === 'live' ? 2 : 1;
      g.beginPath(); g.roundRect(PAD, y, W - PAD * 2, ROW_H, 14); g.fill(); g.stroke();
      const mid = y + ROW_H / 2;
      text(clockLabel(timeOrder(match.scheduledTime || '')), PAD + 24, mid - 10, 22, c.text, 750);
      text(scheduleTimeLabel(match), PAD + 24, mid + 16, 14, c.soft, 500, 170);
      const a = side(match.team1), b = side(match.team2);
      if (match.lobby) text(`${match.roundName || 'Lobby'} · ${match.lobby.squads} squads`, PAD + 230, mid, 22, c.text, 700, 640);
      else {
        crest(a, PAD + 240, mid); crest(b, PAD + 270, mid);
        text(`${a.name} vs ${b.name}`, PAD + 306, mid, 22, c.text, 700, 600);
      }
      const status = match.status === 'live' ? `LIVE ${match.score.team1Score}-${match.score.team2Score}`
        : match.status === 'completed' ? `Final ${match.score.team1Score}-${match.score.team2Score}` : '';
      const right = [matchName(match), match.lobby ? undefined : match.roundName, match.matchFormat].filter(Boolean).join(' · ');
      text(status || right, W - PAD - 24, mid, 16, status && match.status === 'live' ? c.live : c.soft, status ? 750 : 500, 250, 'right');
      y += ROW_H + GAP;
    }
  }

  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('The image could not be made.');
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = fileName; anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
