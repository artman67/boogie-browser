// The service: the glue between the UI / HTTP API / MCP and every other core module.
import type { BoogieEventName, BoogieEvents, CoreApi } from '../../shared/api';
import type { Actor, AgentActivity, AppStatus } from '../../shared/types';
import { appPaths, type AppPaths } from '../paths';
import { createKnownStore } from '../libraries/known';
import { createSettingsStore } from '../libraries/settings';
import type { DiscoveryOptions } from '../libraries/discovery';
import type { ShrinkOptions } from '../media';
import {
  createDropboxStatus,
  createEagleMonitor,
  type DropboxStatus,
  type EagleMonitor,
} from '../sync';
import { makeApi, USER } from './api';
import { CoreService } from './host';

/** What the app, the web API and MCP get from the core. */
export interface CoreHost {
  /** Actor = the user ("You"). */
  api: CoreApi;
  /** Same API; every write attributed to `actor` (agents, the browser extension). */
  as(actor: Actor): CoreApi;
  /**
   * For agents: an API bound to the library at `path` (a known one), whatever the window shows.
   * It is opened in the background if needed; call `release()` when done with it.
   */
  forLibrary(path: string, actor: Actor): Promise<{ api: CoreApi; release(): void }>;
  on<K extends BoogieEventName>(event: K, fn: (payload: BoogieEvents[K]) => void): () => void;
  /** For the boogie:// protocol: resolve a file for the CURRENT library (or any open source). */
  resolveFile(
    kind: 'thumb' | 'file' | 'preview',
    libraryId: string,
    itemId: string,
  ): Promise<{ path: string; mime: string } | null>;
  /** Absolute path of an item's original (drag-out, reveal, open-with). */
  originalPath(itemId: string): Promise<string | null>;
  /** A picture shrunk to PNG or JPEG bytes (clipboard, drag icon, agent thumbnails). */
  shrinkImage(path: string, o: ShrinkOptions): Promise<Buffer<ArrayBuffer>>;
  /** The app layer reports which servers it started (shown in AppStatus.ports). */
  setPorts(ports: Partial<AppStatus['ports']>): void;
  /** MCP reports long-running agent work (shown in the status strip, pausable). */
  setAgentActivity(list: AgentActivity[]): void;
  /** Agents (MCP) check this between chunks; the UI's Pause sets it via CoreApi.setAgentPaused. */
  isAgentPaused(name: string): boolean;
  paths: AppPaths;
  close(): Promise<void>;
}

interface CreateCoreHostOptions {
  paths?: AppPaths;
  /** The home first-run discovery looks in (tests point this at a fake one). Default: the real one, read-only. */
  discovery?: DiscoveryOptions;
  /** Tests hand in fakes: the machine running them may have a real Eagle or Dropbox. */
  eagleMonitor?: EagleMonitor;
  dropbox?: DropboxStatus;
}

export { USER };

export async function createCoreHost(opts: CreateCoreHostOptions = {}): Promise<CoreHost> {
  const paths = opts.paths ?? appPaths();
  let svc: CoreService | undefined;
  // Our own Eagle-compatible API answers like Eagle does: the monitor must not take it for Eagle.
  const eagleMonitor =
    opts.eagleMonitor ?? createEagleMonitor({ selfPort: () => svc?.eagleApiPort() ?? null });
  const dropbox = opts.dropbox ?? createDropboxStatus();

  const settings = createSettingsStore(paths.config);
  await settings.load();
  const known = createKnownStore({
    configDir: paths.config,
    home: opts.discovery?.home,
    discovery: opts.discovery,
  });
  const service = (svc = new CoreService(paths, { eagleMonitor, dropbox }, settings, known));
  for (const t of service.missingTools)
    console.warn(`[boogie] ${t.name} is not installed. Not working: ${t.costs}.`);

  return {
    api: makeApi(service, USER),
    as: (actor) => makeApi(service, actor),
    forLibrary: async (path, actor) => {
      const { session, release } = await service.useLibrary(path);
      return { api: makeApi(service, actor, session.ref.id), release };
    },
    on: (event, fn) => service.on(event, fn),
    resolveFile: (kind, libraryId, itemId) => service.resolveFile(kind, libraryId, itemId),
    originalPath: (itemId) => service.originalPath(itemId),
    shrinkImage: (path, o) => service.media().shrink(path, o),
    setPorts: (ports) => service.setPorts(ports),
    setAgentActivity: (list) => service.setAgentActivity(list),
    isAgentPaused: (name) => service.agentPauses.isPaused(name),
    paths,
    close: () => service.close(),
  };
}
