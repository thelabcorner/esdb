# ESDB Developer Contract

## Purpose
ESDB is a native C/C++ library providing durable storage and application state for Adobe ExtendScript tooling. It consists of:

- **Runtime**: SQLite lifecycle, transactions, migrations (via PRAGMA user_version), integrity checks, online backup, health snapshots, and controlled native-handle escape hatch.
- **ObjectStore** (optional, durable): IndexedDB-style named stores with canonical typed values (NULL, BOOL, INT32, INT64, DOUBLE, UTF8, BYTES, ARRAY, OBJECT), monotonic revisions, and change polling.
- **Store** (optional, in-memory): Process-lifetime typed state plane shared by callers resolving the same ESDB core; no default disk I/O.
- **ORM compiler** (build-time only): Extracts Drizzle schemas into sealed `esdb.ir/v1`, generates C++11, TypeScript, ES3, and ESABI bridge code, and packages deterministic migrations.
- **ESABI ExternalObject adapter + ES3 facade**: Thin typed bridge for Illustrator ExtendScript with lossless INT64/BYTES, structured codec support (ESON auto-detected when loaded), and pull-based change polling.

All layers share one pinned SQLite 3.53.4 engine. The public build ships plain SQLite; ZIPVFS compression is licensed opt-in only.

Callers use the C API for native products, the C++ RAII facade for convenience, the JSX facade for ExtendScript utilities, or generated ORM repositories for relational work.

## Non-goals
- Not raw SQLite exposure in ExtendScript (SQL text is deliberately separated from values in the typed query escape hatch).
- Not a second runtime engine; the ORM lane is strictly build-time code generation.
- Does not bundle ESON or any structured codec (peer integration only).
- No asynchronous callbacks into JSX; reactive behavior is polling-driven.
- No automatic gap events after prune_changes; consumers track acknowledged revisions themselves.
- ZIPVFS and compressed backends require a separate license and are not enabled in public builds.
- Savepoints and transactions must respect strict parent-before-child lifetime (subscriptions, savepoints, transactions before close).

## Version
0.2.2

## License
MIT (LICENSE)

## Real Build / Test / CLI Commands
**Core**
- `cmake --preset vs2022-x64`
- `cmake --build --preset vs2022-x64-release`
- `ctest --preset vs2022-x64-release`
- `cmake -P tools/fetch-sqlite.cmake` (or `-DESDB_SQLITE_FORCE=ON`)

**ORM / Compiler**
- `node orm/drizzle/src/cli.ts --schema schema.ts --out ir.json [--queries queries.json]`
- `node tools/esdb-schema/bin/esdb-schema.mjs validate|seal|hash|generate|package-migrations ...`
- `npm run check --prefix orm/drizzle`
- `node tests/orm/run.mjs`

**Live validation (Windows)**
- `tools/live-externalobject-probe.ps1 -Launch`
- `tools/live-orm-user-probe.ps1 -Launch`
- `tools/live-orm-user-bench.ps1`

**Export verification**
- `tools/verify-externalobject-exports.ps1 -Dll build/Release/ESDB.dll`

## Public API Surfaces

