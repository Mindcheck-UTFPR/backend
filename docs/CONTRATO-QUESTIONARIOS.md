# Contrato de Questionários — Modelo de Dados e Leitura do Catálogo (MIND-20)

- **História-pai:** `MIND-103` (Catálogo de questionários)
- **Tarefa:** `MIND-20` — Definir modelo e contrato de questionários
- **Escopo:** Definição das entidades, relações, restrições de integridade, imutabilidade de versões publicadas e contrato de leitura do catálogo, instruções e perguntas.
- **Não inclui:** Criação de migrations no banco (`MIND-53`), seed autorizado (`MIND-57`), ciclo administrativo de publicação (`MIND-22` / `MIND-58` / `MIND-59`) e submissão/cálculo de avaliações (`MIND-25`).

---

## 1. Alinhamento com Consumidores e Contratos Irmãos

1. **Publicação e Versionamento (`MIND-22` / `docs/CONTRATO-PUBLICACAO.md` — Lucas):**
   - Cada questionário possui no máximo **uma** versão publicada ativa (`questionario_versao.ativa = true`).
   - Uma versão publicada (`ativa = true` ou `publicada_em IS NOT NULL`) é **imutável** (`403 VERSAO_IMUTAVEL`). Qualquer alteração estrutural (perguntas, opções, dimensões, instruções ou faixas) exige a criação de uma nova linha em `questionario_versao` em estado de rascunho (`ativa = false`).
   - Avaliações e resultados históricos mantêm vínculo imutável com a versão em que foram respondidos (`avaliacao.versao_id` e `resultado.faixa_id` com `ON DELETE RESTRICT`).

2. **Avaliações, Respostas e Pontuação (`MIND-25` / `docs/CONTRATO-AVALIACOES.md` — Samuel):**
   - A leitura detalhada de um questionário (`GET /questionarios/:id`) emite o token assinado `comprovanteVersao` vinculado à conta autenticada, ao questionário e à versão exibida, permitindo que `POST /questionarios/:id/avaliacoes` conclua exatamente na versão apresentada ao usuário mesmo que uma nova versão seja publicada durante o preenchimento.
   - A pontuação utiliza exclusivamente `opcao_pergunta.valor_numerico` nas perguntas fechadas (`escala`, `polar`, `escolha_unica`), preservando o valor inteiro original em `resultado.pontuacao` sem arredondamentos ou perda de precisão. Perguntas `aberta` não entram no cálculo numérico.
   - Para evitar viés no preenchimento, `valor_numerico` **não** é exposto nos endpoints públicos de leitura do questionário ao usuário final.

3. **Migrations e Seed (`MIND-53` e `MIND-57`):**
   - As entidades base (`questionario`, `questionario_versao`, `pergunta`, `opcao_pergunta`, `faixa_interpretacao`, `publicacao_questionario`) já constam no `prisma/schema.prisma`.
   - As lacunas estruturais identificadas a partir do protótipo (suporte a `dimensao` e `instrucoes` estruturadas na versão) estão especificadas na **Seção 2.2** para serem materializadas exclusivamente na migration versionada da **`MIND-53`** e populadas no seed autorizado da **`MIND-57`**.

---

## 2. Modelo de Dados (PostgreSQL)

### 2.1 Entidades Base Existentes (`prisma/schema.prisma`)

#### `questionario`
Agrupa a identidade lógica de um instrumento de avaliação no catálogo.

| Coluna | Tipo PostgreSQL | Restrições | Descrição |
| :--- | :--- | :--- | :--- |
| `id` | `SERIAL` | `PRIMARY KEY` | Identificador único do questionário. |
| `nome` | `VARCHAR(80)` | `NOT NULL`, `UNIQUE` (`questionario_nome_unique`) | Nome exibido no catálogo (ex.: *"Bem-estar emocional"*). |
| `descricao` | `TEXT` | `NULL` | Resumo exibido no card do catálogo e na seção *"Sobre o questionário"*. |
| `ordem` | `SMALLINT` | `NOT NULL` | Ordem de apresentação no catálogo (`>= 1`). |
| `ativo` | `BOOLEAN` | `NOT NULL`, `DEFAULT true` | Indica se o questionário está habilitado na plataforma. |

#### `questionario_versao`
Representa uma versão específica e imutável (após publicação) do questionário.

