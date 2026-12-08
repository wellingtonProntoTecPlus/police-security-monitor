-- Situação ativa/inativa das PGMs do sistema de alarme.
-- A coluna já é usada pelo schema Drizzle (alarm_pgms.isActive); sem ela, a
-- padronização de textos dos cadastros falha ao ler a tabela.
-- Compatível com MySQL/MariaDB que não aceitam ADD COLUMN IF NOT EXISTS.
-- Idempotente: pode ser executado mais de uma vez na VPS sem recriar a coluna.
SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE alarm_pgms ADD COLUMN isActive TINYINT(1) NOT NULL DEFAULT 1 AFTER type',
    'SELECT 1'
  )
  FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'alarm_pgms' AND column_name = 'isActive'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
