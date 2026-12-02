# Contrato Compartilhado de Dashboard e Histórico (MIND-26)

Status: **definido e alinhado com o Figma** para consumo do frontend e implementação nas histórias filhas.

Relacionados:
- **MIND-26** (subtarefa de definição de contratos compartilhados)
- **MIND-27** (história-pai: consultas pessoais e dashboard)
- **MIND-64** (implementação de resumo, séries de humor/sono, fatores e evolução de questionários)
- **MIND-67** (implementação de histórico paginado)
- `docs/CONTRATO-CHECKIN.md` (endpoints já implementados em `/checkins`)
- `prisma/schema.prisma` (tabelas `checkin_diario`, `avaliacao`, `resultado`, `faixa_interpretacao`, `questionario`, `questionario_versao`)

Esta tarefa (**MIND-26**) **define** filtros, períodos, índices de banco, paginação e payloads de leitura das consultas pessoais do usuário. **Não implementa** os endpoints (entregues em `MIND-64` e `MIND-67`) nem duplica rotas já existentes de check-in ou avaliações.

---

## 1. Regras Gerais e Segurança

- **Autenticação:** `Authorization: Bearer <accessToken>`. O `usuarioId` é extraído exclusivamente pelo `autenticacaoMiddleware` a partir do token JWT de sessão. Nenhum parâmetro de query ou body aceita `usuarioId`.
- **Ownership estrito:** somente o dono acessa seus próprios dados (`WHERE usuario_id = usuarioIdSessao`). Consultas por ID individual que não existam ou pertençam a outro usuário retornam `404` para evitar enumeração.
- **Fuso horário de referência:** Horário de Brasília (`America/Sao_Paulo`) para cálculo de `hoje`, fechamento de meses (`YYYY-MM`) e validação de datas `YYYY-MM-DD`. Timestamps (`criadoEm`, `editadoEm`, `calculadoEm`) são serializados em UTC (ISO 8601).
- **Cache:** todas as rotas incluem `Cache-Control: no-store`.
- **Privacidade em logs:** é proibido registrar conteúdo de humor, observações livres (`eventos`), respostas de questionários ou pontuações individuais nos logs da aplicação.
- **Prefixo:** rotas internas em `/dashboard`, publicadas pelo Nginx sob `/api/dashboard`.
- **Formato de erro:** padronizado em `{ "erro": { "codigo": "...", "mensagem": "...", "detalhes": [...] } }`.

---

## 2. Reaproveitamento de Endpoints (Sem Duplicação)

| Necessidade do Frontend | Endpoint / Fonte | Status |
|---|---|---|
| Check-in do dia atual (card da tela inicial) | `GET /checkins/hoje` (`docs/CONTRATO-CHECKIN.md`) | Implementado |
| Listagem e filtro apenas de check-ins | `GET /checkins?dataInicio=...&dataFim=...&humor=...&pagina=...&limite=...` | Implementado |
| Detalhe de um check-in específico | `GET /checkins/:id` | Implementado |
| Resultado mais recente de questionário | Endpoint de resultado atual de avaliações (`MIND-27-resultado-atual`) | Em integração |
| Histórico específico de avaliações | Endpoint de histórico de avaliações (`MIND-26-historico-avaliacao`) | Em integração |
| **Resumo mensal/por período, séries diárias (humor/sono), fatores e evolução de questionários** | **`GET /dashboard/resumo`** (`MIND-64`) | **Definido aqui** |
| **Histórico pessoal paginado unificado (check-ins + avaliações)** | **`GET /dashboard/historico`** (`MIND-67`) | **Definido aqui** |

---

## 3. Filtros, Períodos e Paginação Compartilhada

### 3.1 Filtros de Período (`MIND-64` e `MIND-67`)

Alinhado ao seletor mensal do Figma (*"Selecione o mês"* -> ex.: `Outubro de 2026` + botão *Filtrar*) e compatível com intervalos explícitos:

