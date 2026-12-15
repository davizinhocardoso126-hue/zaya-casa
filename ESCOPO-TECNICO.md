# ZAYA Casa — escopo técnico e arquitetura

## Objetivo e limites desta entrega

O site é o painel web responsivo da ZAYA para configuração da central, gestão de
dispositivos e rotinas. Esta entrega implementa uma interface navegável com dados de
exemplo; não descobre aparelhos reais, conecta a redes Wi-Fi, autentica contas nem
envia comandos a TVs ou outros equipamentos. Essas ações dependem da central ZAYA,
serviços backend, firmware e credenciais oficiais de cada integração.

## Mapa do produto

- **Visão geral:** estado da casa, resumo dos aparelhos, rotinas favoritas e atividade.
- **Dispositivos:** assistente de configuração da central; busca e filtros de catálogo;
  controles e ambientes; detalhes, estado e remoção de aparelhos em uma futura etapa.
- **Rotinas:** gatilho por horário/frase/estado de sensor, editor de ações ordenadas e
  execução manual. Exemplo: “Zaya, hora do filme” reduz luzes e liga a TV.
- **Configurações:** casa e membros, palavra de ativação, sensibilidade, volume, idioma,
  permissões, integrações e privacidade.
- **Habilidades e serviços:** catálogo futuro de serviços (SmartThings, Hue, Tuya,
  Sonoff, Positivo, Spotify, Deezer, YouTube Music e Home Assistant), com autorização
  e estado de conexão por provedor.

## Jornada de configuração

1. Usuário autenticado inicia “Configurar novo dispositivo”.
2. A central entra em modo de pareamento, indicado por QR/código ou botão físico.
3. O app localiza a central por Bluetooth LE (quando suportado) ou conecta à rede
   temporária `ZAYA-Setup`.
4. O usuário seleciona a rede residencial e entrega as credenciais diretamente à
   central por canal local protegido.
5. A central associa-se ao Wi-Fi e comprova conectividade com o serviço ZAYA.
6. Usuário confirma um código de uso único; o backend vincula central, conta e casa.
7. Credenciais temporárias são descartadas e o usuário recebe confirmação/recuperação.

**Restrições do navegador:** uma página web não pode enumerar redes Wi-Fi próximas,
conectar-se à rede do usuário nem fazer uma varredura geral de IPs da LAN. Web Bluetooth
exige ação explícita, HTTPS, navegador/dispositivo compatível e serviço GATT conhecido;
suporte varia por plataforma. Não usar credenciais de Wi-Fi em query strings, analytics,
local storage ou logs. A alternativa robusta é um app móvel ou um fluxo local atendido
pela própria central.

## Arquitetura proposta

```text
Painel web (HTTPS, OAuth/OIDC)
  ├─ API REST: casas, dispositivos, integrações, rotinas e autorizações
  ├─ WebSocket/SSE: estado online, telemetria autorizada e atualizações de execução
  └─ Gateway de integração (backend)
       ├─ Adaptadores por provedor: SmartThings, Hue, Tuya, Home Assistant...
       ├─ Broker MQTT TLS: comandos e eventos das centrais ZAYA
       └─ Serviço de rotinas / política / auditoria
                 │
        Central ZAYA (identidade por dispositivo, firmware assinado)
          ├─ Matter controller / Thread Border Router, quando instalado e suportado
          ├─ Integração LAN autenticada (p.ex. Home Assistant)
          └─ Emissor IR pareado, para aparelhos sem API/IP compatível
```

Separar cada fabricante num adaptador com capabilities explícitas (power, volume,
brightness, color, input, channels, app launch etc.). Só exibir ações que o aparelho e
o provedor realmente suportam. A central deve manter estado desejado e reportado,
comandos idempotentes, confirmação/timeout, reconexão e atualizações assinadas.

## Protocolos e integrações

| Tecnologia | Uso recomendado | Observações |
|---|---|---|
| HTTPS + REST/JSON | Conta, casas, onboarding, catálogo, OAuth, rotinas | OAuth/OIDC; autorização por casa e dispositivo; rate limit e validação. |
| WebSocket seguro ou SSE | Estado ao vivo e progresso de comandos | Autorizado por usuário/casa; não é canal de transporte de credenciais Wi-Fi. |
| MQTT sobre TLS | Telemetria/comandos entre central e backend | Certificado/identidade por central, ACL por tópico, rotação e proteção contra replay. |
| Bluetooth LE / GATT | Provisionamento local opcional | UUIDs/serviços definidos pelo firmware; pairing e canal criptografado; compatibilidade web limitada. |
| Wi-Fi AP temporário | Provisionamento por `ZAYA-Setup` | SSID temporário, credenciais efêmeras, endpoint local autenticado e expiração do modo AP. |
| Matter sobre IP | Comissão e controle interoperável | Requer commissioner/controller, fabric e onboarding por QR/pareamento; não basta uma página web. |
| Thread | Rede mesh de baixo consumo para Matter | Requer rádio e Thread Border Router; não é substituto do backend nem Wi-Fi. |
| IR | TVs e equipamentos sem API | Requer emissor IR compatível, posição/linha de visada e perfil correto; retorno de estado pode não existir. |
| DLNA/SSDP e APIs LAN | Descoberta/controle de aparelhos compatíveis | Apenas via central/gateway na mesma rede; descoberta não garante controle ou autenticação. |
| OAuth de fabricantes | SmartThings, Hue, Tuya e serviços de mídia | Consentimento, escopos mínimos, tokens armazenados cifrados no backend e revogação. |

