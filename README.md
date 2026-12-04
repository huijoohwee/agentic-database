# agentic-database

A local, single-host database for records shared by trusted product hosts. The runtime uses Node's SQLite and Agentic Base pinned by Git revision for record operations, schemas, filters and revision checks. Base's table can render query results. The SQLite file is the writable source of truth for the datasets admitted by the host.

## Use from a trusted host

Install with Node 22.22+ and `npm ci --omit=peer`. Put the database file in a private directory on the local disk and give all host clients the same absolute filename. Keep the file under the database host's control. Browser clients call that host through the application's authenticated interface.

```js
import { openDatabase } from 'agentic-database';

const database = openDatabase({
  filename: '/private/data/shared.sqlite',
  authorize: ({ actorId, operation, baseId }) =>
    actorId === 'catalog-reader'
    && operation === 'record.list'
    && baseId === 'places',
});

const result = await database.execute(authenticatedPrincipal.id, {
  contractVersion: database.contractVersion,
  operation: 'record.list',
  payload: { baseId: 'places', tableId: 'directory' },
});
```

The host derives `authenticatedPrincipal` from its own verified identity binding. Use one policy for each host process opening the database, and decide access by principal, dataset and operation. A schema owner must authorize base and table changes. Initial writes use the same Base API. Clients use the returned revision for the next write. A conflicting revision returns `CONFLICT` and the client can reload before requesting a new write.

The Singapore planning-area GeoJSON and licence stay under their Geo source owner. If a shared writable POI dataset is approved, link its records to planning areas by Geo feature ID. Listing publication, private notes and product-specific permissions belong to those product owners.

## Check providers through Agentic Gateway

For hosted diagnostics, install `agentic-gateway` at exact Git revision `044452dd82379d8ac97a7dc471162775f200fd9e` in the credential-owning host. Use its `createHostedMcpGateway` factory with that host's account, project and reservation callbacks. Pass the resulting client to the database package independently of SQLite.

```js
import { createProviderChecks } from 'agentic-database';

const checks = createProviderChecks(boundGateway);
const identity = await checks.whoami();
const tables = await checks.listTables(projectRef, { schemas: ['public'] });
```

`whoami()` uses Gateway's Cloudflare default. Every Supabase metadata call takes the exact project reference. `listTables`, `listExtensions` and `listMigrations` go only through Gateway's project-scoped read-only route. Each check returns the native result or failure from a single call. Fresh, verified, one-call $0 reservations are required for hosted checks. The host keeps provider credentials and grant evidence private. Local record operations continue independently through Agentic Base and SQLite.

## Verification and recovery

Run `npm run check` for offline storage checks and `npm run test:integration` for shared writes and a read-only consumer through the exact Base pin. Tests use temporary files and sample data.

Schema version 1 is initialized in one SQLite transaction. Unrelated files and unknown schema versions are refused. For a cold backup, stop all clients, close every connection and copy the database. To recover, open the copy at its own path and verify its expected revision and records before switching the host configuration. Keep the prior executable and database copy together when approving a future migration. The current local adapter writes one snapshot per Base dataset per successful transaction. Benchmark representative workload and review storage/recovery before enabling a live host.

## Preview the Singapore planning areas

With the pinned Base dependency installed in this checkout and the `agentic-geo` clone beside the database repository, run `npm --prefix src/preview run dev`. Open the loopback URL it prints. The preview verifies the pinned Geo pack, shows the shared Base table and fits the Geo map to the selected area. After the table first opens, the browser saves the assets for offline reload. Set `AGENTIC_GEO_ROOT` to select another checkout containing the same Geo commit.
The browser preview uses the same `agentic-design-system` dashboard, map panel, and theme revision as MSME Launch. Keep a sibling Design System checkout containing that revision, or set `AGENTIC_DESIGN_SYSTEM_ROOT` to its path.
