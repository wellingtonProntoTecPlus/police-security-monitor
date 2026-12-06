# Envio de relatórios por e-mail

A central envia relatórios em PDF ou CSV por e-mail usando SMTP. O caminho recomendado é preencher os dados em **Configurações → Envio de relatórios por e-mail**, sem editar arquivos no servidor. As variáveis de ambiente continuam valendo como alternativa ou reserva.

## Pela tela Configurações (recomendado)

Entre como administrador, abra **Configurações** e preencha:

| Campo | Exemplo | Observação |
| --- | --- | --- |
| Servidor SMTP | `smtp.gmail.com` | Endereço do provedor. |
| Porta | `587` | Use `465` apenas com conexão segura marcada. |
| Usuário | `wscentraldemonitoramento@gmail.com` | Conta que autentica no SMTP. |
| Senha | senha de app | No Gmail, senha de app de 16 caracteres, não a senha normal da conta. |
| Remetente | `Central de Monitoramento <wscentraldemonitoramento@gmail.com>` | Nome e e-mail exibidos ao destinatário. |
| Conexão segura | desmarcada | Marque para SSL direto na porta 465. No Gmail com 587, deixe desmarcada. |

Clique em **Salvar configuração** e depois use **Testar envio** com o seu e-mail. O teste só é liberado depois que a configuração está salva. O selo no topo do card mostra a origem: **Salva no sistema**, **Configurada no servidor** ou **Não configurada**.

A senha é gravada criptografada (AES-256-GCM) no banco e não é exibida novamente. O sistema mostra a dica "Deixe em branco para manter a senha atual" quando já existe uma senha salva. Ao remover a configuração salva, o envio volta a usar as variáveis de ambiente, se estiverem preenchidas.

### Chave de criptografia

A senha salva é protegida por uma chave própria. Ela vem da variável `SMTP_PASSWORD_KEY`; se não existir, o sistema cria o arquivo `.smtp-password.key` na pasta de trabalho do processo (`/opt/police-central`, permissão 600).

- Preserve esse arquivo nos backups da VPS.
- Se a chave for perdida, a senha salva não pode ser recuperada: apague e informe novamente em Configurações.
- A chave não vai para o Git nem para o banco.

## Pelo ambiente da VPS (alternativa)

Se preferir não salvar pelo sistema, mantenha as variáveis no arquivo usado pelo PM2 (por exemplo `/opt/police-central/.env`):

| Variável | Exemplo |
| --- | --- |
| `SMTP_HOST` | `smtp.seudominio.com.br` |
| `SMTP_PORT` | `587` |
| `SMTP_USER` | `relatorios@seudominio.com.br` |
| `SMTP_PASS` | senha ou app password |
| `SMTP_FROM` | `Police Central <relatorios@seudominio.com.br>` |
| `SMTP_SECURE` | `false` (`true` para SSL na 465) |

Depois reinicie e salve o PM2:

```bash
cd /opt/police-central
pm2 restart police-central --update-env
pm2 save
```

Quando existe configuração salva no banco, ela tem prioridade sobre o ambiente. Na primeira vez que você salva pela tela, se o servidor e o usuário forem iguais aos do ambiente e o campo de senha estiver em branco, a senha do ambiente é importada automaticamente para o banco.

## Como testar

1. Abra **Configurações** e preencha os dados SMTP (no Gmail, use senha de app).
2. Clique em **Salvar configuração**.
3. Em **Testar envio**, informe seu e-mail e clique em **Enviar teste**.
4. Abra **Relatórios** pelo menu lateral, escolha a seção desejada e use **Enviar por e-mail** no relatório.

Se algo falhar, a mensagem traduz os erros mais comuns (senha recusada, conexão recusada, tempo esgotado, remetente inválido).

O deploy `bash deploy/update_vps.sh` já instala as dependências, aplica a tabela `system_settings` e compila o sistema antes de reiniciar o PM2.
