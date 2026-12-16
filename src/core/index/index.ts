// SQLite index for one library.
import type { IndexFactory } from '../contracts';
import { openIndex } from './open';

export const indexes: IndexFactory = { open: (ref, opts) => openIndex(ref, opts) };

export { openIndex } from './open';
