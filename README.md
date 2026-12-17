# HelpJob

Assistente pessoal que lê alertas do Gmail e consulta fontes públicas de vagas, encontra oportunidades com regras simples, registra os resultados no painel e envia links pelo Telegram. O fluxo não precisa de IA.

## Busca direta

O painel consulta, independentemente do Gmail, os murais públicos de Sezzle, Agibank, Inter, EBANX, AB InBev e VTEX pela [API do Greenhouse](https://docs.greenhouse.io/job-board.html) e os anúncios verificados e abertos da comunidade [Backend Brasil](https://github.com/backend-br/vagas) pela API de issues do GitHub. O cron alterna entre as fontes, consultando uma a cada 15 minutos. O botão **Consultar próxima fonte** permite iniciar uma consulta avulsa. **Fontes de busca direta** mostra o resultado mais recente de cada fonte.

Também consulta as APIs públicas dos portais [Jobicy](https://jobicy.com/jobs-rss-feed) e [Himalayas](https://himalayas.app/api) para desenvolvimento e suporte técnico remotos acessíveis do Brasil. As consultas avançam página por página e os links voltam aos portais. Quando o provedor informa expiração ou fechamento, a vaga deixa a lista ativa e o registro de candidatura pode ser mantido no painel.

### LinkedIn, Indeed e InfoJobs sem e-mail

Ative o plano Free do [JSearch](https://www.openwebninja.com/api/jsearch) e configure a chave `JSEARCH_API_KEY` como segredo do Worker. O HelpJob consulta o índice público de empregos para o Brasil e alterna entre buscas de desenvolvimento júnior remoto, desenvolvimento júnior na região de Campinas e Curitiba, e suporte remoto. A busca usa uma janela de sete dias e aproveita links do LinkedIn, Indeed, InfoJobs, Gupy, Sólides e Glassdoor na mesma consulta. A cobertura depende dos anúncios que o provedor indexa.

São quatro consultas por dia. As buscas regionais e a busca geral de desenvolvimento remoto podem ler duas páginas por vez. As outras duas consultas leem uma página cada, totalizando até seis páginas por dia ou 186 em um mês de 31 dias. O botão **Consultar portais agora** usa a consulta do horário vigente se ela estiver programada e ainda disponível. O HelpJob filtra as oportunidades e usa o identificador do portal para evitar repetir avisos, inclusive quando o anúncio já chegou por e-mail. O histórico é privado e não inclui cópias da descrição.

O HelpJob também procura alertas de remetentes conhecidos desses portais mesmo se o marcador não for aplicado. Em **Monitoramento**, o botão **Consultar Gmail agora** permite buscar uma página de alertas. Se o Gmail pedir nova autorização, o painel mostra o aviso. Em **Salvar uma vaga pelo link**, é possível registrar uma vaga manualmente e evitar duplicatas pelo identificador original.

### Fontes adicionais para LinkedIn e InfoJobs

Ative separadamente os planos **Basic** do [Real-Time LinkedIn Data](https://app.openwebninja.com/api/realtime-linkedin-data/pricing) e do [Real-Time Web Search](https://app.openwebninja.com/api/realtime-web-search/pricing). O HelpJob usa o segredo `JSEARCH_API_KEY` da mesma conta OpenWeb Ninja nos dois produtos. A API dedicada pesquisa anúncios do LinkedIn. Para o InfoJobs Brasil, a busca web usa resultados indexados e aceita somente links de vagas individuais do portal ou do Pandapé. A frequência é de uma consulta por fonte a cada oito horas, até 93 consultas por fonte em 31 dias. O botão **Consultar fontes adicionais** usa a consulta do horário vigente. Os resultados passam pelos mesmos filtros e pelo mesmo envio por Telegram, com deduplicação pelo identificador da vaga.

## Usar o painel

A busca aceita cargo, empresa, tecnologia, localidade ou fonte. Combine a busca com os filtros de origem e de candidatura. Em **Gerenciar candidatura**, registre sua inscrição e, se houver, o link de acompanhamento. A seção **Monitoramento** mostra quando o Gmail e as fontes diretas foram consultados.

## Rodar localmente

Requer Node.js 20 ou superior.

```powershell
npm install
Copy-Item .dev.vars.example .dev.vars
npx wrangler d1 migrations apply helpjob --local
npm run dev
```

Defina `PANEL_PASSWORD` em `.dev.vars` com uma senha longa, aleatória e ASCII. Abra http://localhost:8787 e entre com o usuário `helpjob`. Sem credenciais de integração, o painel abre e a consulta não usa contas externas. Os arquivos de segredos e o banco local são ignorados pelo Git.

## Conectar o Gmail

1. Crie o marcador `HelpJob` no Gmail. Aplique-o aos alertas dos últimos 15 dias e crie filtros para os remetentes reais dos seus alertas de LinkedIn, Indeed e InfoJobs. Você pode mudar o nome em `GMAIL_LABEL` no arquivo de configuração.
2. Ative a [Gmail API](https://console.cloud.google.com/apis/library/gmail.googleapis.com) em um projeto seu. Configure o consentimento OAuth e crie um cliente OAuth do tipo aplicativo da Web. Para fazer a autorização no [OAuth Playground](https://developers.google.com/oauthplayground/), cadastre `https://developers.google.com/oauthplayground` como URI de redirecionamento.
3. No Playground, ative a opção de usar suas próprias credenciais OAuth, solicite somente `https://www.googleapis.com/auth/gmail.readonly` e troque o código por tokens. Guarde o refresh token, o ID e o segredo do cliente em variáveis privadas. Informe também `GMAIL_ACCOUNT` com o endereço da conta autorizada.
4. O escopo permite leitura da caixa, mas o aplicativo consulta somente o marcador configurado e confere se a conta autorizada é a esperada. [O Google informa](https://developers.google.com/identity/protocols/oauth2#expiration) que o refresh token de um aplicativo externo no estado **Testing** expira em sete dias para esse escopo. Se isso acontecer, emita outro token. Para operação contínua, consulte as [condições de publicação e verificação](https://developers.google.com/identity/protocols/oauth2/production-readiness/overview) aplicáveis ao seu projeto.

A busca inicial usa uma janela de 15 dias. Cada execução processa uma página de até oito alertas e retoma pela próxima página. Depois de percorrer a janela, volta ao início para localizar novos e-mails. Não armazena corpos de e-mails. Consolida pelo ID da vaga dentro de cada portal. O mesmo anúncio republicado em portais diferentes pode aparecer mais de uma vez.

## Conectar o Telegram

Crie um bot no `@BotFather` e envie `/start` ao novo bot pelo seu chat privado. Obtenha o ID numérico desse chat pelo método oficial [getUpdates](https://core.telegram.org/bots/api#getupdates), consultando a API a partir do seu ambiente privado. Configure `TELEGRAM_BOT_TOKEN` e `TELEGRAM_CHAT_ID`. A cada execução, o bot envia até quatro avisos. Quando o Telegram pode ter recebido uma mensagem antes de uma falha de rede, a entrega fica sem confirmação e não é repetida automaticamente.

## Hospedar com o computador desligado

O projeto usa [Workers Free](https://developers.cloudflare.com/workers/platform/limits/) e [D1](https://developers.cloudflare.com/d1/platform/pricing/). O Gmail e a busca direta têm cron próprio a cada 15 minutos. O plano gratuito tem limites de CPU e subconsultas por execução, então as consultas rodam em lotes.

```powershell
npx wrangler login
npx wrangler d1 create helpjob
# Copie o database_id impresso para wrangler.toml.
npx wrangler d1 migrations apply helpjob --remote
npm run deploy
```

Cadastre as variáveis privadas no painel do Worker em **Settings → Variables and Secrets**, ou use `npx wrangler secret put NOME_DA_VARIAVEL` para cada segredo. Consulte `.dev.vars.example` para os nomes. O cron passa a consultar o Gmail quando as credenciais forem configuradas. Use a URL HTTPS do Worker para entrar no painel.

## Critérios e limites

- Desenvolvimento júnior e trainee remoto ou na região de Campinas e Curitiba. Suporte técnico somente remoto. O filtro não exclui vagas que peçam inglês nem aplica salário mínimo.
- C#, .NET, Node.js, back-end e full stack aparecem entre os termos destacados. Use `EXTRA_KEYWORDS` para adicionar termos separados por vírgula.
- O extrator reconhece links diretos e formatos comuns dos três portais. Alguns alertas usam redirecionamentos opacos ou omitem dados de localização, empresa ou trabalho remoto. Uma vaga pode ficar de fora quando o alerta não fornece informação suficiente para classificá-la.
- Overleaf, geração de PDFs, preenchimento de formulários e envio de candidaturas ficam para as próximas etapas.

Execute `npm test` para verificar os filtros e a identificação de vagas.