### C API (include/esdb/*.h)
```c
esdb_open_options_init(&options);           // sets defaults: READWRITE|CREATE|FULLMUTEX, busy=5000ms, foreign_keys=1
esdb_open(path, &options, &db, &error);
esdb_exec(db, sql, &error);
esdb_query(db, sql, params, param_count, callback, user_data, &rows, &changes, &error);
esdb_begin(db, mode, &tx, &error);          // DEFERRED/IMMEDIATE/EXCLUSIVE
esdb_commit(tx, &error);
esdb_rollback(tx, &error);
esdb_transaction_destroy(tx);
esdb_migrate(db, target_version, migrations, count, &error);
esdb_object_store_ensure(db, "settings", &error);
esdb_object_store_put(db, "settings", key, value, &revision, &error);
esdb_store_open(name, &store, &error);
esdb_store_put(store, key, value, &revision, &error);
esdb_store_patch(store, entries, count, &revision, &error);
esdb_native_handle(db);                     // borrowed sqlite3*; valid only while db open
```
Grouped C API:
- Types (`esdb_types.h`): `esdb_abi_version`, `esdb_version`, `esdb_sqlite_version`, `esdb_status_name`, `esdb_phase_name`, `esdb_error_clear`.
- Core (`esdb.h`): `esdb_open_options_init`, `esdb_backend_capabilities_get`, `esdb_open`, `esdb_close`, `esdb_native_handle`, `esdb_exec`, `esdb_query`, `esdb_data_version_get`, `esdb_begin`, `esdb_commit`, `esdb_rollback`, `esdb_transaction_destroy`, `esdb_transaction_active`, `esdb_savepoint_begin`, `esdb_savepoint_release`, `esdb_savepoint_rollback`, `esdb_savepoint_depth`, `esdb_user_version_get`, `esdb_user_version_set`, `esdb_migrate`, `esdb_integrity_check`, `esdb_backup_to`, `esdb_database_health_get`.
- Values (`esdb_value.h`): `esdb_value_create_null`, `esdb_value_create_bool`, `esdb_value_create_int32`, `esdb_value_create_int64`, `esdb_value_create_double`, `esdb_value_create_text`, `esdb_value_create_bytes`, `esdb_value_destroy`, `esdb_value_type_of`, `esdb_value_get_bool`, `esdb_value_get_int32`, `esdb_value_get_int64`, `esdb_value_get_double`, `esdb_value_get_data`.
- Store (`esdb_store.h`): `esdb_store_open`, `esdb_store_close`, `esdb_store_destroy`, `esdb_store_name`, `esdb_store_put`, `esdb_store_patch`, `esdb_store_get`, `esdb_store_delete`, `esdb_store_exists`, `esdb_store_count`, `esdb_store_clear`, `esdb_store_scan`, `esdb_store_revision`, `esdb_store_changes_since`, `esdb_store_retained_floor`, `esdb_store_subscribe`, `esdb_store_subscription_poll`, `esdb_store_subscription_revision`, `esdb_store_subscription_destroy`.
- ObjectStore (`esdb_object_store.h`): `esdb_object_store_ensure`, `esdb_object_store_put`, `esdb_object_store_get`, `esdb_object_store_delete`, `esdb_object_store_exists`, `esdb_object_store_count`, `esdb_object_store_scan`, `esdb_object_store_revision`, `esdb_object_store_changes_since`, `esdb_object_store_prune_changes`, `esdb_object_subscribe`, `esdb_object_subscription_poll`, `esdb_object_subscription_revision`, `esdb_object_subscription_destroy`.

All functions return `esdb_status` and fill `esdb_error` when provided.

### C++ RAII Facade (include/esdb/esdb.hpp)
```cpp
esdb::Database db;
esdb::Error err;
esdb_open_options opts{};
esdb_open_options_init(&opts);
opts.journal_mode = ESDB_JOURNAL_WAL;

if (esdb::Database::open("state.esdb", &opts, db, &err) != ESDB_OK) { /* handle */ }

db.exec("CREATE TABLE ...", &err);
auto tx = esdb::Transaction();
db.begin(ESDB_TRANSACTION_IMMEDIATE, tx, &err);

esdb::Value v;
esdb::Value::utf8("dark", v, &err);
db.object_store_put("settings", "theme", v, nullptr, &err);
```
Move-only, no-throw, status-returning wrappers. Does not expose query/scan/subscribe (use C API or JSX).

### ExternalObject Adapter (Illustrator ExtendScript)
```jsx
#include "esdb.jsx"
ESDB.load("lib:ESDB");                    // or full path to ESDB.dll
var db = ESDB.open(new File("~/state.esdb"));
var settings = db.objectStore("settings").ensure();

settings.set("theme", "dark");
settings.patch({zoom: 1.25, grid: true});
var theme = settings.get("theme");
var rev = settings.revision();            // decimal string for exact 64-bit

var sub = settings.subscribe("theme", function(change) { ... });
sub.poll();

db.close();
ESDB.unload();
```
Typed methods: int64(), bytes(), query(sql, params), transaction(callback). Uses hex transport for paths/keys/values to stay within Adobe string limits. No async callbacks.

