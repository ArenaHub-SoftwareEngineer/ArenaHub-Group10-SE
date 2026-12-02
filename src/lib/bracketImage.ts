import type { Match } from './types';
import { CARD_H, CARD_HEAD, CARD_W, CHAMP_H, CHAMP_W, COL_GAP, championLineY, linkPaths, teamRowY, type BracketLayout } from './bracketLayout';
import { bracketScheduleLabel } from './calendar';
import { matchName } from './matchName';

/**
 * Draws a bracket to a PNG from its layout (the same positions the on-screen board uses), so it downloads
 * whole, not just the part that is scrolled into view. Colours are read from the board's own theme.
 */
export async function downloadBracketPng(layout: BracketLayout, source: HTMLElement, title: string, subtitle: string) {
  const css = getComputedStyle(source);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  const c = {
    bg: v('--bg-base', '#0b0b0d'), card: v('--surface', '#141417'), border: v('--border', '#2a2a30'), strong: v('--border-strong', '#3a3a42'),
    text: v('--text-primary', '#f4f4f5'), soft: v('--text-secondary', '#c4c4cc'), muted: v('--text-muted', '#8b8b95'),
    brand: v('--brand', '#f97316'), live: v('--live', '#ef4444'),
  };
  const font = getComputedStyle(document.body).fontFamily || 'system-ui, sans-serif';
  try { await document.fonts?.ready; } catch { /* draw with what is loaded */ }

  const TOP = 92; // room for the title
  const W = layout.width, H = layout.height + TOP + 24;
  const scale = Math.min(2, 16000 / Math.max(W, H)); // sharp, but under the browser's canvas limit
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
  const box = (x: number, y: number, w: number, h: number, r: number, fill: string, stroke?: string, lineWidth = 1) => {
    g.beginPath(); g.roundRect(x, y, w, h, r); g.fillStyle = fill; g.fill();
    if (stroke) { g.strokeStyle = stroke; g.lineWidth = lineWidth; g.stroke(); }
  };

  text(title, 36, 38, 26, c.text, 800);
  text(subtitle, 36, 68, 14, c.muted, 500);
  g.translate(0, TOP);

  // Connectors: grey first, then the winners' paths in the brand colour on top.
  const paths = linkPaths(layout, CARD_H);
  for (const lit of [false, true]) for (const { from, to, fromY, toY, advanced } of paths) {
    if (advanced !== lit) continue;
    const startX = from.x + CARD_W, targetX = to.x, elbowX = targetX - COL_GAP / 2;
    g.beginPath(); g.moveTo(startX, fromY); g.lineTo(elbowX, fromY); g.lineTo(elbowX, toY); g.lineTo(targetX, toY);
    g.strokeStyle = lit ? c.brand : c.strong; g.lineWidth = lit ? 3 : 1.5; g.stroke();
  }
  if (layout.champion?.from) {
    const y = championLineY(layout.champion, CARD_H);
    g.beginPath(); g.moveTo(layout.champion.from.x + CARD_W, y); g.lineTo(layout.champion.x, y);
    g.strokeStyle = layout.champion.team ? c.brand : c.strong; g.lineWidth = layout.champion.team ? 3 : 1.5; g.stroke();
  }

  for (const label of layout.laneLabels) text(label.title.toUpperCase(), 36, label.y + 8, 12, c.muted, 700);
  for (const header of layout.headers) {
    text(header.title, header.x, header.y + 9, 12, header.final ? c.brand : c.soft, 700);
    text(header.format, header.x + CARD_W, header.y + 9, 12, c.muted, 500, undefined, 'right');
  }

  const isBye = (team?: Match['team1']) => Boolean(team && (team.isBye || team.name === 'BYE'));
  for (const { match, x, y } of layout.placed) {
    const top = y - CARD_H / 2, live = match.status === 'live';
    const bye = isBye(match.team1) || isBye(match.team2);
    g.globalAlpha = bye || match.inactive ? .55 : 1;
    box(x, top, CARD_W, CARD_H, 10, c.card, live ? c.live : c.border, live ? 2 : 1);
    const status = match.inactive ? 'If needed' : bye ? 'Automatic advance' : live ? 'Live'
      : match.status === 'completed' ? 'Final' : match.status === 'alert' ? 'On hold' : match.status === 'pre-match' ? 'Pre-match' : 'Upcoming';
    text(`${matchName(match)}  ${(match.matchFormat || 'Bo3').toUpperCase()}`, x + 12, top + 16, 11, c.soft, 600, CARD_W - 140);
    text(status, x + CARD_W - 12, top + 16, 11, live ? c.live : c.muted, 600, undefined, 'right');
    g.fillStyle = c.border; g.fillRect(x, top + 32, CARD_W, 1);
    text(bye ? 'Advanced by BYE' : match.inactive ? 'Only if the lower-bracket team wins' : bracketScheduleLabel(match), x + 12, top + 32 + 11.5, 11, c.muted, 500, CARD_W - 24);
    g.fillRect(x, top + CARD_HEAD, CARD_W, 1);

    ([1, 2] as const).forEach(slot => {
      const team = slot === 1 ? match.team1 : match.team2;
      const other = slot === 1 ? match.team2 : match.team1;
      const rowY = teamRowY(y, CARD_H, slot);
      const winner = Boolean(team && match.winnerId === team.id) || isBye(other);
      const name = isBye(team) ? 'BYE' : team?.name || 'TBD';
      const src = match.sources?.[slot - 1];
      if (winner) {
        const alpha = g.globalAlpha;
        g.fillStyle = c.brand; g.globalAlpha = alpha * .14; g.fillRect(x + 1, rowY - 19, CARD_W - 2, 38);
        g.globalAlpha = alpha; g.fillRect(x + 1, rowY - 19, 3, 38);
      }
      text(team?.seed != null ? String(team.seed) : '–', x + 22, rowY, 11, c.muted, 600, undefined, 'center');
      const sub = isBye(team) ? undefined : src ? `${src.result === 'winner' ? 'Winner' : 'Loser'} of ${matchName(layout.placed.find(p => p.match.id === src.matchId)?.match) || 'an earlier match'}` : undefined;
      text(name, x + 40, sub ? rowY - 7 : rowY, 13, team?.name && !isBye(team) ? c.text : c.muted, 700, CARD_W - 90);
      if (sub) text(sub, x + 40, rowY + 9, 10, c.muted, 500, CARD_W - 90);
      if (!bye) text(String(slot === 1 ? match.score.team1Score : match.score.team2Score), x + CARD_W - 16, rowY, 13, winner ? c.text : c.muted, 700, undefined, 'right');
    });
    g.globalAlpha = 1;
  }

  const champ = layout.champion;
  if (champ) {
    const top = champ.y - CHAMP_H / 2, cx = champ.x + CHAMP_W / 2;
    box(champ.x, top, CHAMP_W, CHAMP_H, 14, c.card, champ.team ? c.brand : c.border, champ.team ? 2 : 1);
    text('🏆', cx, top + 52, 44, c.brand, 400, undefined, 'center');
    text(champ.byStandings ? 'CHAMPION · BY STANDINGS' : 'CHAMPION', cx, top + 104, 11, c.muted, 700, undefined, 'center');
    text(champ.team?.name || 'To be decided', cx, top + 134, champ.team ? 17 : 13, champ.team ? c.text : c.muted, 800, CHAMP_W - 24, 'center');
  }

  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('The image could not be made.');
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${title.replace(/[\\/:*?"<>|]+/g, '').trim() || 'bracket'}.png`;
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
