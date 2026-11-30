# Medições das hipóteses H1 a H5 (TCC)

Scripts e resultados da avaliação descrita nos capítulos 4 e 6 e nos apêndices do TCC. Cada hipótese tem um
critério de aceitação e um instrumento aqui. Os resultados brutos (`resultados-*.json`) ficam versionados.

| Hipótese | Métrica (critério) | Instrumento | Resultado | Precisa dos serviços? |
|---|---|---|---|---|
| H1 | cobertura da norma C = implementados / requisitos, ≥ 80% | `h1-cobertura.js` + `rastreabilidade.json` | `resultados-h1.json`, `../09-rastreabilidade-norma.md` | não |
| H2 | 100% de classificações corretas nos casos da norma | `h2-correcao.js` | `resultados-h2.json`, `casos-norma.md` | não |
| H3 | menos etapas manuais antes da coleta e verificações de H1 antes da ida | `h3-etapas.js` + `processo-h3.json` | `resultados-h3.json` | não |
| H4 | todos os agendamentos simultâneos confirmados; capacidade respeitada; nenhuma mensagem perdida ou duplicada | `carga-h4.js`, `capacidade.js`, `smtp-captura.js` | `resultados-h4-limite-padrao.json`, `resultados-capacidade.json` | sim |
| H5 | itens da lista de verificação da LGPD atendidos e demonstrados | `lgpd-h5.js` | `resultados-h5.json` | sim |
| Todas | situação de cada hipótese segundo os critérios | `sintese.js` | `resultados-sintese.json` | não (lê os resultados) |

Os resultados de H4, capacidade e H5 foram medidos em 30/11/2026, às 01h28 (Brasília), sobre o código com os dados de
saúde cifrados (migration `1763300000000-encrypt-health-data`), a versão do termo obrigatória, o motivo do cancelamento
cifrado, a conferência do termo do responsável no check-in e o fluxo de exclusão corrigido, já com o projeto padronizado
no Node 24 (`.nvmrc`). O ambiente foi o WSL2 (kernel 6.6) com Ubuntu 24.04.4, limitado a 2 núcleos e 8 GB pelo
`.wslconfig` (`processors=2`, `memory=8GB`), num host Windows 11 com AMD Ryzen 5 5600, com Node.js 24.22 (NodeSource
`node_24.x`), PostgreSQL 16.15 e Redis 7.0.15 instalados no próprio Ubuntu e o Docker Desktop fechado. Os serviços de
elegibilidade, agendamento e notificação rodaram em modo de teste (`env-teste.sh`), cada um com banco próprio, recriado
vazio antes de cada configuração, a partir de uma cópia do projeto no disco do Linux (não em `/mnt/c`, sem o `.env`),
instalada com o lockfile e compilada antes da medição. Gateway e auth não participam: os tokens JWT são emitidos pelos
scripts com o `JWT_SECRET` de teste. Os valores de segredo dos scripts são só de teste.

## H1 a H3 (sem serviços, na raiz do repositório)

```bash
cd backend && pnpm install --frozen-lockfile && cd ..
node docs/medicoes/h1-cobertura.js --md   # confere motivos e testes de rastreabilidade.json; grava ../09-rastreabilidade-norma.md
node docs/medicoes/h2-correcao.js --suite --md   # executa a suíte da norma 3 vezes e a suíte completa de elegibilidade
node docs/medicoes/h3-etapas.js
```

Ou, dentro de `backend`, `pnpm medir:norma` (os três de uma vez) e `pnpm medir:sintese`. Os três scripts saem com código 1
quando a hipótese não é sustentada ou quando `rastreabilidade.json` não bate com o código (motivo inexistente no motor,
teste que não existe ou não passa). Para mudar a tabela de H1, altere `rastreabilidade.json` e gere de novo; um caso de
teste pode servir a mais de um requisito. `processo-h3.json` é uma inferência a partir de um documento público (Fiocruz,
referência `cioffi`), não uma medição: não houve entrevista nem visita a um hemocentro.

## H4 e H5 (com os serviços em execução)

| Arquivo | O que faz |
|---|---|
| `smtp-captura.js` | Servidor SMTP de captura (porta 2525); grava o instante de cada mensagem. Precisa de `npm i smtp-server mailparser`. |
| `carga-h4.js` | H4: `RUNS` execuções simultâneas de `N` agendamentos (mais uma sequencial, fora do critério); conta os confirmados (HTTP 201 e `ELIGIBILITY_CONFIRMED`) e as 2 mensagens por agendamento. Também grava os tempos, que não entram no critério. |
| `capacidade.js` | H4: 20 requisições simultâneas para uma unidade de 5 vagas; grava o resultado em `resultados-capacidade.json`. |
| `lgpd-h5.js` | H5: 29 verificações da lista da LGPD (inclui a leitura do banco para provar que os identificadores estão cifrados). |

```bash
cd docs/medicoes
. ./env-teste.sh                       # variáveis (use MAIL_RATE_PER_SECOND=50 para o limite elevado)
node smtp-captura.js mails.jsonl &     # captura
# suba eligibility, scheduling e notification (node dist/services/<s>/src/main.js)
MAILS=$PWD/mails.jsonl OUT=resultados-h4-limite-padrao.json N=50 RUNS=5 node carga-h4.js
node capacidade.js resultados-capacidade.json
node lgpd-h5.js resultados-h5.json
node sintese.js                        # situação de H1 a H5
```

O `lgpd-h5.js` consulta o banco com `psql` (usuário `eligibility_svc`). A síntese considera H5 parcialmente sustentada
enquanto algum item confirmar uma limitação declarada (hoje nenhum item o faz).

Os serviços também leem o `.env` da raiz do repositório. Por isso o `env-teste.sh` zera `SMTP_USER` e `SMTP_PASSWORD`:
sem isso, credenciais de um SMTP real guardadas no `.env` seriam usadas contra o servidor de captura, que não aceita login,
e nenhum e-mail chegaria (erro "535 Authentication not implemented" no log do notification-service).

Última medição: 30/11/2026, às 01h28, sobre o código descrito acima. H4, nas cinco execuções simultâneas com o limite
padrão (5 e-mails/s): 250 de 250 agendamentos confirmados e 500 de 500 mensagens recebidas, sem perda nem duplicidade.
`resultados-h4-limite-elevado.json` (50 e-mails/s) é complementar e não entra no critério. Capacidade: 5
aceitas e 15 recusadas. H5: 29 de 29 itens com o resultado esperado (H5 sustentada). H1 a H3 foram gerados de novo no
mesmo dia, com Node.js 24, depois de a regra da primeira doação passar a seguir o art. 39, § 3º (limite de 60 anos, 11 meses e 29
dias, só para quem nunca doou): 10 de 12 requisitos (83,3%), 57 de 57 casos da norma em 3 execuções, suíte de elegibilidade
com 268 testes em 31 arquivos, e 10 para 6 etapas manuais.