| Coluna | Tipo PostgreSQL | Restrições | Descrição |
| :--- | :--- | :--- | :--- |
| `id` | `SERIAL` | `PRIMARY KEY` | Identificador único da versão. |
| `questionario_id` | `INTEGER` | `NOT NULL`, `FK -> questionario(id) ON DELETE CASCADE` | Questionário pai. |
| `versao` | `VARCHAR(20)` | `NOT NULL`, `UNIQUE (questionario_id, versao)` | Identificador semântico ou textual da versão (ex.: `"1.0.0"`). |
| `ativa` | `BOOLEAN` | `NOT NULL`, `DEFAULT false` | Índice parcial único garante no máximo 1 linha com `ativa = true` por `questionario_id`. |
| `periodo_reaplicacao_dias` | `SMALLINT` | `NOT NULL`, `CHECK (periodo_reaplicacao_dias > 0)` | Intervalo mínimo em dias para nova conclusão pelo mesmo usuário. |
| `criado_em` | `TIMESTAMPTZ(6)` | `NOT NULL`, `DEFAULT now()` | Data/hora de criação do rascunho. |
| `publicada_em` | `TIMESTAMPTZ(6)` | `NULL` | Data/hora da publicação (`NULL` enquanto for rascunho). |

#### `pergunta`
Questões pertencentes a uma versão de questionário.

| Coluna | Tipo PostgreSQL | Restrições | Descrição |
| :--- | :--- | :--- | :--- |
| `id` | `SERIAL` | `PRIMARY KEY` | Identificador único da pergunta. |
| `versao_id` | `INTEGER` | `NOT NULL`, `FK -> questionario_versao(id) ON DELETE CASCADE` | Versão à qual a pergunta pertence. |
| `texto` | `TEXT` | `NOT NULL` | Enunciado da pergunta exibido ao usuário. |
| `tipo` | `pergunta_tipo` | `NOT NULL` | Enum: `escala`, `polar`, `escolha_unica`, `aberta`. |
| `ordem` | `SMALLINT` | `NOT NULL`, `UNIQUE (versao_id, ordem)` | Posição sequencial da pergunta na versão (`1..N`). |
| `obrigatoria` | `BOOLEAN` | `NOT NULL`, `DEFAULT true` | Define se a pergunta exige resposta antes da conclusão. |

#### `opcao_pergunta` (Alternativa)
Alternativas de resposta para perguntas fechadas (`escala`, `polar`, `escolha_unica`).

| Coluna | Tipo PostgreSQL | Restrições | Descrição |
| :--- | :--- | :--- | :--- |
| `id` | `SERIAL` | `PRIMARY KEY` | Identificador único da alternativa. |
| `pergunta_id` | `INTEGER` | `NOT NULL`, `FK -> pergunta(id) ON DELETE CASCADE` | Pergunta pai. |
| `texto` | `VARCHAR(200)` | `NOT NULL` | Rótulo exibido ao usuário (ex.: *"Nunca"*, *"Vários dias"*). |
| `valor_numerico` | `SMALLINT` | `NOT NULL` | Peso numérico original usado no cálculo da pontuação. |
| `ordem` | `SMALLINT` | `NOT NULL`, `UNIQUE (pergunta_id, ordem)` | Ordem de exibição da alternativa (`1..M`). |

#### `faixa_interpretacao`
Mapeia intervalos fechados de pontuação para rótulos e textos orientativos não diagnósticos.

| Coluna | Tipo PostgreSQL | Restrições | Descrição |
| :--- | :--- | :--- | :--- |
| `id` | `SERIAL` | `PRIMARY KEY` | Identificador único da faixa. |
| `versao_id` | `INTEGER` | `NOT NULL`, `FK -> questionario_versao(id) ON DELETE CASCADE` | Versão vinculada. |
| `minimo` | `SMALLINT` | `NOT NULL` | Limite inferior inclusivo da faixa. |
| `maximo` | `SMALLINT` | `NOT NULL`, `CHECK (maximo >= minimo)` | Limite superior inclusivo da faixa. |
| `codigo` | `VARCHAR(40)` | `NOT NULL`, `UNIQUE (versao_id, codigo)` | Identificador técnico da faixa (ex.: `"leve"`, `"moderado"`). |
| `rotulo` | `VARCHAR(80)` | `NOT NULL` | Rótulo curto exibido no badge de resultado (ex.: *"Leve"*). |
| `texto_orientativo` | `TEXT` | `NOT NULL` | Orientação educativa sem caráter diagnóstico. |

