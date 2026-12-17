// One MCP server instance: all the tools, bound to a CoreHost and a client name.
import { McpServer } from '@modelcontextprotocol/server';
import type { CoreHost } from '../service';
import { toolRegistrar } from './kit';
import { registerImportTools } from './tools/imports';
import { registerItemTools } from './tools/items';
import { registerItemWriteTools } from './tools/itemWrites';
import { registerJobTools } from './tools/jobs';
import { registerLibraryTools } from './tools/library';
import { registerOrganizeTools } from './tools/organize';
import { registerPlanTool } from './tools/plans';
import { registerSmartTools } from './tools/smart';
import { registerTagGroupTools } from './tools/tagGroups';
import { registerUndoTool } from './tools/undo';
import { registerVersionTools } from './tools/versions';

/** Shown to every agent that connects. Plain rules first; tool descriptions repeat what matters. */
const SERVER_INSTRUCTIONS = `Boogie Browser edits image libraries in place. Some libraries are shared: other people edit them too, so every write there is visible to them (library_info says whether a library is shared and with whom).
- Start with list_libraries. Every other tool takes \`library\` (a path or name from it) and works on that library directly, whether or not the user has it open in the app; what the user is looking at never changes where you write.
- Read before you write (library_info). Reuse existing tag and folder names (list_tags, list_folders).
- Prefer small batches. Anything that removes or renames things, and any write to more than 50 items, is a two step call: call it once to get the exact change list and a plan_id, check it, then call again with the same arguments plus plan_id. Plans last 15 minutes and cover at most 500 items. Any write also takes dry_run: true, which returns the change list and a plan_id and writes nothing.
- Nothing is ever deleted for good from here. move_to_trash is recoverable. Never try to delete files or empty the trash.
- Every write returns a group_id. undo reverts it. In a shared library, tag group and Quick Access edits may be undone by the other person's app; the write's warning says so.
- Before removing folders, check items_only_here (list_folders) or left_in_no_folder (the dry run). Don't read library files yourself; if a tool can't answer something, tell the user.
- Ids come from the tools (search_items, list_folders). Do not invent them. If a tool says the library is read-only, stop and tell the user.`;

/** `client` is the User-Agent product (lowercased); Pause keys on it (kit.ts McpState.pausedAs). */
export function buildMcpServer(host: CoreHost, clientName = 'Agent', client = ''): McpServer {
  const server = new McpServer(
    { name: 'boogie-browser', version: '0.1.0' },
    { instructions: SERVER_INSTRUCTIONS },
  );
  const tool = toolRegistrar(server, host, clientName, client);
  registerLibraryTools(tool);
  registerItemTools(tool);
  registerItemWriteTools(tool);
  registerOrganizeTools(tool);
  registerTagGroupTools(tool);
  registerSmartTools(tool);
  registerImportTools(tool);
  registerJobTools(tool);
  registerVersionTools(tool);
  registerUndoTool(tool);
  registerPlanTool(tool);
  return server;
}
