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

## Save several records and keep views

The host calls these Base operations through the same `database.execute`:

- `record.batch` saves up to 250 creates, updates and deletes in one table as one revision, or none of them. The policy is asked about each change by its own name (`record.create`, `record.update` or `record.delete`) as well as `record.batch`, so a batch cannot do more than the caller may do one record at a time.
- `view.set` and `view.delete` keep named views with their table. Read one with `view.project` and its `viewId`.

A policy that lists allowed operations must add these names before clients can use them. A batch result includes the changes that undo it, and `createRecordHistory` from `@agentic-base/views-react` steps back through several. Base describes the [requests and limits](https://github.com/huijoohwee/agentic-base#save-change-and-undo).

Existing database files work unchanged. An earlier release opens a file that has saved views, ignores them and keeps them.

## Use as a local catalog store

Static JSON remains the simplest published snapshot. A trusted product host that needs structured edits or shared local reads can map catalog rows to an Agentic Base table and use the authenticated database.execute contract above. Keep the SQLite file private to that host; do not place it in browser assets. Every write uses the returned revision, and a conflict requires a reload before retrying.

### Import a reviewed directory

Run `npm run import:directory -- export.geojson <reviewed-output-sha256> /private/new.sqlite` from the trusted local host. Use the digest from the producer's review receipt. The input is a UTF-8 GeoJSON FeatureCollection under 500,000 bytes with attribution (`source`, `licence`, `asOf`, `accessedOn`, optional `sourceUrl`, `licenceUrl`, `inputSha256`, `areaCredit` and `areaLicenceUrl`). Each point needs a unique string ID and text properties `name`, `category`, `area`, `areaId` and `summary`. Keep the export and destination in a private directory on local disk.

A point may include `properties.units`, an array of individual sites. Each needs a unique `id`, a `parentId` equal to the containing point ID, a `name` and a `unit` unique at that point. Include a separate `attribution.units` object with source, licence, dates, both URLs and the reviewed input SHA-256. The importer creates the venues first. It then stores each site in `places` / `units` with its own provenance and one required Base `recordLink` in `parent`. Read the sole ID in `values.parent` to open the venue in `directory`. An incoming link blocks deletion of its venue. A missing or mismatched parent, repeated ID, duplicate unit or missing source fails the entire import.

The command stages a new Base, checks each table's row count and revision, closes SQLite and links the completed file without replacing an existing destination. Venue rows retain their source, licence, dates, coordinates, area reference and dataset digest. The receipt reports the venue count and, when present, the unit table and unit count. The producer owns data rights and field review. The import grants no publication rights. Open the result with a host policy and query `places` / `directory` using `record.list`. Follow `nextOffset` for additional pages.

### Optional transit links

The same input can carry `attribution.transit`, a `transit` member containing stops and ordered routes,
and a nullable `properties.access` for each venue. The importer creates a referenced `stops` table
and a `connections` table with a pair of links per route segment. Read by pattern and sequence.
Model segments allow both directions. Schedule segments retain the supplied direction and contain no departures.
From `units.parent`, follow `directory.station` for the nearest stop and `walkMeters` for the direct
distance. Unlinked venues remain in the directory. The importer checks the source digest format, IDs,
references, bounds and row limits. The reviewed producer owns matching and travel-time calculations.

## Ask questions of local tables with SQL

`agentic-database/table-source` lists, describes, profiles and queries tables for analysis. It never writes to them.

```js
import { openTableSource } from 'agentic-database/table-source';

const tables = openTableSource({ paths: ['/data/tables', '/private/data/shared.sqlite'] });
await tables.list({ search: 'station' });
await tables.describe({ table: 'sg_hawker_centres' });  // meaning, keys, links, sample rows, source and licence
await tables.profile({ table: 'sg_hawker_centres' });   // exact counts, empty values, spread and common values
await tables.query({ sql: 'SELECT planning_area, count(*) FROM sg_hawker_centres GROUP BY 1', maxRows: 50 });
tables.close();
```

A path is one of two things:

- **A folder with a `datapackage.json`** in the [Data Package](https://datapackage.org/) format, such as the one Agentic Data
  writes with `npm run tables`. Each table needs a CSV file and its `sha256:` hash. A file that does not match is refused.
- **An Agentic Database file.** Every base in it is read through Base's `table.list` and `record.list`. Tables are named
  `<base>_<table>`, a single link becomes a foreign key, and a multiple link becomes a JSON list for `json_each`.

Without `paths`, the source reads `AGENTIC_TABLES`, a list separated like `PATH`. Anyone who can call the source can read every
table in it, so name only files the caller may see.

Queries use SQLite's dialect on a copy in memory. A second process runs them and is stopped after ten seconds; set `timeoutMs`
to change that. A result holds at most `maxRows` rows (100 unless you ask for more) and about 40 kB, and `truncated` says when
rows were left out. Each answer names the source, date, licence and caveat of its tables. SQLite has no `median`,
`percentile_cont`, `stddev`, `stddev_pop` or `corr`, so these are added. `information_schema.tables` and
`information_schema.columns` work too, under the schema name `main`. A wrong table or column name, or a search without a match, is
answered with the names that exist. A profile lists the rarest values of a category column, where misspellings show up, and counts
dates after today. A source that is exported again or saved is loaded again at the next call.

Agentic Gateway can offer these four calls as MCP tools; see its `docs/tables.md`.

## Keep private records on this computer

Four files help a local product keep records that belong to one person. Each uses only Node and can be used alone. Shared tables, queries and access policy stay with `openDatabase`.

| Import | Use |
|---|---|
| `agentic-database/private-folder` | `openPrivateFolders('my-product', ['notes'])` creates `~/.agentic/private/my-product/notes`, readable only by this user account. `isLinkedWorktree(checkout)` lets a host keep unfinished code away from real records. |
| `agentic-database/revision-file` | `openRevisionFile(path, { start, parse })` keeps one JSON document, its current revision and up to twenty earlier ones. A write names the revision it changed and is refused if another window saved first. |
| `agentic-database/message-store` | `openMessageStore(path)` keeps the Agentic Gateway message channel's turns, conversations and curator queue in one SQLite file. One process can open it at a time. Deleted text is overwritten in the file. |
| `agentic-database/file-sync-store` | `openFileSyncStore(path)` keeps Agentic Gateway file sync's history and queue in one SQLite file, so a later run knows what changed. Several processes can share it. It holds file names, sizes and hashes, never contents or credentials. Keep it outside the synced folder. |

The product owns what its records mean, how long they stay and the words people see. Errors carry a `code`. A damaged or foreign file is refused and left as it was. Files are not encrypted, and backups copy them.

## Verification and recovery

Run `npm run check` for offline storage checks and `npm run test:integration` for shared writes and a read-only consumer through the exact Base pin. Tests use temporary files and sample data.

Schema version 1 is initialized in one SQLite transaction. Unrelated files and unknown schema versions are refused. For a cold backup, stop all clients, close every connection and copy the database. To recover, open the copy at its own path and verify its expected revision and records before switching the host configuration. Keep the prior executable and database copy together when approving a future migration. The current local adapter writes one snapshot per Base dataset per successful transaction. Benchmark representative workload and review storage/recovery before enabling a live host.

## Preview the Singapore planning areas

With the pinned Base dependency installed in this checkout and the `agentic-geo` clone beside the database repository, run `npm --prefix src/preview run dev`. Open the loopback URL it prints. The preview verifies the pinned Geo pack, shows the shared Base table and fits the Geo map to the selected area. After the table first opens, the browser saves the assets for offline reload. Set `AGENTIC_GEO_ROOT` to select another checkout containing the same Geo commit.
The browser preview uses the same `agentic-design-system` dashboard, map panel, and theme revision as MSME Launch. Keep a sibling Design System checkout containing that revision, or set `AGENTIC_DESIGN_SYSTEM_ROOT` to its path.

## Licence

MIT. See [LICENSE](LICENSE).

## END ADLC

From the canonical checkout, close one admitted lane with the repository's single END command:

```sh
npm run end -- --ref=<lane> --stopped
```

END verifies the exact lane, its GitHub pull request and the required `check`, then follows the existing merge, canonical sync and closeout flow. Closeout removes the clean finished worktree and keeps its branch and history. Deployment remains separate.
