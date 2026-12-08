# HelpJob

Assistente pessoal que lê alertas do Gmail, encontra vagas com regras simples, registra oportunidades no painel e envia links pelo Telegram. A primeira versão não precisa de IA.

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

O projeto usa [Workers Free](https://developers.cloudflare.com/workers/platform/limits/) e [D1](https://developers.cloudflare.com/d1/platform/pricing/). O cron está configurado para rodar a cada 15 minutos. O plano gratuito tem limites de CPU e subconsultas por execução, então a frequência e o tamanho dos lotes devem ser confirmados com os alertas reais.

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
