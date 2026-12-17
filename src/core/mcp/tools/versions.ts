// Version groups for agents: copies of one artwork (other sizes, crops, photos) linked across
// folders. Finding them, linking, unlinking, the best version. Nothing here trashes anything.
import { z } from 'zod';
import type {
  Item,
  JobProgress,
  VersionGroupInfo,
  VersionScanResult,
  VersionSuggestion,
} from '../../../shared/types';
import type { Change } from '../changes';
import { UserError } from '../errors';
import { FolderIndex } from '../folders';
import { jobOut } from '../format';
import {
  ADDITIVE_RULE,
  type Call,
  openLibrary,
  plural,
  type Tool,
  TWO_STEP,
  uniq,
  writableLibrary,
} from '../kit';
import { itemId, library, page, planFields, planIdField } from '../schemas';
import { fetchItems, fromMutation, getItemsInOrder, runWrite } from '../write';
import { WAIT_MS, waitForJob } from './jobs';

const GROUPS_SHOWN = 25;

/** One version as an agent sees it: enough to judge it without another call. */
function versionOut(item: Item, folders: FolderIndex) {
  return {
    id: item.id,
    name: item.name,
    ext: item.ext,
    width: item.width,
    height: item.height,
    size: item.size,
    folders: item.folders.map((id) => folders.get(id)?.path ?? id),
    ...(item.isDeleted ? { in_trash: true } : {}),
  };
}

async function groupOut(call: Call, g: VersionGroupInfo, folders: FolderIndex) {
  const { items } = await getItemsInOrder(call.api, g.itemIds);
  return {
    version_group_id: g.id,
    best_id: g.bestId,
    versions: items.map((i) => ({ ...versionOut(i, folders), is_best: i.id === g.bestId })),
    ...(g.trashedIds.length ? { in_trash: g.trashedIds } : {}),
  };
}

const matchOut = (reason: 'fingerprint' | 'picture', score: number) =>
  reason === 'fingerprint'
    ? { reason: 'same picture (fingerprint)', distance: score, confidence: 'high' }
    : { reason: 'looks alike (picture search)', similarity: score, confidence: 'check' };

async function suggestionsOut(
  call: Call,
  list: VersionSuggestion[],
  folders: FolderIndex,
): Promise<Record<string, unknown>[]> {
  const { items } = await getItemsInOrder(call.api, uniq(list.flatMap((x) => x.itemIds)));
  const byId = new Map(items.map((i) => [i.id, i]));
  return list.map((x) => ({
    confidence: x.confidence,
    items: x.itemIds.flatMap((id) => {
      const i = byId.get(id);
      return i ? [{ ...versionOut(i, folders), version_group_id: i.versionGroup?.id ?? null }] : [];
    }),
    links: x.links.map((l) => ({ a: l.a, b: l.b, ...matchOut(l.reason, l.score) })),
    ...(x.joins.length ? { joins_version_groups: x.joins } : {}),
  }));
}

/** job_status's answer for a version scan (jobs.ts hands version jobs here). */
export async function versionJobOut(
  call: Call,
  job: JobProgress,
  folders: FolderIndex,
  offset: number,
  limit: number,
): Promise<Record<string, unknown>> {
  const r = job.result as VersionScanResult | undefined;
  const all = r?.suggestions ?? [];
  const shown = await suggestionsOut(call, all.slice(offset, offset + limit), folders);
  const notes: string[] = [];
  if (r && !r.pictureSearch)
    notes.push(
      'Picture search is off, so only copies of the same picture were looked for (no crops or other photos). The user can turn it on in Settings.',
    );
  else if (r?.picturesNotRead)
    notes.push(
      `Picture search hasn't read ${r.picturesNotRead} pictures yet, so those were compared by fingerprint only.`,
    );
  return {
    ...jobOut(job),
    total_suggestions: all.length,
    offset,
    returned: shown.length,
    suggestions: shown,
    ...(notes.length ? { notes } : {}),
    hint: all.length
      ? 'high: the same picture. check: looks alike, so look first (get_thumbnail). link_versions links them (from_job: every high one at once); reject_versions stops a pair coming back.'
      : 'No versions found.',
  };
}

/** What linking `sets` would change, worked out from the groups as they are (the app's own rule:
 *  the biggest group the items are in keeps its id). */
