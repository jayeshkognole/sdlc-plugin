---
name: db
description: Design the database from spec.md and the mockup - entities, relationships, Postgres types, constraints, indexes, RLS - and produce db/schema.md (Mermaid ERD), the first migration, seed data and schema tests. Use for new apps or when a ticket changes the data model.
---

# Forge db (new-app track, step 3)

> **Scale rule: assume at least 100,000 (1 lakh) users will use this, many at once. Design for that load: indexes for every filter, sort and join, bounded queries, partitioning and retention for growing tables, safe online migrations (no long locks), and connection pooling.**

Sources: `spec.md` (sections 3, 5, 6, 8, 9) and `mockups/ux.html` (fields on screens).

1. Derive entities, attributes, relationships and cardinalities. List assumptions and ask the human about anything ambiguous (one question at a time).
2. Apply the `supabase-postgres-best-practices` skill rules (naming, types, constraints, indexes, foreign keys, RLS, migrations). For deeper modelling use wshobson `database-design` (postgresql-table-design) when installed.
3. Write `db/schema.md`:
   - Mermaid `erDiagram`
   - Table-by-table: columns, types, nullability, defaults, constraints, indexes (with the query each index serves)
   - PII columns, retention and audit notes; RLS policies if Supabase/Postgres RLS is used
4. Write the first migration in the stack's format (e.g. `migrations/0001_init.sql`, `supabase/migrations/<ts>_init.sql`, Prisma, Alembic) plus `db/seed.sql` (or equivalent) with realistic sample data.
5. Write schema tests FIRST and run them red, then make them pass: NOT NULL, unique keys, FK cascades, check constraints, RLS (allowed and denied cases).
6. Ask the human to review and type `APPROVE SCHEMA`. Commit on `forge/spec` as `docs(spec): schema` when agreed.

Files are written at the repo root for now; `/forge:scaffold` moves the migration, seed and schema tests into the server package once the boilerplate exists (`db/schema.md` stays at the root).

Next: `/forge:scaffold`.