### CLI
- `esdb-schema validate <ir.json> [--json]`
- `esdb-schema seal --in <ir> --out <ir>`
- `esdb-schema generate <ir> --out <dir> [--check]`
- `esdb-schema package-migrations <ir> --kit-dir <dir> --kit-version 0.31.11 --out <dir> [--check]`
- `esdb-orm-drizzle --schema schema.ts --out ir.json [--queries queries.json]`

## Formats
- **esdb.ir/v1**: Sealed JSON with tables, columns, queries, integrity hash.
- **Migration manifest**: JSON v2 listing ordered SQL steps, hashes, physical schema snapshot.
- **Wire (JSX)**: `V1:<type>:<hex-payload>` for values; `P1:` / `Q1:` packets for typed SQL.
- **On-disk (ObjectStore)**: `__esdb_meta`, `__esdb_stores`, `__esdb_records`, `__esdb_object_changes`.
- **Physical schema snapshot**: JSON with normalizer version and hash for adoption checks.

## Error Codes
**Runtime**:
`ESDB_OK` (0), `ESDB_ERR_INVALID_ARGUMENT` (1), `ESDB_ERR_OUT_OF_MEMORY` (2), `ESDB_ERR_IO` (3), `ESDB_ERR_SQLITE` (4), `ESDB_ERR_BUSY` (5), `ESDB_ERR_NOT_FOUND` (6), `ESDB_ERR_TYPE_MISMATCH` (7), `ESDB_ERR_BUFFER_TOO_SMALL` (8), `ESDB_ERR_CONSTRAINT` (9), `ESDB_ERR_CORRUPT` (10), `ESDB_ERR_UNSUPPORTED` (11), `ESDB_ERR_INVALID_STATE` (12), `ESDB_ERR_MIGRATION` (13), `ESDB_ERR_INTERNAL` (14), `ESDB_ERR_GAP` (15).

**Phases** (for diagnostics): `ESDB_PHASE_NONE` (0), `ESDB_PHASE_OPEN` (1), `ESDB_PHASE_CONFIGURE` (2), `ESDB_PHASE_EXEC` (3), `ESDB_PHASE_TRANSACTION` (4), `ESDB_PHASE_SAVEPOINT` (5), `ESDB_PHASE_MIGRATION` (6), `ESDB_PHASE_INTEGRITY` (7), `ESDB_PHASE_BACKUP` (8), `ESDB_PHASE_VALUE` (9), `ESDB_PHASE_STORE` (10), `ESDB_PHASE_SUBSCRIPTION` (11), `ESDB_PHASE_HEALTH` (12), `ESDB_PHASE_OBJECT_STORE` (13).

**Adapter**: `ADAPTER_OK` (0), `ADAPTER_BAD_ARGUMENT` (1), `ADAPTER_NO_STAGED_PATH` (2), `ADAPTER_OPEN_FAILED` (3), `ADAPTER_HANDLE_EXHAUSTED` (4), `ADAPTER_INVALID_HANDLE` (5), `ADAPTER_DATABASE_ERROR` (6), `ADAPTER_OUT_OF_MEMORY` (7), `ADAPTER_INTERNAL` (8).

**ORM and schema tools**: IR001-IR040 (39 codes, validation), MIG001-MIG008 (migration packaging), ORM001-ORM013 (10 codes, Drizzle extraction), PHY001-PHY004 (physical schema).

Exit codes: 0 success, 1 semantic/validation failure, 2 usage error.

## Limits
- Revision: 1 … 9223372036854775807
- Store name: 511 bytes, key: 4096 bytes
- ObjectStore name: 255 bytes, key: 4096 bytes
- Patch entries: 1024
- Change/scan limit default: 10000
- Query: SQL ≤1 MiB, parameters ≤1024, rows ≤10000
- Savepoint depth: 64
- Error message: 256 bytes
- Value payload: ≤ SIZE_MAX, UTF-8 validated
- Foreign keys: exactly 0 or 1

Use the C API or JSX facade for typical integration; generated ORM repositories for relational schemas.

### Structured codec shape compatibility

ARRAY and OBJECT writes reject serialization that changes the root type, including boxed primitives and toJSON returning a different shape. This prevents storing unreadable wire records with ESON 1.4.1. The external codec remains optional and is not vendored. Run node tests/eson-codec-unit.mjs with a sibling ESON build (or ESDB_ESON override); the live test requires a built Release adapter and the sibling COMTool runner.