async function linkChanges(call: Call, sets: string[][], bestId?: string) {
  const ids = uniq(sets.flat());
  const items = new Map((await fetchItems(call.api, ids)).map((i) => [i.id, i]));
  const groups = new Map<string, VersionGroupInfo>();
  const groupOf = new Map<string, string>();
  for (const id of ids) {
    if (groupOf.has(id)) continue;
    const g = await call.api.getVersionGroup(id);
    if (!g) continue;
    groups.set(g.id, g);
    for (const m of [...g.itemIds, ...g.trashedIds]) groupOf.set(m, g.id);
  }
  const changes: Change[] = [];
  for (const set of sets) {
    const touched = uniq(set.flatMap((id) => groupOf.get(id) ?? [])).flatMap(
      (gid) => groups.get(gid) ?? [],
    );
    const size = (g: VersionGroupInfo) => g.itemIds.length + g.trashedIds.length;
    touched.sort((a, b) => size(b) - size(a) || (a.id < b.id ? -1 : 1));
    const target = touched[0]?.id ?? 'a new group';
    const moving = uniq([...set, ...touched.slice(1).flatMap((g) => g.itemIds)]);
    for (const id of moving) {
      const before = groupOf.get(id) ?? null;
      if (before === target) continue;
      changes.push({
        id,
        name: items.get(id)?.name ?? id,
        field: 'version_group',
        before,
        after: target,
      });
      groupOf.set(id, target);
    }
    if (bestId && touched[0]?.bestId !== bestId)
      changes.push({
        id: bestId,
        name: items.get(bestId)?.name ?? bestId,
        field: 'best_version',
        before: false,
        after: true,
      });
  }
  return { changes, count: uniq(changes.map((c) => c.id)).length };
}

/** The suggestions of a finished version scan that are safe to link all at once. */
async function sureSets(call: Call, jobId: string): Promise<string[][]> {
  const job = (await call.api.listJobs()).find((j) => j.jobId === jobId);
  if (!job || job.kind !== 'versions' || job.state !== 'done')
    throw new UserError('That is not a finished suggest_versions job. Run suggest_versions again.');
  const sets = ((job.result as VersionScanResult).suggestions ?? []).filter((x) => x.sure);
  if (!sets.length) throw new UserError('That scan found no same-picture versions to link.');
  return sets.map((x) => x.itemIds);
}

