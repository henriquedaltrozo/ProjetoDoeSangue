# Termo de consentimento do cadastro

Versão vigente: **2026-11-18** (`CONSENT_TERM_VERSION`, em `backend/shared/src/domain/consent/consent-term.ts`).

> **Minuta do autor, sem revisão jurídica.** A escolha da base legal cabe ao controlador do serviço. Antes de qualquer uso
> real, o texto e as bases abaixo precisam ser revistos por quem responde pelo tratamento dos dados.

## Como a versão é usada

- O cadastro (`POST /auth/register` e `POST /donors`) exige o campo `consentTermVersion`, com a versão do termo que o doador
  viu: a aplicação web envia a versão exibida na página "Como usamos seus dados" (`frontend/src/shared/lib/consent.ts`). Sem
  o campo, ou com outra versão, o cadastro é recusado (HTTP 400), e assim o registro prova qual termo foi aceito.
- O doador é gravado com `healthDataConsentAt` (data e hora), `consentTermVersion`, `healthDataLegalBasis` e
  `personalDataLegalBasis`. Cadastros anteriores a essa versão ficam com os três últimos campos nulos.
- Ao mudar o texto da tela, transcreva-o abaixo, altere a constante `CONSENT_TERM_VERSION` no backend e no frontend (um teste falha se elas
  divergirem) e acrescente a nova versão neste arquivo, mantendo as
  anteriores para que se saiba o que cada doador aceitou.

## Bases legais gravadas

| Campo | Valor | Dados | Dispositivo da LGPD |
|---|---|---|---|
| `healthDataLegalBasis` | `LGPD_ART_11_I` | peso, tipo sanguíneo, histórico de doações, inaptidões e avaliações de elegibilidade | art. 11, I: consentimento específico e destacado, para finalidade específica |
| `personalDataLegalBasis` | `LGPD_ART_7_I` | nome, CPF, nascimento, sexo, telefone e e-mail | art. 7º, I: consentimento do titular |

## Texto da versão 2026-11-18

Transcrição do que o doador vê: a página "Como usamos seus dados" (`frontend/src/app/PrivacyPage.tsx`, rota `/privacy`), aberta
pelo link do cadastro, e a caixa de consentimento do cadastro (`frontend/src/features/auth/pages/RegisterDonorPage.tsx`). Em caso
de diferença, vale o texto da tela, e este arquivo deve ser corrigido.

### Página "Como usamos seus dados"

Um resumo, sem juridiquês, de acordo com a LGPD.

Termo de consentimento, versão 18/11/2026. Ao se cadastrar, fica registrado que você aceitou esta versão.

**O que guardamos**

- **Identificação:** nome, CPF, data de nascimento e sexo.
- **Contato:** e-mail e, se você quiser, telefone.
- **Saúde:** peso, tipo sanguíneo, datas das doações, inaptidões registradas pelo hemocentro e as declarações que você faz
  (responsável legal, se já doou alguma vez, doador regular).
- **Agendamentos:** unidade, data, horário e se você compareceu.

**Para que usamos**

Para saber se você pode doar (idade, peso e intervalo entre doações seguem as regras do Ministério da Saúde), agendar suas
doações, lembrar você do horário e avisar sobre campanhas que precisam do seu tipo sanguíneo.

Dados de saúde são dados sensíveis: só os usamos porque você consentiu no cadastro, e só para essas finalidades.

A verificação de quando você pode doar, mostrada em "Agendar doação", não fica guardada. Guardamos só as avaliações feitas ao
agendar, no check-in e depois da doação, como registro.

**Quem vê**

Você e a equipe do hemocentro (administradores). Cada vez que alguém da equipe abre ou altera o seu cadastro, isso fica registrado.

**Seus direitos**

- **Ver e corrigir** seus dados a qualquer momento em Meu perfil.
- **Receber uma cópia** do seu cadastro, inaptidões, avaliações e agendamentos (botão "Exportar meus dados").
- **Excluir sua conta:** nome, CPF, data de nascimento, telefone, e-mail, o nome do responsável e os motivos em texto livre são
  apagados ou anonimizados. Ficam só dados sem identificação, para as estatísticas do hemocentro. É também a forma de retirar o
  consentimento.

### Caixa de consentimento do cadastro

Concordo com o uso dos meus dados de saúde (peso, tipo sanguíneo e histórico de doações) para avaliar minha elegibilidade à doação,
conforme a LGPD. Posso exportar ou excluir meus dados a qualquer momento no meu perfil. [Saiba como usamos seus dados]
