-- Foto do atendente exibida no Avatar do sistema.
-- Compatível com MySQL/MariaDB que não aceitam ADD COLUMN IF NOT EXISTS.
-- Idempotente: pode ser executado mais de uma vez na VPS sem recriar a coluna.
SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE users ADD COLUMN avatarUrl VARCHAR(500) NULL AFTER password',
    'SELECT 1'
  )
  FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'users' AND column_name = 'avatarUrl'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