### TVs

Samsung, LG e TCL/Google TV devem ser habilitadas por adaptadores e capacidades
verificadas, não por promessas universais de IP/ADB. Preferir APIs oficiais e
autorização do usuário (por exemplo, integração SmartThings para dispositivos elegíveis,
integração oficial webOS e integrações autorizadas do ecossistema Google TV). ADB exige
depuração explicitamente habilitada e autorização no televisor; não habilitar nem
contornar controles de acesso automaticamente. DLNA varia por modelo e normalmente não
oferece todos os comandos. Quando não houver API, um hub IR compatível pode enviar
comandos, mas não garante estado, canal ou abertura de apps. HDMI, volume, canal e apps
devem aparecer apenas se suportados.

### Iluminação, eletrodomésticos e mídia

Usar APIs oficiais, Matter ou hub autorizado para Hue, SmartThings, Tuya/Smart Life,
Positivo e Sonoff, conforme modelo/região. Agrupar por cômodo e expor brilho, cor e
temperatura apenas quando disponíveis. Streaming deve usar o fluxo de autorização do
provedor; não armazenar senha de streaming nem extrair sessão do navegador.

## Modelo mínimo de domínio

- `User`, `Home`, `HomeMember(role)`, `Device(id, homeId, provider, capabilities, roomId)`
- `Integration(provider, encryptedTokens, scopes, status, expiresAt)`
- `Routine(trigger, conditions[], actions[], enabled, timezone)`
- `DeviceEvent(deviceId, kind, timestamp, correlationId)` com retenção configurável
- Segredos de provisionamento efêmeros, separados do perfil e eliminados após o pairing.

## API inicial sugerida

- `POST /v1/pairings` — inicia pairing autenticado e retorna desafio/código de curta duração.
- `POST /v1/pairings/{id}/credentials` — endpoint local da central para Wi-Fi; não publicar
  credenciais no endpoint cloud.
- `POST /v1/pairings/{id}/claim` — troca código de uso único pela vinculação à casa.
- `GET /v1/homes/{homeId}/devices` — dispositivos e capabilities autorizadas.
- `POST /v1/homes/{homeId}/integrations/{provider}/authorize` — inicia OAuth do provedor.
- `POST /v1/devices/{deviceId}/commands` — valida capability/permissão, enfileira e retorna
  `commandId`; status chega por WebSocket/SSE ou `GET /v1/commands/{commandId}`.
- `GET/POST/PATCH /v1/homes/{homeId}/routines` — CRUD e validação de rotinas.

## Segurança, privacidade e confiabilidade

- TLS em todo tráfego remoto; OAuth/OIDC com MFA opcional e papéis por casa.
- Tokens externos cifrados em repouso, escopos mínimos, rotação/revogação e trilha de auditoria.
- Identidade distinta por central; MQTT ACL estrita; firmware assinado e atualização segura.
- Proteção contra CSRF, XSS, SSRF, enumeração de dispositivos e abuso de descoberta LAN.
- Confirmação explícita para fechaduras, alarmes e ações de risco; nunca automatizar abertura
  de fechadura apenas com palavra de ativação.
- Consentimento granular para microfone, wake word, telemetria e integrações; retenção mínima.
- UX deve distinguir dispositivo indisponível, comando enviado e comando confirmado.

## Etapas de implementação

1. **Fundação:** autenticação, casas/membros, API e modelo de capabilities.
2. **Provisionamento:** firmware/central, onboarding local, pairing e recuperação.
3. **Hub:** catálogo de integrações e primeiro provedor homologado; eventos em tempo real.
4. **TV e rotinas:** adaptadores homologados, editor de capabilities e execução idempotente.
5. **Voz e lançamento:** wake word no dispositivo, privacidade, acessibilidade, testes de
   compatibilidade e observabilidade.

Critérios de aceite por integração: fluxo autorizado, lista de modelos/regiões testados,
capabilities documentadas, estados de erro/timeout, revogação e teste de regressão.