---

### 2.2 Extensões do Modelo para `MIND-53` (Lacunas do Protótipo Figma)

O protótipo de **Questionários** apresenta dois elementos estruturais que ainda não possuem colunas/tabelas dedicadas no `prisma/schema.prisma` e devem ser adicionados na migration da **`MIND-53`**:

1. **Subdivisão por Dimensões (`dimensao`):**
   - Na tela *"Questionário - resultado"*, além da pontuação global, o sistema exibe **Resultados por Dimensões** (ex.: *"Dimensão A — Ansiedade · Leve · 35%"*, *"Dimensão B — Estresse · Moderado · 68%"*).
   - **Tabela `dimensao`:**
     - `id`: `SERIAL PRIMARY KEY`
     - `versao_id`: `INTEGER NOT NULL REFERENCES questionario_versao(id) ON DELETE CASCADE`
     - `codigo`: `VARCHAR(40) NOT NULL` (`UNIQUE (versao_id, codigo)`)
     - `nome`: `VARCHAR(80) NOT NULL` (ex.: `"Ansiedade"`, `"Estresse"`)
     - `ordem`: `SMALLINT NOT NULL` (`UNIQUE (versao_id, ordem)`)
   - **Vínculos opcionais (retrocompatíveis com questionários unidimensionais):**
     - `pergunta.dimensao_id`: `INTEGER NULL REFERENCES dimensao(id) ON DELETE RESTRICT` (valida que `dimensao.versao_id = pergunta.versao_id`).
     - `faixa_interpretacao.dimensao_id`: `INTEGER NULL REFERENCES dimensao(id) ON DELETE CASCADE`. Quando `NULL`, a faixa aplica-se à pontuação global da versão; quando preenchida, aplica-se ao subtotal da respectiva dimensão. A unicidade de código passa a ser `UNIQUE NULLS NOT DISTINCT (versao_id, dimensao_id, codigo)`.

2. **Instruções Estruturadas da Versão (`questionario_versao.instrucoes`):**
   - Na tela *"Questionários - modal instruções"*, antes de iniciar, o usuário visualiza uma lista numerada de orientações específicas da versão (incluindo o aviso de que os resultados não possuem caráter diagnóstico).
   - **Coluna em `questionario_versao`:**
     - `instrucoes`: `JSONB NOT NULL DEFAULT '[]'::jsonb` (array ordenado de strings não vazias, `string[]`).

---

### 2.3 Regras de Integridade, Imutabilidade e Segurança

1. **Imutabilidade de Versão Publicada (`MIND-53` / `MIND-58`):**
   - Registros de `questionario_versao` com `publicada_em IS NOT NULL` (ou `ativa = true`), bem como suas respectivas linhas filhas em `dimensao`, `pergunta`, `opcao_pergunta` e `faixa_interpretacao`, **não podem sofrer `UPDATE` estrutural nem `DELETE`**.
   - A única transição permitida em `questionario_versao` após publicada é `ativa: true -> false` quando outra versão do mesmo questionário assume `ativa = true`.
   - Tentativas de edição direta retornam `403 VERSAO_IMUTAVEL`.

2. **Integridade de Escopo e Pontuação:**
   - Perguntas do tipo `escala`, `polar` ou `escolha_unica` exigem ao menos 2 alternativas (`opcao_pergunta`) na publicação; perguntas do tipo `aberta` não podem possuir alternativas.
   - As faixas de interpretação (`faixa_interpretacao`) de um mesmo escopo (global ou por `dimensao_id`) devem ser contíguas e mutuamente exclusivas, cobrindo todo o intervalo inteiro entre a menor e a maior soma possível dos `valor_numerico` das perguntas fechadas daquele escopo.
   - O cálculo de pontuação preserva exatamente a soma inteira original (`SMALLINT` / `INTEGER`), sem conversões em ponto flutuante que alterem o escore bruto.

3. **Privacidade e Logs:**
   - Logs estruturados de leitura do catálogo/questionário registram apenas metadados técnicos (`usuarioId`, `questionarioId`, `versaoId`, status HTTP, latência).
   - **Nunca** registrar em log enunciados de perguntas, textos de alternativas, respostas individuais, textos orientativos ou o token `comprovanteVersao`.

