-- Tipo de equipamento de vídeo (DVR, NVR ou conjunto de câmeras IP).
-- Câmeras IP são cadastradas nesta mesma ficha e tratadas como NVR no sistema.
SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE client_dvrs ADD COLUMN equipmentType VARCHAR(20) NOT NULL DEFAULT ''dvr'' AFTER clientId',
    'SELECT 1'
  )
  FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'client_dvrs' AND column_name = 'equipmentType'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- Criptografia informada no cadastro do DVR, NVR ou conjunto de câmeras IP.
SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE client_dvrs ADD COLUMN encryption VARCHAR(100) AFTER firmwareVersion',
    'SELECT 1'
  )
  FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'client_dvrs' AND column_name = 'encryption'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- Credenciais da câmera RTSP, com senha cifrada em AES-256-GCM.
SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE cameras ADD COLUMN username VARCHAR(128) NOT NULL DEFAULT ''admin'' AFTER model',
    'SELECT 1'
  )
  FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'cameras' AND column_name = 'username'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE cameras ADD COLUMN encryptedPassword TEXT AFTER username',
    'SELECT 1'
  )
  FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'cameras' AND column_name = 'encryptedPassword'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- Versão do firmware e data de referência da versão da câmera.
SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE cameras ADD COLUMN firmwareVersion VARCHAR(100) AFTER encryptedPassword',
    'SELECT 1'
  )
  FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'cameras' AND column_name = 'firmwareVersion'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE cameras ADD COLUMN firmwareVersionDate VARCHAR(10) AFTER firmwareVersion',
    'SELECT 1'
  )
  FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'cameras' AND column_name = 'firmwareVersionDate'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
