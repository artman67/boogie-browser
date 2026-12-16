// Input pieces several tools share. Descriptions only where the name alone isn't enough: every
// agent session pays for them in tools/list.
import { z } from 'zod';
import { FOLDER_COLORS, type FolderColor } from '../../shared/types';
import { MAX_ITEMS_PER_APPLY } from './plans';

/** Every tool but list_libraries names its library: the user's open library never decides it. */
export const library = z.string().trim().min(1).max(4000);

export const itemId = z.string().trim().min(1).max(64);

export const itemIds = z
  .array(itemId)
  .min(1)
  .max(
    MAX_ITEMS_PER_APPLY,
    `At most ${MAX_ITEMS_PER_APPLY} item ids per call. Split the job into batches.`,
  );

/**
 * runWrite can answer any write with a plan, so every write tool takes the plan_id that applies
 * it: changing tools spread planIdField (they always plan first), additive ones planFields.
 * dry_run only exists bundled with plan_id, so no tool can hand out a plan it can't apply.
 */
export const planIdField = { plan_id: z.string().optional() };
export const planFields = { dry_run: z.boolean().optional(), ...planIdField };

export const tagList = z.array(z.string().trim().min(1).max(100)).min(1).max(50);

export const folderRef = z
  .string()
  .trim()
  .min(1)
  .max(300)
  .describe('Folder id, full path ("Parent / Child") or unique name.');

export const folderRefs = z.array(folderRef).min(1).max(20);

/** Paging through a list of results. */
export const page = {
  offset: z.number().int().min(0).optional(),
  limit: z.number().int().min(1).max(100).optional().describe('Default 25.'),
};

/** Eagle's eight color names, shared by folders, smart folders and tag groups. */
export const COLORS = Object.keys(FOLDER_COLORS) as [FolderColor, ...FolderColor[]];
export const colorName = z.enum(COLORS);
/** A color, or "none" to clear it. */
export const colorOrNone = z.enum([...COLORS, 'none']);
