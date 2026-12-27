import type { Analysis, Outcome } from '../score/analyze';
import type { ExpectedNote, Score } from '../score/score';

/**
 * A timing strip under each line of the rendered music: for every note an outline
 * running from that note to the next (its written length), and a coloured mark where
 * it was actually struck with a bar for as long as it sounded. Positions follow the
 * noteheads, so each mark sits right under its note.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';
const LANE = 13;
const TOP_GAP = 6;
const STRIP_CLASS = 'pc-strip';

interface Line {
  wrapper: SVGGElement;
  /** (beat, x) for each written note start on this line, sorted by beat. */
  points: { beat: number; x: number }[];
  /** Right end of the staff, and the beat it stands for. */
  endX: number;
  endBeat: number;
  /** Bottom of the line's drawing, before any shift. */
  bottom: number;
}

export function stripHeight(lanes: number): number {
  return TOP_GAP + lanes * LANE + 4;
}

/** The line index (abcjs-l0, -l1 …) and notehead position of a written note. */
function locate(n: ExpectedNote): { line: number; x: number } | null {
  const sets = (n.element as { abselem?: { elemset?: SVGGraphicsElement[] } }).abselem?.elemset ?? [];
  const el = sets[0];
  if (!el) return null;
  const wrapper = el.closest('.abcjs-staff-wrapper');
  const line = Number(/abcjs-l(\d+)/.exec(wrapper?.getAttribute('class') ?? '')?.[1] ?? NaN);
  if (Number.isNaN(line)) return null;
  const heads = [...el.querySelectorAll<SVGGraphicsElement>('.abcjs-notehead')];
  const xs = (heads.length ? heads : [el]).map((h) => h.getBBox().x);
  return { line, x: Math.min(...xs) };
}

function measure(svg: SVGSVGElement, score: Score): Line[] {
  const wrappers = [...svg.querySelectorAll<SVGGElement>('.abcjs-staff-wrapper')];
  const lines: Line[] = wrappers.map((wrapper) => {
    const box = wrapper.getBBox();
    const staff = wrapper.querySelector<SVGGraphicsElement>('.abcjs-staff');
    const sb = staff?.getBBox();
    return { wrapper, points: [], endX: sb ? sb.x + sb.width : box.x + box.width, endBeat: 0, bottom: box.y + box.height };
  });
  for (const n of score.notes) {
    const at = locate(n);
    if (!at || !lines[at.line]) continue;
    const pts = lines[at.line].points;
    const same = pts.find((p) => Math.abs(p.beat - n.beat) < 1e-6);
    if (same) same.x = Math.min(same.x, at.x);
    else pts.push({ beat: n.beat, x: at.x });
  }
  lines.forEach((l, i) => {
    l.points.sort((a, b) => a.beat - b.beat);
    const next = lines.slice(i + 1).find((m) => m.points.length);
    l.endBeat = next ? next.points[0].beat : score.totalBeats;
  });
  return lines;
}

/** x for a beat on a line: between noteheads in proportion, straight on past either end. */
function xAt(line: Line, beat: number): number {
  const pts = [...line.points, { beat: line.endBeat, x: line.endX }];
  if (pts.length < 2) return pts[0]?.x ?? 0;
  let i = pts.findIndex((p) => p.beat > beat);
  if (i <= 0) i = i === 0 ? 1 : pts.length - 1;
  const a = pts[i - 1];
  const b = pts[i];
  return a.x + ((beat - a.beat) / (b.beat - a.beat || 1)) * (b.x - a.x);
}

function colour(o: Outcome): string {
  if (o.kind === 'wrong' || o.kind === 'extra') return 'var(--bad)';
  if (o.kind !== 'correct') return 'var(--muted)';
  return o.timing === 'early' ? 'var(--early)' : o.timing === 'late' ? 'var(--late)' : o.short ? 'var(--short)' : 'var(--ok)';
}

