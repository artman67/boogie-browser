// Command families more than one panel has: the rating keys (grid, viewer, triage) and the
// zoom keys of a picture stage (viewer, triage).
import type { Command, When } from './commands.svelte';
import { keyLabel } from './keyLabel';
import { viewer } from '../components/viewer/state.svelte';

/** `<prefix>.rate.0` to `.5`, and with `nextKeys`, `<prefix>.rateNext.1` to `.5`. */
export function ratingCommands(o: {
  prefix: string;
  when: When;
  priority?: number;
  group?: string;
  hidden?: boolean;
  keys: (n: number) => string[];
  nextKeys?: (n: number) => string[];
  run: (n: number, next: boolean) => unknown;
}): Command[] {
  const base = { group: o.group ?? 'Rating', priority: o.priority, when: o.when };
  const family = `Rate 1 to 5 stars (${keyLabel(o.keys(0)[0])} clears)`;
  return [0, 1, 2, 3, 4, 5].flatMap((n): Command[] => {
    const title = n === 0 ? 'Clear rating' : `Rate ${n} ${n === 1 ? 'star' : 'stars'}`;
    const cmds: Command[] = [
      {
        ...base,
        id: `${o.prefix}.rate.${n}`,
        title,
        keys: o.keys(n),
        hidden: o.hidden,
        family,
        run: () => o.run(n, false),
      },
    ];
    if (n > 0 && o.nextKeys)
      cmds.push({
        ...base,
        id: `${o.prefix}.rateNext.${n}`,
        title: `${title} and go to next`,
        keys: o.nextKeys(n),
        hidden: true,
        family: 'Rate and go to the next item',
        run: () => o.run(n, true),
      });
    return cmds;
  });
}

/** Zoom keys for the picture stages on screen. `hidden` keeps zoom in and out out of the palette. */
export function stageCommands(o: {
  prefix: string;
  when: When;
  priority: number;
  group: string;
  hidden?: boolean;
}): Command[] {
  const base = { group: o.group, priority: o.priority, when: o.when };
  const each = (fn: Parameters<typeof viewer.eachStage>[0]) => () => viewer.eachStage(fn);
  return [
    {
      ...base,
      id: `${o.prefix}.zoomIn`,
      title: 'Zoom in',
      keys: ['Ctrl+=', 'Ctrl++', 'Ctrl+Shift++'],
      repeat: true,
      hidden: o.hidden,
      run: each((s) => s.zoomBy(1.25)),
    },
    {
      ...base,
      id: `${o.prefix}.zoomOut`,
      title: 'Zoom out',
      keys: ['Ctrl+-'],
      repeat: true,
      hidden: o.hidden,
      run: each((s) => s.zoomBy(0.8)),
    },
    {
      ...base,
      id: `${o.prefix}.actual`,
      title: 'Actual size (100%)',
      keys: ['Ctrl+0'],
      run: each((s) => s.actual()),
    },
    {
      ...base,
      id: `${o.prefix}.fit`,
      title: 'Fit to window',
      keys: ['Ctrl+9'],
      run: each((s) => s.fit()),
    },
  ];
}
