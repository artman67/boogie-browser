// Scopes, filters, keyword grammar, sorts, smart folders and color search over the SQLite index.
import type { QueryEngineFactory } from '../../contracts';
import { SqlQueryEngine } from './engine';

export const queryEngines: QueryEngineFactory = {
  create: (index, urls, filePathOf) => new SqlQueryEngine(index, urls, filePathOf),
};