function el<K extends keyof SVGElementTagNameMap>(name: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const e = document.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

/**
 * Open room for a strip under every line, once per rendering: the lines move down and
 * the drawing grows. The room stays when the feedback is cleared, so the music doesn't
 * jump while the player reads it.
 */
function openRoom(container: HTMLElement, svg: SVGSVGElement, lines: Line[], height: number) {
  if (svg.dataset.pcRoom) return;
  svg.dataset.pcRoom = '1';
  lines.forEach((l, i) => i && l.wrapper.setAttribute('transform', `translate(0 ${i * height})`));
  const [x, y, w, h] = (svg.getAttribute('viewBox') ?? '').split(/\s+/).map(Number);
  const grown = h + lines.length * height;
  svg.setAttribute('viewBox', `${x} ${y} ${w} ${grown}`);
  // abcjs keeps the drawing's shape with the container's bottom padding.
  container.style.paddingBottom = `${(grown / w) * 100}%`;
}

export function clearStrip(container: HTMLElement) {
  container.querySelectorAll('.' + STRIP_CLASS).forEach((e) => e.remove());
}

export function drawStrip(container: HTMLElement, score: Score, analysis: Analysis) {
  clearStrip(container);
  const grid = analysis.grid;
  const svg = container.querySelector('svg');
  if (!grid || !svg) return;
  const staves = [...new Set(score.notes.map((n) => n.staff))].sort();
  const height = stripHeight(staves.length);
  const lines = measure(svg, score);
  if (!lines.length) return;
  openRoom(container, svg, lines, height);

  const lineOfBeat = (beat: number) => {
    let found = 0;
    lines.forEach((l, i) => l.points.length && l.points[0].beat <= beat + 1e-6 && (found = i));
    return found;
  };
  const laneTop = (line: number, staff: number) => lines[line].bottom + line * height + TOP_GAP + staves.indexOf(staff) * LANE;

  const g = el('g', { class: STRIP_CLASS, 'aria-hidden': 'true' });

  // Written notes: an outline from each note to where its length ends.
  for (const n of score.notes) {
    const line = lineOfBeat(n.beat);
    const l = lines[line];
    const x1 = xAt(l, n.beat);
    const x2 = Math.min(l.endX, xAt(l, n.beat + n.beats));
    const y = laneTop(line, n.staff);
    g.appendChild(el('rect', { x: x1 + 0.5, y: y + 1, width: Math.max(2, x2 - x1 - 1.5), height: LANE - 3, rx: 2.5, class: 'pc-strip-written' }));
  }

  // What was played: a tick where it was struck, a bar for as long as it sounded.
  for (const o of analysis.outcomes) {
    if (o.kind === 'missed') continue;
    const start = grid.toBeat(o.played.start);
    const end = start + (o.played.end - o.played.start) / grid.beatMs;
    const line = lineOfBeat(o.kind === 'extra' ? start : o.expected.beat);
    const l = lines[line];
    const staff = o.kind === 'extra' ? nearestStaff(score, o.played.pitch) : o.expected.staff;
    const y = laneTop(line, staff);
    const x1 = Math.max(xAt(l, start), (l.points[0]?.x ?? 0) - 14);
    const x2 = Math.min(l.endX, Math.max(x1 + 2, xAt(l, end)));
    const fill = colour(o);
    g.appendChild(el('line', { x1, x2: x1, y1: y, y2: y + LANE - 1, stroke: fill, 'stroke-width': 1.8, 'stroke-linecap': 'round' }));
    g.appendChild(
      el('rect', {
        x: x1,
        y: y + LANE / 2,
        width: x2 - x1,
        height: 3.5,
        rx: 1.5,
        fill: o.kind === 'extra' ? 'none' : fill,
        stroke: o.kind === 'extra' ? fill : 'none',
        'stroke-width': 0.8,
      }),
    );
  }

  if (staves.length > 1) {
    lines.forEach((l, line) =>
      staves.forEach((staff) => {
        const t = el('text', { x: 0, y: laneTop(line, staff) + LANE - 3.5, class: 'pc-strip-label' });
        t.textContent = staff === 0 ? 'R' : 'L';
        g.appendChild(t);
      }),
    );
  }
  svg.appendChild(g);
}

function nearestStaff(score: Score, pitch: number): number {
  let best = score.notes[0];
  for (const n of score.notes) if (Math.abs(n.pitch - pitch) < Math.abs(best.pitch - pitch)) best = n;
  return best?.staff ?? 0;
}
