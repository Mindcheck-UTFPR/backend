# Contrato Compartilhado de Dashboard e Histórico (MIND-26)

Status: **definido** para alinhamento com consumidores (frontend) e implementação nas histórias filhas.

Relacionados:
- **MIND-26** (subtarefa de definição de contratos compartilhados)
- **MIND-27** (história-pai: consultas pessoais e dashboard)
- **MIND-64** (implementação de resumo semanal, série de humor e fatores registrados)
- **MIND-67** (implementação de histórico paginado)
- `docs/CONTRATO-CHECKIN.md` (endpoints já implementados em `/checkins`)
- `prisma/schema.prisma` (tabelas `checkin_diario`, `avaliacao`, `resultado`, `faixa_interpretacao`, `questionario`, `questionario_versao`)

Esta tarefa (**MIND-26**) **define** filtros, períodos, índices de banco, paginação e payloads de leitura das consultas pessoais do usuário. **Não implementa** os endpoints (entregues em `MIND-64` e `MIND-67`) nem duplica rotas já existentes de check-in ou avaliações.

---

## 1. Regras Gerais e Segurança

- **Autenticação:** `Authorization: Bearer <accessToken>`. O `usuarioId` é extraído exclusivamente pelo `autenticacaoMiddleware` a partir do token JWT de sessão. Nenhum parâmetro de query ou body aceita `usuarioId`.
- **Ownership estrito:** somente o dono acessa seus próprios dados (`WHERE usuario_id = usuarioIdSessao`). Consultas por ID individual que não existam ou pertençam a outro usuário retornam `404` para evitar enumeração.
- **Fuso horário de referência:** Horário de Brasília (`America/Sao_Paulo`) para cálculo de `hoje`, janelas semanais (`7d`, `14d`, `30d`) e validação de datas `YYYY-MM-DD`. Timestamps (`criadoEm`, `editadoEm`, `calculadoEm`) são serializados em UTC (ISO 8601).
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
| **Resumo semanal, série de humor e fatores agregados** | **`GET /dashboard/resumo`** (`MIND-64`) | **Definido aqui** |
| **Histórico pessoal paginado unificado (check-ins + avaliações)** | **`GET /dashboard/historico`** (`MIND-67`) | **Definido aqui** |

---

## 3. Filtros, Períodos e Paginação Compartilhada

### 3.1 Filtros de Período (`MIND-64` e `MIND-67`)

| Parâmetro | Tipo | Obrigatório | Regra |
|---|---|---|---|
| `periodo` | `string` | Não | Atalho de janela retroativa inclusiva até `hoje` (`America/Sao_Paulo`): `7d` (padrão no resumo), `14d` ou `30d`. Proibido combinar com `dataInicio` ou `dataFim`. |
| `dataInicio` | `YYYY-MM-DD` | Não | Data inicial inclusiva (fuso `America/Sao_Paulo`). |
| `dataFim` | `YYYY-MM-DD` | Não | Data final inclusiva (fuso `America/Sao_Paulo`). Deve ser maior ou igual a `dataInicio` e não pode ser futura em relação a `hoje`. |

- **Limite de janela:** o intervalo `dataFim - dataInicio` não pode ultrapassar **365 dias** (`400 ENTRADA_INVALIDA`).
- **Erro de combinação:** enviar `periodo` junto com `dataInicio` ou `dataFim` retorna `400 ENTRADA_INVALIDA`.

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
| `checkin_diario` | `checkin_diario_usuario_data_unique` | `(usuario_id, data)` | **Existente.** Cobre `WHERE usuario_id = $1 AND data BETWEEN $2 AND $3 ORDER BY data DESC`. |
| `avaliacao` | `avaliacao_usuario_id_idx` | `(usuario_id)` | **Existente.** Filtra avaliações do usuário. |
| `avaliacao` | `idx_avaliacao_usuario_criado_em` | `(usuario_id, criado_em DESC)` | **Recomendado.** Otimiza ordenação cronológica e filtro por período sem sort em memória. |
| `resultado` | `resultado_avaliacao_unique` | `(avaliacao_id)` | **Existente.** Join 1:1 com `avaliacao` e `faixa_interpretacao`. |

---

## 5. Contratos dos Endpoints

### 5.1 Resumo Semanal, Série de Humor e Fatores (`MIND-64`)

- **Rota:** `GET /dashboard/resumo`
- **Query params:** `periodo` (`7d` | `14d` | `30d`, padrão `7d`) **ou** `dataInicio` + `dataFim` (`YYYY-MM-DD`).
- **Sucesso:** `200 OK`

