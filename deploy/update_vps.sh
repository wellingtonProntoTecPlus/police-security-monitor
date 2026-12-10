#!/usr/bin/env bash
set -euo pipefail

# Atualização padrão da VPS Police Central.
# Executar como root dentro de /opt/police-central:
#   bash deploy/update_vps.sh

cd "$(dirname "$0")/.."

git pull --ff-only origin main
pnpm install --frozen-lockfile
mysql police_monitor < deploy/upgrade_vps.sql
# Colunas de situação do monitoramento usadas pelo relatório de clientes por parceira.
mysql police_monitor < deploy/upgrade_client_monitoring_status.sql
# Tabela chave-valor das configurações administrativas (SMTP, por exemplo).
mysql police_monitor < deploy/upgrade_smtp_settings.sql
# Foto do atendente exibida no Avatar (usuários já existentes continuam sem foto).
mysql police_monitor < deploy/upgrade_user_avatar.sql
# Coluna isActive das PGMs, já usada pelo schema Drizzle.
mysql police_monitor < deploy/upgrade_alarm_pgms_isactive.sql
# PGM 1 padrão por sistema e unicidade do número da PGM.
mysql police_monitor < deploy/upgrade_alarm_pgms_unique.sql
# Tipo de equipamento de vídeo e credenciais/versão das câmeras RTSP.
mysql police_monitor < deploy/upgrade_camera_equipment_fields.sql
# Logos e demais arquivos enviados ficam fora do Git, nesta pasta persistente.
mkdir -p storage/company-logos storage/user-avatars
pnpm build
pm2 restart police-central
bash deploy/install_keepalive_disconnect_cron.sh

echo "Police Central atualizada e verificação de desconexão ativa."
