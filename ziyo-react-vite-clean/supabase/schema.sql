-- Bootstrap a new database with psql, using the same migrations as Supabase CLI.
-- For an existing installation see README.md before applying migrations.
\set ON_ERROR_STOP on
begin;
\ir migrations/20261228000100_baseline.sql
\ir migrations/20261228000200_course_access.sql
\ir migrations/20261228000300_orders.sql
\ir migrations/20261229000100_course_editing_and_admin.sql
\ir migrations/20261229000200_platform_features.sql
\ir migrations/20261229000300_learning_and_orders.sql
\ir migrations/20261229000400_assignments_categories_and_support.sql
commit;