---

## 3. Contrato de Leitura da API REST

Todos os endpoints abaixo exigem autenticação via cabeçalho `Authorization: Bearer <accessToken>` e retornam JSON em UTF-8.

### 3.1 Listar Catálogo de Questionários (`GET /questionarios`)

Retorna os questionários ativos que possuem uma versão publicada (`ativa = true`), ordenados por `questionario.ordem ASC, questionario.id ASC`, juntamente com o estado de andamento/elegibilidade do usuário autenticado para alimentar as seções **"Em andamento"** e **"Questionários disponíveis"** da interface.

#### Resposta `200 OK`

```json
{
  "emAndamento": [
    {
      "avaliacaoId": 42,
      "questionarioId": 2,
      "versaoId": 5,
      "versao": "1.0.0",
      "nome": "Ansiedade e estresse",
      "totalPerguntas": 10,
      "perguntasRespondidas": 4,
      "percentualProgresso": 40,
      "proximaPerguntaOrdem": 5,
      "atualizadoEm": "2026-10-08T14:20:00.000Z"
    }
  ],
  "disponiveis": [
    {
      "id": 1,
      "nome": "Bem-estar emocional",
      "descricao": "Avalia como você tem lidado com suas emoções nas últimas semanas.",
      "ordem": 1,
      "versaoAtiva": {
        "id": 3,
        "versao": "1.0.0",
        "totalPerguntas": 20,
        "periodoReaplicacaoDias": 14,
        "dimensoes": [
          { "id": 10, "codigo": "ansiedade", "nome": "Ansiedade", "ordem": 1 },
          { "id": 11, "codigo": "estresse", "nome": "Estresse", "ordem": 2 }
        ]
      },
      "elegibilidade": {
        "podeIniciar": true,
        "possuiRascunho": false,
        "avaliacaoEmAndamentoId": null,
        "proximaDisponibilidadeEm": null
      }
    }
  ]
}
```

#### Regras de Negócio da Listagem
- Questionários com `questionario.ativo = false` ou sem nenhuma linha em `questionario_versao` com `ativa = true` são omitidos de `disponiveis`.
- Se o usuário possui uma avaliação em aberto (`avaliacao.concluida_em IS NULL`) para uma versão de um questionário ativo, ela aparece em `emAndamento` (preservando a `versaoId` em que foi iniciada) e o item correspondente em `disponiveis` marca `possuiRascunho = true` e `avaliacaoEmAndamentoId`.
- Se o usuário concluiu o questionário dentro da janela `periodo_reaplicacao_dias`, `elegibilidade.podeIniciar` retorna `false` e `proximaDisponibilidadeEm` informa o timestamp ISO 8601 UTC em que uma nova avaliação poderá ser iniciada.
- Quando não há questionários disponíveis nem em andamento, retorna `{ "emAndamento": [], "disponiveis": [] }` com status `200 OK` (estado vazio do Figma).

---

### 3.2 Obter Detalhes, Instruções e Perguntas (`GET /questionarios/:id`)

Retorna os metadados do questionário, as instruções da versão e a lista ordenada de perguntas e alternativas para exibição do modal de instruções e da tela de preenchimento.

#### Parâmetros de Rota
- `id` (`integer`, obrigatório): Identificador do `questionario`.

#### Comportamento de Resolução de Versão
1. Se o usuário autenticado já possuir um rascunho em aberto (`avaliacao.concluida_em IS NULL`) para este questionário, o servidor resolve a versão exata daquele rascunho (`avaliacao.versao_id`), garantindo continuidade sem troca implícita de versão.
2. Caso contrário, o servidor resolve a versão publicada corrente (`questionario_versao.ativa = true`).

#### Resposta `200 OK`