```json
{
  "periodo": {
    "dataInicio": "2026-11-24",
    "dataFim": "2026-11-30",
    "diasTotais": 7
  },
  "resumo": {
    "diasRegistrados": 5,
    "humorPredominante": "bom",
    "mediaIntensidade": 3.8,
    "mediaSonoHoras": 7.4
  },
  "serieHumor": [
    {
      "data": "2026-11-24",
      "humor": "neutro",
      "intensidade": 3
    },
    {
      "data": "2026-11-25",
      "humor": "bom",
      "intensidade": 4
    }
  ],
  "fatores": {
    "sonoHoras": {
      "media": 7.4,
      "registros": 5
    },
    "estudou": {
      "diasSim": 4,
      "diasNao": 1
    },
    "atividadeFisica": {
      "diasSim": 3,
      "diasNao": 2
    },
    "relacoes": {
      "media": 4.0,
      "registros": 3
    }
  },
  "ultimoResultado": {
    "avaliacaoId": "18",
    "questionario": "PHQ-9",
    "versao": "1.0",
    "pontuacao": 6,
    "faixa": {
      "codigo": "leve",
      "rotulo": "Sintomas leves"
    },
    "calculadoEm": "2026-11-28T18:10:00Z"
  }
}
```

**Regras de borda (`200 OK` sem dados):**
- Sem check-ins no período: `diasRegistrados: 0`, `humorPredominante: null`, `mediaIntensidade: null`, `mediaSonoHoras: null`, `serieHumor: []`, contadores booleanos em `0` e médias de fatores em `null`.
- Sem avaliações concluídas: `ultimoResultado: null`.
- `pontuacao` preserva exatamente o valor inteiro gravado em `resultado.pontuacao`.

---

### 5.2 Histórico Pessoal Paginado (`MIND-67`)

- **Rota:** `GET /dashboard/historico`
- **Query params:** `pagina` (padrão `1`), `limite` (padrão `20`), `tipo` (`todos` | `checkin` | `avaliacao`, padrão `todos`), `dataInicio` (opcional), `dataFim` (opcional).
- **Sucesso:** `200 OK`

```json
{
  "itens": [
    {
      "tipo": "checkin",
      "id": "42",
      "data": "2026-11-30",
      "humor": "bom",
      "intensidade": 4,
      "sonoHoras": 7.5,
      "estudou": true,
      "atividadeFisica": false,
      "criadoEm": "2026-11-30T14:00:00Z"
    },
    {
      "tipo": "avaliacao",
      "id": "18",
      "data": "2026-11-28",
      "questionario": "PHQ-9",
      "pontuacao": 6,
      "faixaRotulo": "Sintomas leves",
      "criadoEm": "2026-11-28T18:10:00Z"
    }
  ],
  "pagina": 1,
  "limite": 20,
  "temProxima": false
}
```

- Os itens são ordenados de forma decrescente pela data/instante de referência (`data` / `criadoEm`).
- O campo `observacao` (`eventos`) não é retornado na listagem resumida para manter o payload leve; para detalhes completos de um check-in, o cliente consome `GET /checkins/:id`.

---

## 6. Tabela de Erros

| Status | Código | Quando ocorre |
|---|---|---|
| `400` | `ENTRADA_INVALIDA` | Período fora de `7d`/`14d`/`30d`, `dataInicio > dataFim`, data futura, janela > 365 dias, mistura de `periodo` com `dataInicio`/`dataFim`, ou `pagina`/`limite`/`tipo` inválidos. |
| `401` | `SESSAO_INVALIDA` | Token JWT ausente, inválido ou expirado. |
| `404` | `RECURSO_NAO_ENCONTRADO` | Registro específico não encontrado ou pertencente a outro usuário. |

---

## 7. Critérios de Aceite e Casos de Teste (`MIND-64` / `MIND-67`)

1. **Isolamento de ownership:** Usuário A nunca visualiza check-ins, métricas agregadas ou resultados de avaliações do Usuário B.
2. **Autenticação obrigatória:** Requisições sem `Authorization: Bearer <token>` válido retornam `401 SESSAO_INVALIDA`.
3. **Validação de períodos e filtros:** Rejeitar com `400 ENTRADA_INVALIDA` quando `dataInicio > dataFim`, intervalo > 365 dias, data futura ou combinação de `periodo` com `dataInicio`/`dataFim`.
4. **Respostas vazias estáveis:** Usuário sem check-ins ou avaliações recebe `200 OK` com estruturas previsíveis (`[]` e `null`) sem erro `500`.
5. **Paginação consistente:** Validar cálculo de `temProxima` (`true` quando há `limite + 1` itens) e filtro `tipo` (`todos`, `checkin`, `avaliacao`).
6. **Privacidade:** Verificar header `Cache-Control: no-store` e garantir ausência de dados pessoais nos logs.