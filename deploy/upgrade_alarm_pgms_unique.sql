-- PGM 1 padrão e unicidade do número da PGM por sistema de alarme.
-- Idempotente: pode ser executado mais de uma vez na VPS.

-- Cada sistema pode ter no máximo uma PGM com cada número (1 a 16).
SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE alarm_pgms ADD UNIQUE INDEX alarm_pgms_system_number_unique (alarmSystemId, pgmNumber)',
    'SELECT 1'
  )
  FROM information_schema.statistics
  WHERE table_schema = DATABASE()
    AND table_name = 'alarm_pgms'
    AND index_name = 'alarm_pgms_system_number_unique'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- A PGM 1 é comum a todas as centrais. Cria a saída padrão para os sistemas
-- que ainda não a possuem, mas deixa o botão fora do painel até o cliente
-- ativar "Exibir no painel" no cadastro. Preserva as PGMs já configuradas.
INSERT IGNORE INTO alarm_pgms (alarmSystemId, pgmNumber, name, type, isActive)
SELECT systems.id, 1, 'PGM 1', 'pulse', 0
FROM alarm_systems AS systems
WHERE NOT EXISTS (
  SELECT 1 FROM alarm_pgms AS pgms
  WHERE pgms.alarmSystemId = systems.id AND pgms.pgmNumber = 1
);