```json
{
  "questionario": {
    "id": 1,
    "nome": "Bem-estar emocional",
    "descricao": "Avalia como você tem lidado com suas emoções nas últimas semanas.",
    "versaoId": 3,
    "versao": "1.0.0",
    "periodoReaplicacaoDias": 14,
    "totalPerguntas": 20,
    "comprovanteVersao": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "instrucoes": [
      "Leia cada pergunta e selecione sua resposta.",
      "Acompanhe o progresso e use Avançar e Voltar para navegar.",
      "Suas respostas são salvas automaticamente. Você pode pausar e retomar pela lista.",
      "Ao finalizar, revise suas respostas, conclua e veja o resultado por dimensões.",
      "Os resultados não possuem caráter diagnóstico."
    ],
    "dimensoes": [
      { "id": 10, "codigo": "ansiedade", "nome": "Ansiedade", "ordem": 1 },
      { "id": 11, "codigo": "estresse", "nome": "Estresse", "ordem": 2 }
    ],
    "perguntas": [
      {
        "id": 101,
        "ordem": 1,
        "texto": "Nas últimas duas semanas, com que frequência você se sentiu nervoso(a), ansioso(a) ou muito tenso(a)?",
        "tipo": "escala",
        "obrigatoria": true,
        "dimensaoId": 10,
        "opcoes": [
          { "id": 401, "ordem": 1, "texto": "Nunca" },
          { "id": 402, "ordem": 2, "texto": "Vários dias" },
          { "id": 403, "ordem": 3, "texto": "Mais da metade dos dias" },
          { "id": 404, "ordem": 4, "texto": "Quase todos os dias" }
        ]
      }
    ]
  },
  "rascunho": null
}
```

#### Notas de Contrato
- **`comprovanteVersao`**: Token assinado pelo backend vinculando `{ usuarioId, questionarioId, versaoId }`, conforme especificado em `docs/CONTRATO-AVALIACOES.md` (`MIND-25`).
- **Omissão de `valor_numerico`**: Os objetos dentro de `perguntas[].opcoes[]` contêm **apenas** `id`, `ordem` e `texto`. O peso numérico permanece exclusivamente no servidor.
- **Ordenação determinística**: `dimensoes` ordenadas por `ordem ASC`; `perguntas` ordenadas por `ordem ASC`; `opcoes` ordenadas por `ordem ASC`. Para perguntas com `tipo = "aberta"`, `opcoes` retorna `[]`.
- **`rascunho`**: Quando o usuário já possui avaliação em andamento para o questionário, retorna `{ "avaliacaoId": 42, "revisao": 3, "respostas": [{ "perguntaId": 101, "opcaoId": 401, "texto": null }] }` para preenchimento imediato da tela de retomada; caso contrário, `null`.

---

## 4. Erros Padronizados

Todos os erros seguem o envelope padrão da API (`/auth`, `CONTRATO-PUBLICACAO.md`):

```json
{
  "erro": {
    "codigo": "QUESTIONARIO_NAO_ENCONTRADO",
    "mensagem": "Questionário não encontrado ou indisponível."
  }
}
```

| Status HTTP | Código | Quando ocorre |
| :--- | :--- | :--- |
| `400` | `PARAMETRO_INVALIDO` | `id` informado na rota não é um inteiro positivo válido. |
| `401` | `SESSAO_INVALIDA` | Cabeçalho `Authorization` ausente, malformado ou token expirado (`"Entre para continuar."`). |
| `404` | `QUESTIONARIO_NAO_ENCONTRADO` | Questionário inexistente, com `ativo = false`, ou sem versão publicada ativa (e sem rascunho prévio do usuário). |

---

## 5. Checklist de Rastreabilidade (Aceite `MIND-20`)

- [x] Entidades, chaves primárias/estrangeiras, índices e restrições (`CHECK`, `UNIQUE`, `ON DELETE`) formalizados sem duplicar migrations (`MIND-53`) ou seed (`MIND-57`).
- [x] Lacunas do protótipo Figma (`dimensao` e `questionario_versao.instrucoes`) mapeadas com retrocompatibilidade para a `MIND-53`.
- [x] Regra de imutabilidade de versão publicada alinhada com `docs/CONTRATO-PUBLICACAO.md` (`MIND-22` / `MIND-58`).
- [x] Payload de leitura (`GET /questionarios` e `GET /questionarios/:id`), emissão de `comprovanteVersao`, omissão de pesos na leitura e preservação da pontuação original alinhados com `docs/CONTRATO-AVALIACOES.md` (`MIND-25`).
- [x] Diretrizes de sigilo em logs e tratamento de acesso indevido (`401 SESSAO_INVALIDA` / `404 QUESTIONARIO_NAO_ENCONTRADO`) especificados.