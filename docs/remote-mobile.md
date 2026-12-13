# Acesso remoto e app mobile (Android)

O Crucible permite parear um celular Android com a instância que roda no seu computador para consultar histórico, cotas, logs, linhas do tempo, arquivos e previews, além de enviar novos benchmarks ou suítes para rodar no PC e acompanhar tudo em tempo real — tanto no Wi-Fi de casa quanto fora de casa no 5G.

## Arquitetura de conexão

1. **Wi-Fi local / Tailscale (fast-path)**: quando o celular alcança o IP local do PC (ou o IP `100.x.y.z` do Tailscale), o app conecta direto na porta local do controle remoto (`4319` por padrão) via HTTP + SSE autenticado por token de dispositivo.
2. **Relay fora de casa (5G)**: quando o celular sai do Wi-Fi de casa, ele alterna automaticamente para um túnel WebSocket (`wss://`) no Relay configurado. Todo o tráfego entre o celular e o PC passa cifrado ponta a ponta com **AES-256-GCM** usando uma chave única transferida diretamente pelo QR code de pareamento (o servidor de relay nunca tem acesso à chave, aos prompts, códigos, logs ou tokens locais).

## Qualquer usuário pode usar o Relay

Existem três modos configuráveis em **Configurações > Acesso remoto e app mobile**:

- **Só rede local**: funciona no Wi-Fi de casa e via Tailscale, sem precisar de nenhum servidor externo.
- **Relay na Cloudflare (gratuito)**: publica o Worker `cloudflare/relay/` com Durable Object SQLite + WebSocket Hibernation diretamente na **sua própria conta gratuita da Cloudflare** com um clique (requer um token de API da Cloudflare com a permissão `Workers Scripts: Edit`).
- **Relay personalizado**: aponte para qualquer URL rodando o Crucible Relay — seja um Cloudflare Worker compartilhado da sua equipe ou o servidor autônomo em Node incluído no repositório (`node lib/relay-server.js`).

## Como ativar e parear

1. No Crucible do PC, abra **Configurações > Acesso remoto e app mobile**.
2. Ative **Ativar acesso remoto** e escolha um nome para o computador.
3. (Opcional, no Crucible Desktop) Em **Manter computador acordado**, deixe **Sempre com acesso remoto ativo** para impedir o PC de suspender enquanto aguarda comandos do celular. Ao fechar a janela com acesso remoto ativo, o Crucible permanece na bandeja do sistema.
4. Para acesso no 5G, escolha **Relay na Cloudflare** (e clique em **Publicar relay**) ou informe o endereço em **Relay personalizado**.
5. Clique em **Parear celular** para gerar um QR code de uso único (validade de 10 minutos).
6. No app Android do Crucible, toque em **Escanear QR code** (ou cole o código `crucible://pair?d=...`).
7. Para remover um aparelho a qualquer momento, clique em **Revogar** na lista de dispositivos pareados — a sessão no Wi-Fi e no Relay é encerrada na hora.

## Como compilar o app Android

O projeto nativo Android (Kotlin + Jetpack Compose) fica em `mobile/android/`:

```bash
cd mobile/android
./gradlew testDebugUnitTest
./gradlew assembleDebug
```

O APK compilado fica em `mobile/android/app/build/outputs/apk/debug/app-debug.apk` (ou `assembleRelease` para `app-release.apk`). O workflow `.github/workflows/release-android.yml` também compila e publica o APK automaticamente nas Releases do GitHub.
