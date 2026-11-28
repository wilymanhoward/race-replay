import { memo, useCallback, useLayoutEffect, useRef } from 'react';
import type { Gap } from '../../../shared/types';
import type { ReplayClock } from '../replay/ReplayClock';
import type { ReplayModel } from '../replay/model';
import { standingsAt, type Standing } from '../replay/timing';
import { useClockSelector } from '../replay/useClockSelector';

/** What one row displays, already formatted, so "did anything change?" is a cheap string compare. */
interface RowView {
  number: number;
  code: string;
  colour: string;
  gap: string;
  interval: string;
  tag: 'PIT' | 'OUT' | 'DNF' | null;
}

const TAGS = { running: null, pit: 'PIT', out: 'OUT', retired: 'DNF' } as const;

export function formatGap(gap: Gap): string {
  if (gap === null) return '—';
  if (typeof gap === 'string') return gap; // "+1 LAP"
  return `+${gap.toFixed(3)}`;
}

function toRowViews(standings: Standing[]): RowView[] {
  return standings.map((s, i) => {
    const retired = s.status === 'retired';
    return {
      number: s.driver.number,
      code: s.driver.code,
      colour: s.driver.colour,
      gap: retired ? '' : i === 0 ? 'Leader' : formatGap(s.gapToLeader),
      interval: retired || i === 0 ? '' : formatGap(s.interval),
      tag: TAGS[s.status],
    };
  });
}

function sameRows(a: RowView[], b: RowView[]): boolean {
  return (
    a.length === b.length &&
    a.every((r, i) => {
      const o = b[i]!;
      return (
        r.number === o.number && r.gap === o.gap && r.interval === o.interval && r.tag === o.tag
      );
    })
  );
}

interface Props {
  model: ReplayModel;
  clock: ReplayClock;
  highlighted: number | null;
  onSelect: (driverNumber: number) => void;
}

export function TimingTower({ model, clock, highlighted, onSelect }: Props) {
  const select = useCallback(
    (time: number) => toRowViews(standingsAt(model.drivers, model.timing, time)),
    [model],
  );
  const rows = useClockSelector(clock, select, sameRows);

  const rowEls = useRef(new Map<number, HTMLLIElement>());
  const lastTops = useRef(new Map<number, number>());
  const registerRow = useCallback((number: number, el: HTMLLIElement | null) => {
    if (el) rowEls.current.set(number, el);
    else rowEls.current.delete(number);
  }, []);

  // FLIP: React has already moved the rows to their new slots (Last). We push each row back to
  // where it was (First → Invert) with a transform, then let CSS transition the transform to 0
  // (Play). Only `transform` animates, which the compositor handles without re-running layout.
  useLayoutEffect(() => {
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Read phase first, then write phase: interleaving reads and writes would force a layout per row.
    const moves: [HTMLLIElement, number][] = [];
    for (const [number, el] of rowEls.current) {
      const top = el.offsetTop; // layout position, unaffected by any running transform
      const previous = lastTops.current.get(number);
      lastTops.current.set(number, top);
      if (previous !== undefined && previous !== top && !reduceMotion) {
        moves.push([el, previous - top]);
      }
    }
    if (moves.length === 0) return;
    for (const [el, delta] of moves) {
      el.style.transition = 'none';
      el.style.transform = `translateY(${delta}px)`;
    }
    void document.body.offsetHeight; // one forced reflow so the browser sees the start position
    for (const [el] of moves) {
      el.style.transition = ''; // back to the stylesheet's transform transition
      el.style.transform = '';
    }
  }, [rows]);

  return (
    <section className="tower" aria-label="Timing tower">
      <ol>
        {rows.map((row, i) => (
          <TowerRow
            key={row.number}
            position={row.tag === 'DNF' ? null : i + 1}
            {...row}
            highlighted={row.number === highlighted}
            onSelect={onSelect}
            registerRow={registerRow}
          />
        ))}
      </ol>
    </section>
  );
}

interface RowProps extends RowView {
  position: number | null;
  highlighted: boolean;
  onSelect: (driverNumber: number) => void;
  registerRow: (number: number, el: HTMLLIElement | null) => void;
}

/**
 * memo + primitive props: when one car's gap changes, only that row re-renders; the other rows'
 * props are identical strings/numbers, so React skips them. (Passing a `row` object would defeat
 * this: it's a new object on every update even when its contents are the same.)
 */
const TowerRow = memo(function TowerRow({
  position,
  number,
  code,
  colour,
  gap,
  interval,
  tag,
  highlighted,
  onSelect,
  registerRow,
}: RowProps) {
  const ref = useCallback(
    (el: HTMLLIElement | null) => registerRow(number, el),
    [registerRow, number],
  );
  return (
    <li ref={ref} className={tag === 'DNF' ? 'tower-row retired' : 'tower-row'}>
      <button
        type="button"
        className={highlighted ? 'tower-button highlighted' : 'tower-button'}
        aria-pressed={highlighted}
        onClick={() => onSelect(number)}
      >
        <span className="pos">{position ?? ''}</span>
        <span className="team-bar" style={{ background: colour }} />
        <span className="code">{code}</span>
        <span className="gap">{gap}</span>
        <span className="interval">{interval}</span>
        <span className={tag ? `tag tag-${tag.toLowerCase()}` : 'tag'}>{tag}</span>
      </button>
    </li>
  );
});