| Parâmetro | Tipo | Obrigatório | Regra |
|---|---|---|---|
| `mes` | `YYYY-MM` | Não | Atalho de mês fechado (ex.: `2026-10`). Converte internamente para do dia `01` até o último dia do mês (ou até `hoje`, se for o mês corrente) no fuso `America/Sao_Paulo`. Proibido combinar com `dataInicio` ou `dataFim`. |
| `dataInicio` | `YYYY-MM-DD` | Não | Data inicial inclusiva (fuso `America/Sao_Paulo`). |
| `dataFim` | `YYYY-MM-DD` | Não | Data final inclusiva (fuso `America/Sao_Paulo`). Deve ser maior ou igual a `dataInicio` e não pode ser futura em relação a `hoje`. |

- **Padrão no `GET /dashboard/resumo`:** quando nenhum filtro é enviado, assume o mês corrente (`mes` atual em `America/Sao_Paulo`).
- **Limite de janela:** o intervalo `dataFim - dataInicio` não pode ultrapassar **365 dias** (`400 ENTRADA_INVALIDA`).
- **Erro de combinação:** enviar `mes` junto com `dataInicio` ou `dataFim`, ou enviar apenas `dataInicio` sem `dataFim` (e vice-versa), retorna `400 ENTRADA_INVALIDA`.

### 3.2 Regras de Paginação (`MIND-67`, alinhadas com `MIND-62`)

| Parâmetro | Tipo | Obrigatório | Regra |
|---|---|---|---|
| `pagina` | `integer` | Não | Mínimo `1`, máximo `10000`. Padrão: `1`. |
| `limite` | `integer` | Não | Mínimo `1`, máximo `100` (histórico unificado) ou `365` (`GET /checkins`). Padrão: `20`. |
| `tipo` | `string` | Não | Filtro exclusivo do histórico unificado (`GET /dashboard/historico`): `todos` (padrão), `checkin` ou `avaliacao`. |

- **Estratégia `limit + 1`:** a consulta busca `limite + 1` registros ordenados do mais recente para o mais antigo para determinar `temProxima: boolean` sem executar `COUNT(*)` adicional.

---

## 4. Índices no PostgreSQL

| Tabela | Índice | Colunas | Situação e Finalidade |
|---|---|---|---|
| `checkin_diario` | `checkin_diario_usuario_data_unique` | `(usuario_id, data)` | **Existente.** Cobre `WHERE usuario_id = $1 AND data BETWEEN $2 AND $3 ORDER BY data ASC/DESC`. |
| `avaliacao` | `avaliacao_usuario_id_idx` | `(usuario_id)` | **Existente.** Filtra avaliações do usuário. |
| `avaliacao` | `idx_avaliacao_usuario_criado_em` | `(usuario_id, criado_em DESC)` | **Recomendado.** Otimiza ordenação cronológica e agrupamento por questionário no período sem sort em memória. |
| `resultado` | `resultado_avaliacao_unique` | `(avaliacao_id)` | **Existente.** Join 1:1 com `avaliacao` e `faixa_interpretacao`. |

---

## 5. Contratos dos Endpoints

### 5.1 Resumo Mensal, Séries Diárias, Fatores e Evolução (`MIND-64`)

- **Rota:** `GET /dashboard/resumo`
- **Query params:** `mes` (`YYYY-MM`, padrão mês atual) **ou** `dataInicio` + `dataFim` (`YYYY-MM-DD`).
- **Sucesso:** `200 OK`

