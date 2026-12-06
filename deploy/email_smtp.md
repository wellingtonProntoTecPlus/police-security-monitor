# Envio de relatórios por e-mail

A área de Relatórios usa SMTP para anexar o PDF ou o CSV e enviar ao destinatário informado. As credenciais ficam no ambiente do serviço (nunca no banco nem no código).

## Variáveis obrigatórias

| Variável | Exemplo | Observação |
| --- | --- | --- |
| `SMTP_HOST` | `smtp.seudominio.com.br` | Sem esta variável o botão "Enviar por e-mail" fica bloqueado e a tela explica o que falta. |
| `SMTP_PORT` | `587` | Use `465` para SSL direto. |
| `SMTP_USER` | `relatorios@seudominio.com.br` | Usuário de autenticação. |
| `SMTP_PASS` | `senha-do-smtp` | Senha ou app password. |
| `SMTP_FROM` | `Police Central <relatorios@seudominio.com.br>` | Remetente exibido. |
| `SMTP_SECURE` | `false` | `true` para TLS direto na porta 465. |

## Como configurar na VPS

No arquivo de ambiente usado pelo PM2 (por exemplo `/opt/police-central/.env`), acrescente as linhas acima e reinicie:

```bash
cd /opt/police-central
pm2 restart police-central --update-env
pm2 save
```

Se o provedor exigir STARTTLS na porta 587, mantenha `SMTP_SECURE=false`; o Nodemailer negocia o TLS automaticamente. Para Gmail ou Outlook, use uma senha de aplicativo, não a senha da conta.

## Como testar

1. Abra **Relatórios**, escolha uma aba e clique em **Enviar por e-mail**.
2. Se a configuração estiver ausente, o diálogo mostra a mensagem de configuração pendente.
3. Com o SMTP configurado, informe o destinatário e envie; o retorno da API traz o `messageId` e o nome do anexo.

O deploy `bash deploy/update_vps.sh` já executa `pnpm install --frozen-lockfile`, necessário porque o envio usa o pacote `nodemailer`.
