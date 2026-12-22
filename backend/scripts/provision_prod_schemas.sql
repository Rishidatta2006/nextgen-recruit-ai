-- ════════════════════════════════════════════════════════════════════════════
-- NextGenRecruit — Production Two-Schema & Least-Privilege Account Template
-- ════════════════════════════════════════════════════════════════════════════
-- DO NOT EXECUTE AUTOMATICALLY OR WITH PLACEHOLDER PASSWORDS.
--
-- Purpose:
--   Explicit, operator-reviewed SQL template for provisioning ONE MySQL 8
--   instance with TWO logical schemas (`hiringdatabase` and `examdatabase`)
--   and separating:
--     1. Runtime application account (`nextgen_app`): DML-only (`SELECT, INSERT,
--        UPDATE, DELETE`) — NEVER grants DDL (`CREATE`, `ALTER`, `DROP`).
--     2. Temporary schema-owner/migration account (`nextgen_migrate`): used
--        ONLY during reviewed schema creation / migrations, then dropped or
--        locked when complete.
--
-- Host scoping:
--   - For Docker Compose (`docker-compose.prod.yml`), restrict accounts to the
--     internal Compose subnet `'nextgen_app'@'172.28.0.%'` (or exact container
--     host if known). Never use `'%'` unless network firewall rules require it.
--   - Note: `backend/scripts/init_db.py` blocks execution when
--     ENVIRONMENT=production. Generate and review DDL in an isolated staging
--     environment first, apply using `nextgen_migrate`, verify `GET /ready`,
--     and drop `nextgen_migrate`.
-- ════════════════════════════════════════════════════════════════════════════

-- 1. Create logical schemas (UTF-8mb4)
CREATE DATABASE IF NOT EXISTS `hiringdatabase`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

CREATE DATABASE IF NOT EXISTS `examdatabase`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

-- 2. Create least-privilege DML-only runtime account
--    Replace <STRONG_APP_PASSWORD> and host pattern before executing.
CREATE USER IF NOT EXISTS 'nextgen_app'@'172.28.0.%'
  IDENTIFIED BY '<STRONG_APP_PASSWORD>';

GRANT SELECT, INSERT, UPDATE, DELETE ON `hiringdatabase`.* TO 'nextgen_app'@'172.28.0.%';
GRANT SELECT, INSERT, UPDATE, DELETE ON `examdatabase`.*   TO 'nextgen_app'@'172.28.0.%';

-- 3. Temporary migration/provisioning account (DROP after DDL completes)
--    Replace <STRONG_MIGRATE_PASSWORD> before executing; remove afterwards:
--      DROP USER IF EXISTS 'nextgen_migrate'@'172.28.0.%';
--
-- CREATE USER IF NOT EXISTS 'nextgen_migrate'@'172.28.0.%'
--   IDENTIFIED BY '<STRONG_MIGRATE_PASSWORD>';
-- GRANT SELECT, CREATE, ALTER, INDEX, REFERENCES ON `hiringdatabase`.* TO 'nextgen_migrate'@'172.28.0.%';
-- GRANT SELECT, CREATE, ALTER, INDEX, REFERENCES ON `examdatabase`.*   TO 'nextgen_migrate'@'172.28.0.%';

FLUSH PRIVILEGES;

-- 4. Post-provisioning privilege verification:
-- SHOW GRANTS FOR 'nextgen_app'@'172.28.0.%';