```json
{
  "periodo": {
    "mes": "2026-10",
    "dataInicio": "2026-10-01",
    "dataFim": "2026-10-30",
    "diasTotais": 30
  },
  "resumo": {
    "diasRegistrados": 24,
    "humorPredominante": "bom",
    "mediaIntensidade": 3.8,
    "mediaSonoHoras": 6.33
  },
  "serieHumor": [
    {
      "data": "2026-10-01",
      "humor": "bom",
      "intensidade": 4
    },
    {
      "data": "2026-10-02",
      "humor": "muito_bom",
      "intensidade": 5
    }
  ],
  "serieSono": [
    {
      "data": "2026-10-01",
      "horas": 5.5,
      "abaixoMinimo": true
    },
    {
      "data": "2026-10-02",
      "horas": 7.0,
      "abaixoMinimo": false
    }
  ],
  "fatores": {
    "sonoHoras": {
      "media": 6.33,
      "registros": 24
    },
    "estudou": {
      "diasSim": 18,
      "diasNao": 6,
      "totalDiasPeriodo": 30
    },
    "atividadeFisica": {
      "diasSim": 12,
      "diasNao": 12,
      "totalDiasPeriodo": 30
    },
    "relacoes": {
      "media": 4.0,
      "registros": 15
    }
  },
  "evolucaoQuestionarios": [
    {
      "questionarioId": 3,
      "questionarioNome": "Instrumento autorizado",
      "tendencia": "melhorando",
      "marcos": [
        { "etapa": "inicio", "data": "2026-10-02", "pontuacao": 14, "percentual": 50 },
        { "etapa": "meio", "data": "2026-10-15", "pontuacao": 11, "percentual": 42 },
        { "etapa": "fim", "data": "2026-10-29", "pontuacao": 9, "percentual": 35 }
      ]
    }
  ],
  "primeiroRegistro": null
}
```

**Regras de mapeamento com as telas do Figma (`200 OK`):**
- **Escala de Humor (`serieHumor` e `humorPredominante`):** valores normalizados (`muito_baixo`, `baixo`, `neutro`, `bom`, `muito_bom`) correspondentes às 5 legendas do gráfico no Figma (*Muito mal*, *Mal*, *Regular*, *Bem*, *Muito bem*).
- **Gráfico de Sono (`serieSono`):** lista ordenada por `data` crescente; `abaixoMinimo: true` quando `horas < 6` (destaque visual *"Barras claras: noites com menos de 6h de sono"*).
- **Barras de Fatores (`estudou` e `atividadeFisica`):** retorna `diasSim`, `diasNao` e `totalDiasPeriodo` para renderizar `18/30 dias` e `12/30 dias`.
- **Resultados de questionários (`evolucaoQuestionarios`):** agrupa as avaliações concluídas do usuário no período por questionário, retornando até 3 marcos (`inicio`, `meio`, `fim`) com `pontuacao` inteira original e `percentual` (0–100), além de `tendencia` (`melhorando` | `atencao` | `estavel`).
- **Estado *"Dashboard - sem dados"*:** quando `diasRegistrados === 0` e `evolucaoQuestionarios` está vazio, retorna `200 OK` com `humorPredominante: null`, `mediaIntensidade: null`, `mediaSonoHoras: null`, `serieHumor: []`, `serieSono: []`, `evolucaoQuestionarios: []` e `primeiroRegistro: null`.
- **Estado *"Dashboard - dados insuficientes"* (apenas 1 registro):** quando `diasRegistrados === 1`, preenche `primeiroRegistro` com `{ "data": "2026-10-10", "humor": "bom", "sonoHoras": 5.67, "estudou": true, "atividadeFisica": false }` para exibir o card *"SEU PRIMEIRO REGISTRO"* e o aviso *"Ainda é cedo para comparar"*.

---

### 5.2 Histórico Pessoal Paginado (`MIND-67`)

- **Rota:** `GET /dashboard/historico`
- **Query params:** `pagina` (padrão `1`), `limite` (padrão `20`), `tipo` (`todos` | `checkin` | `avaliacao`, padrão `todos`), `mes` (opcional `YYYY-MM`), `dataInicio` (opcional), `dataFim` (opcional).
- **Sucesso:** `200 OK`