export function registerVersionTools(tool: Tool): void {
  tool(
    'find_versions',
    {
      title: 'Find versions',
      description:
        "An item's version group, and items that may be versions of it: the same picture (fingerprint) or a look-alike (picture search). Their folders can tell who made an unknown picture. Versions are copies of one artwork (sizes, crops, photos), each in its own folders.",
      input: z.strictObject({ library, id: itemId }),
      kind: 'read',
    },
    async ({ id }, call) => {
      const state = await openLibrary(call);
      const folders = new FolderIndex(state.folders);
      const m = await call.api.findVersions(id);
      const { items } = await getItemsInOrder(call.api, [id, ...m.candidates.map((c) => c.id)]);
      const byId = new Map(items.map((i) => [i.id, i]));
      const notes: string[] = [];
      if (!m.pictureSearch)
        notes.push(
          'Picture search is off, so only copies of the same picture were looked for. The user can turn it on in Settings.',
        );
      else if (m.picturesNotRead)
        notes.push(`Picture search hasn't read ${m.picturesNotRead} pictures yet.`);
      if (m.notFingerprinted)
        notes.push(
          `${m.notFingerprinted} pictures have no fingerprint yet; suggest_versions makes them (once).`,
        );
      return {
        item: { id, name: byId.get(id)?.name ?? id },
        version_group: m.group ? await groupOut(call, m.group, folders) : null,
        candidates: m.candidates.flatMap((c) => {
          const i = byId.get(c.id);
          return i
            ? [
                {
                  ...versionOut(i, folders),
                  ...matchOut(c.reason, c.score),
                  version_group_id: c.groupId,
                },
              ]
            : [];
        }),
        ...(notes.length ? { notes } : {}),
      };
    },
  );

  tool(
    'suggest_versions',
    {
      title: 'Suggest versions',
      description:
        "Suggest version groups over the library, or for one folder's items. Changes nothing. Waits up to 60 s, else gives a job_id for job_status.",
      input: z.strictObject({
        library,
        folder: z.string().optional(),
        ...page,
      }),
      kind: 'read',
    },
    async ({ folder, offset, limit }, call) => {
      const state = await openLibrary(call);
      const folders = new FolderIndex(state.folders);
      const scope = folder
        ? ({ kind: 'folder', id: folders.resolve(folder).id, includeSubfolders: true } as const)
        : undefined;
      const { jobId } = await call.api.suggestVersions({ scope });
      const job = await waitForJob(call.api, jobId, WAIT_MS.dupes);
      if (!job) return { job_id: jobId, state: 'unknown' };
      if (job.state === 'running')
        return {
          ...jobOut(job),
          hint: 'Still running. Call job_status with this job_id in a few seconds.',
        };
      if (job.state === 'failed')
        throw new UserError(`The version scan failed: ${job.error ?? 'no reason given'}.`);
      return versionJobOut(call, job, folders, offset ?? 0, limit ?? GROUPS_SHOWN);
    },
  );

  tool(
    'list_version_groups',
    {
      title: 'List version groups',
      description: 'Version groups, with their versions and the best of each.',
      input: z.strictObject({
        library,
        folder: z.string().optional(),
        ...page,
      }),
      kind: 'read',
    },
    async ({ folder, offset, limit }, call) => {
      const state = await openLibrary(call);
      const folders = new FolderIndex(state.folders);
      let groups = await call.api.listVersionGroups();
      if (folder) {
        const inside = new Set(folders.subtreeIds(folders.resolve(folder).id));
        const items = new Map(
          (await getItemsInOrder(call.api, uniq(groups.flatMap((g) => g.itemIds)))).items.map(
            (i) => [i.id, i],
          ),
        );
        groups = groups.filter((g) =>
          g.itemIds.some((id) => items.get(id)?.folders.some((f) => inside.has(f))),
        );
      }
      const from = offset ?? 0;
      const shown = groups.slice(from, from + (limit ?? GROUPS_SHOWN));
      return {
        total: groups.length,
        offset: from,
        returned: shown.length,
        groups: await Promise.all(shown.map((g) => groupOut(call, g, folders))),
      };
    },
  );

  tool(
    'link_versions',
    {
      title: 'Link versions',
      description:
        "Link items as versions (their groups merge; nothing is trashed): item_ids, sets for several groups, or from_job for a suggest_versions job's high suggestions. One undoable change." +
        ADDITIVE_RULE,
      input: z.strictObject({
        library,
        item_ids: z.array(itemId).min(2).max(200).optional(),
        sets: z.array(z.array(itemId).min(2).max(200)).min(1).max(100).optional(),
        from_job: z.string().min(1).optional(),
        best_id: itemId.optional().describe('With item_ids (default: most pixels).'),
        ...planFields,
      }),
      kind: 'additive',
    },
    async ({ item_ids, sets, from_job, best_id, dry_run, plan_id }, call) => {
      if ([item_ids, sets, from_job].filter((x) => x !== undefined).length !== 1)
        throw new UserError('Give one of item_ids, sets or from_job.');
      if (best_id && !item_ids?.includes(best_id))
        throw new UserError('best_id must be one of item_ids.');
      const lib = await writableLibrary(call);
      const all = from_job ? await sureSets(call, from_job) : (sets ?? [item_ids!]);
      return runWrite(
        call,
        lib,
        {
          tool: 'link_versions',
          args: { sets: all, best_id },
          kind: 'additive',
          plan: { dry_run, plan_id },
        },
        async () => {
          const { changes, count } = await linkChanges(call, all, best_id);
          return {
            summary: `Link ${plural(uniq(all.flat()).length, 'item')} as versions`,
            changes,
            itemCount: count,
            activity: `Linking ${plural(count, 'version')}`,
            emptyNote: 'Those items are already linked as versions.',
            apply: async () => {
              const r = await call.api.linkVersions(all, best_id ? { bestId: best_id } : undefined);
              const g = item_ids ? await call.api.getVersionGroup(item_ids[0]!) : null;
              return fromMutation(r, g ? { version_group_id: g.id } : undefined);
            },
          };
        },
      );
    },
  );

  tool(
    'unlink_versions',
    {
      title: 'Unlink versions',
      description:
        'Unlink items from their version groups, or end one with version_group_id. Nothing is trashed.' +
        TWO_STEP,
      input: z.strictObject({
        library,
        item_ids: z.array(itemId).min(1).max(200).optional(),
        version_group_id: z.string().min(1).max(64).optional(),
        ...planIdField,
      }),
      kind: 'changing',
    },
    async ({ item_ids, version_group_id, plan_id }, call) => {
      if (!item_ids === !version_group_id)
        throw new UserError('Give item_ids or version_group_id, not both.');
      const lib = await writableLibrary(call);
      return runWrite(
        call,
        lib,
        {
          tool: 'unlink_versions',
          args: { item_ids, version_group_id },
          kind: 'changing',
          plan: { plan_id },
        },
        async () => {
          let ids = item_ids ?? [];
          if (version_group_id) {
            const g = (await call.api.listVersionGroups()).find((x) => x.id === version_group_id);
            if (!g)
              throw new UserError('No version group with that id. list_version_groups shows them.');
            ids = [...g.itemIds, ...g.trashedIds];
          }
          const items = await fetchItems(call.api, uniq(ids));
          const changes: Change[] = items.flatMap((i) =>
            i.versionGroup
              ? [
                  {
                    id: i.id,
                    name: i.name,
                    field: 'version_group',
                    before: i.versionGroup.id,
                    after: null,
                  },
                ]
              : [],
          );
          return {
            summary: `Unlink ${plural(changes.length, 'item')} from their versions (nothing is trashed)`,
            changes,
            itemCount: changes.length,
            activity: `Unlinking ${plural(changes.length, 'version')}`,
            emptyNote: 'None of those items are linked as versions.',
            apply: async () =>
              fromMutation(
                await (version_group_id
                  ? call.api.dissolveVersionGroup(version_group_id)
                  : call.api.unlinkVersions(changes.map((c) => c.id))),
              ),
          };
        },
      );
    },
  );

  tool(
    'set_best_version',
    {
      title: 'Set best version',
      description: 'Mark the version the user prefers (a smaller copy can have better color).',
      input: z.strictObject({ library, id: itemId, ...planFields }),
      kind: 'additive',
    },
    async ({ id, dry_run, plan_id }, call) => {
      const lib = await writableLibrary(call);
      return runWrite(
        call,
        lib,
        { tool: 'set_best_version', args: { id }, kind: 'additive', plan: { dry_run, plan_id } },
        async () => {
          const [item] = await fetchItems(call.api, [id]);
          if (!item!.versionGroup) throw new UserError('That item is not linked to any versions.');
          const changes: Change[] = item!.versionGroup.isBest
            ? []
            : [{ id, name: item!.name, field: 'best_version', before: false, after: true }];
          return {
            summary: `Make ${item!.name} the best version`,
            changes,
            itemCount: changes.length,
            activity: 'Setting the best version',
            emptyNote: 'It is the best version already.',
            apply: async () => fromMutation(await call.api.setBestVersion(id)),
          };
        },
      );
    },
  );

  tool(
    'reject_versions',
    {
      title: 'Reject versions',
      description: 'These items are not versions of each other: suggestions stop pairing them.',
      input: z.strictObject({ library, item_ids: z.array(itemId).min(2).max(20), ...planFields }),
      kind: 'additive',
    },
    async ({ item_ids, dry_run, plan_id }, call) => {
      const lib = await writableLibrary(call);
      const ids = uniq(item_ids);
      return runWrite(
        call,
        lib,
        {
          tool: 'reject_versions',
          args: { item_ids: ids },
          kind: 'additive',
          plan: { dry_run, plan_id },
        },
        async () => {
          const items = await fetchItems(call.api, ids);
          const changes: Change[] = items.map((i) => ({
            id: i.id,
            name: i.name,
            field: 'not_versions_of',
            before: null,
            after: ids.filter((x) => x !== i.id),
          }));
          return {
            summary: `Mark ${plural(ids.length, 'item')} as not versions of each other`,
            changes,
            itemCount: ids.length,
            activity: 'Rejecting versions',
            apply: async () => fromMutation(await call.api.rejectVersions(ids)),
          };
        },
      );
    },
  );
}
