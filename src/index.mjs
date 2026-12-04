import { BaseOperationError, CONTRACT_VERSION, createBaseEngine } from '@agentic-base/views-react';
import { openSqliteStore } from './sqlite.mjs';

export function openDatabase({ filename, authorize, limits } = {}) {
  if (typeof authorize !== 'function') {
    throw new TypeError('Supply a policy for authenticated principals before opening the database');
  }

  const store = openSqliteStore(filename);
  try {
    const engine = createBaseEngine({
      authorize,
      limits,
      adapter: {
        load(id) {
          try {
            return store.load(id);
          } catch {
            throw new BaseOperationError('STORAGE_FAILURE', 'The database could not read the base');
          }
        },
        commit(id, operation) {
          const result = store.commit(id, operation);
          if (!result.committed) {
            throw new BaseOperationError('CONFLICT', 'The base changed before this write committed', {
              expectedRevision: operation.expectedRevision, actualRevision: result.actualRevision,
            });
          }
        },
      },
    });

    return Object.freeze({
      contractVersion: CONTRACT_VERSION,
      limits: engine.limits,
      execute(principalId, request) {
        // The host supplies its authenticated identity separately from the request body.
        if (request === null || typeof request !== 'object' || Array.isArray(request)
          || Object.hasOwn(request, 'actorId')) {
          return Promise.resolve({
            ok: false, contractVersion: CONTRACT_VERSION,
            error: { code: 'INVALID_REQUEST', message: 'Supply the actor through the authenticated host' },
          });
        }
        return engine.execute({ ...request, actorId: principalId });
      },
      close: store.close,
    });
  } catch (error) {
    store.close();
    throw error;
  }
}

export function createProviderChecks(gateway) {
  if (typeof gateway?.callTool !== 'function') {
    throw new TypeError('Supply a bound Agentic Gateway client');
  }

  return Object.freeze({
    whoami(options) {
      return gateway.callTool({ tool: 'whoami' }, options);
    },
    listTables(projectRef, args = {}, options) {
      return gateway.callTool({ provider: 'supabase', projectRef, tool: 'list_tables', arguments: args }, options);
    },
    listExtensions(projectRef, options) {
      return gateway.callTool({ provider: 'supabase', projectRef, tool: 'list_extensions' }, options);
    },
    listMigrations(projectRef, options) {
      return gateway.callTool({ provider: 'supabase', projectRef, tool: 'list_migrations' }, options);
    },
  });
}