```json
{
  "itens": [
    {
      "tipo": "checkin",
      "id": "42",
      "data": "2026-10-30",
      "humor": "bom",
      "intensidade": 4,
      "sonoHoras": 7.5,
      "estudou": true,
      "atividadeFisica": false,
      "criadoEm": "2026-10-30T14:00:00Z"
    },
    {
      "tipo": "avaliacao",
      "id": "18",
      "data": "2026-10-28",
      "questionario": "PHQ-9",
      "pontuacao": 6,
      "faixaRotulo": "Sintomas leves",
      "criadoEm": "2026-10-28T18:10:00Z"
    }
  ],
  "pagina": 1,
  "limite": 20,
  "temProxima": false
}
```

- Os itens são ordenados de forma decrescente por `data`, depois por `criadoEm`, `tipo` e `id`, com desempate estável antes de aplicar paginação. Buscar `limite + 1` após unir os tipos, não paginar cada tabela separadamente.
- O campo `observacao` (`eventos`) não é retornado na listagem resumida para manter o payload leve; para detalhes completos de um check-in, o cliente consome `GET /checkins/:id`.

---

## 6. Tabela de Erros

| Status | Código | Quando ocorre |
|---|---|---|
| `400` | `ENTRADA_INVALIDA` | Formato de `mes` fora de `YYYY-MM`, `dataInicio > dataFim`, data/mês futuro, janela > 365 dias, mistura de `mes` com `dataInicio`/`dataFim`, ou `pagina`/`limite`/`tipo` inválidos. |
| `401` | `SESSAO_INVALIDA` | Token JWT ausente, inválido ou expirado. |
| `404` | `RECURSO_NAO_ENCONTRADO` | Registro específico não encontrado ou pertencente a outro usuário. |

---

## 7. Critérios de Aceite e Casos de Teste (`MIND-64` / `MIND-67`)

1. **Isolamento de ownership:** Usuário A nunca visualiza check-ins, métricas agregadas ou resultados de avaliações do Usuário B.
2. **Autenticação obrigatória:** Requisições sem `Authorization: Bearer <token>` válido retornam `401 SESSAO_INVALIDA`.
3. **Validação de períodos e filtros:** Rejeitar com `400 ENTRADA_INVALIDA` quando `mes` for inválido/futuro, `dataInicio > dataFim`, intervalo > 365 dias ou houver combinação de `mes` com `dataInicio`/`dataFim`.
4. **Estados do Figma cobertos (`200 OK`):**
   - **Sem dados:** usuário sem registros no mês recebe `200 OK` com arrays vazios e médias `null` sem erro `500`.
   - **Dados insuficientes (`diasRegistrados === 1`):** retorna `primeiroRegistro` preenchido para exibição do card inicial.
   - **Com dados:** retorna `serieHumor`, `serieSono` (com flag `abaixoMinimo`), `fatores` e `evolucaoQuestionarios`.
5. **Paginação consistente:** Validar cálculo de `temProxima` (`true` quando há `limite + 1` itens) e filtro `tipo` (`todos`, `checkin`, `avaliacao`).
6. **Privacidade:** Verificar header `Cache-Control: no-store` e garantir ausência de dados pessoais nos logs.
## Precisões do contrato após CR

- Intensidade é opcional: médias consideram somente valores não nulos; nenhum valor informado resulta em `null`, nunca em zero ou em um valor inferido do humor.
- Um período de até 365 dias inclui as duas pontas: `dataFim - dataInicio + 1 <= 365`.
- O histórico sem filtros usa o mês corrente, como o resumo. Meses futuros são recusados; mês corrente termina em hoje.
- `questionarioId` identifica o instrumento: o schema atual não possui código de questionário. Os nomes nos exemplos não autorizam conteúdo clínico.
- A tendência entre versões ou instrumentos distintos não deve ser inferida por comparar pontuações brutas. A direção e a escala exigem regras aprovadas; até isso existir, omitir a tendência/percentual e retornar pontuação e faixa da versão original. Os campos exemplificados não criam um novo motor de pontuação.
