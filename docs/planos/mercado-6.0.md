# Plano: mercado de transferências (build 6.0)

Status: **aprovado no desenho, ainda não executado.** Para retomar, peça "executar o plano do mercado". A execução deve ser dividida em agentes: um para o motor (tarefas 1 a 4), outro para a interface (tarefa 5), e um revisor independente no fim.

## Problema
Hoje o elenco de cada clube só muda com aposentadorias e base. Não há dinheiro, valor de jogador nem negociação.

## Decisões do usuário
- **Dinheiro:** caixa simples, sem salários. Orçamento inicial pela força média do elenco (cerca de R$ 20 mi nos pequenos a R$ 200 mi nos grandes). Receita: premiação por posição no fim da temporada e por resultados a cada rodada.
- **Valor do jogador (R$ milhões, padrão Brasileirão):** craque R$ 80–150 mi, titular médio R$ 10–25 mi, reserva R$ 1–5 mi. Considera overall, idade com potencial (jovem promissor vale mais) e momento: média de notas (peso maior nas últimas 5), gols, assistências e minutos. Nos últimos dias da janela, vendedores aceitam um pouco menos. Números são referências próprias, calibradas pelo simulador.
- **Janelas:** antes da rodada 1 a partir da 2ª temporada, e entre as rodadas 19 e 20 já na 1ª temporada. Cada janela tem 5 "dias de mercado", avançados por um botão "Avançar dia". Jogar a rodada fecha a janela (a IA resolve os dias restantes).
- **IA completa:** clubes compram e vendem entre si e fazem no máximo 1 proposta por dia pelos jogadores do usuário, priorizando quem está à venda.
- **Negociação:** o clube vendedor aceita, recusa ou contrapropõe, até 3 idas e vindas. O jogador sempre aceita.
- **Venda:** o usuário coloca o jogador à venda com um preço; também pode aceitar propostas espontâneas.
- **Elenco:** de 18 a 32 jogadores, sem empréstimos.
- **Interface:** aba "Mercado" com busca e filtros (posição, overall, idade, preço, clube), propostas recebidas e histórico da janela. Sem lista de observados. Telas simples e limpas; detalhes no cartão do jogador (mouse / segurar o dedo).

## Decisões de projeto (assumidas, podem ser revistas)
- Estatísticas da temporada viajam com o jogador (artilharia mostra o clube novo, com os gols somados).
- Propostas recebidas valem até o usuário avançar o dia.
- Após 3 recusas, o clube não negocia mais aquele jogador na janela.
- Histórico de transferências guardado só da temporada atual e da anterior.
- Com a janela fechada, a aba Mercado mostra o caixa e quando abre a próxima janela.

## O que o código mostrou (mapeamento feito antes do plano)
- Campos novos (`team.cash`, `c.market`, `c.transfers`, preço de venda no jogador) passam nas validações locais, da nuvem e do Supabase (`src/storage.js` `supported`, `src/cloud/payload.js` `checkpoint`, `supabase/01-schema.sql` `check_state`) sem mudar `version: 1`. Saves antigos recebem os campos na primeira abertura (padrão `??=`). **Não precisa mexer no Supabase.** `c.round` deve continuar entre 1 e 39 (a janela é um campo separado).
- Janela do meio: no fim de `tickMatch` (`src/game/index.js`), depois de `closeRoundRecord`, quando `c.round === 20`. Janela de pré-temporada: no fim de `nextSeason` (`src/game/season.js`), que só existe da 2ª temporada em diante; com `needsClub`, abrir depois de `chooseClub` (antes disso `managed` lança erro). `startMatch` fecha a janela.
- Ao mover um jogador, mover o MESMO objeto (preserva id único e leva estatísticas, suspensão, lesão, preparo, `p.seasons`). Depois de cada transferência, chamar `prepareXI(c, team, team.id === c.clubId, ...)` nos dois clubes e recalcular `teamStrength = lineupPower(team)`, senão `kickoff` da IA e `requireReadyXI` quebram com id ausente no `lineup`. `prepareXI` cria jovens da base se faltarem 11 aptos (consome RNG e pode inflar o elenco).
- O catálogo tem clubes com até 39 jogadores: a regra só impede comprar acima de 32; a IA vende o excesso primeiro.
- Distorções conhecidas: `leagueSnapshot`/`bestPlayers` (`src/game/record.js`) agrupam pelo clube atual; `v_round_players` no Supabase mostra o mesmo jogador em clubes diferentes antes/depois da rodada 20; a súmula da rodada 19 mostra id cru de quem foi vendido (fallback).
- Aleatoriedade: `random(c)` é um LCG em `c.seed` (`src/game/squad.js`). Usar um fluxo próprio do mercado (`c.market.seed`, derivado uma vez de `random(c)` ao abrir) e manter o valor do jogador como função pura (sem RNG), para negociar não mudar os sorteios das partidas.
- Interface (`src/ui/app.js`): páginas em `primary`/`titles`/`group`, `view()`, ação genérica `action` (switch em `data-act`), forms no listener de `submit`, painéis via `openSheet` (acrescentar tipos e foco inicial), `apply`/`persist`/`notify`. Incluir as ações novas na lista de `writeBlocked`. Parâmetros novos de filtro precisam entrar nas listas de limpeza de `href()` (`src/ui/kit.js`) e `go()`. Filtrar com `go()` volta ao topo; preferir `history.replaceState` + `render()`. Ícone novo em `paths` de `kit.js`. A barra do celular tem 4 colunas fixas em `styles.css` (`.bottom-nav` com `repeat(4,…)`): passar para 5. O cartão do jogador (`playerCards` em app.js) só procura no próprio elenco: trocar o callback para buscar em todos os clubes (`playerCard` em `src/ui/squad.js`). Listar ~1000 jogadores de uma vez pesa no celular: paginar de 20 em 20.
- Simulador (`scripts/sim/calibrate.mjs`): `playSeason` sempre parte de `copy(base)` e não chama `nextSeason`; para a seção `mercado`, criar um encadeamento de temporadas com as janelas e recalcular `ranked`/`strengthOf` depois do mercado.

## Fluxo
```mermaid
flowchart LR
  R19[Fim da rodada 19<br/>ou nova temporada] --> A[Janela abre · dia 1 de 5]
  A --> D{Você}
  D -->|busca e faz oferta| N[Clube aceita, recusa<br/>ou contrapropõe · até 3x]
  D -->|põe à venda| V[IA prioriza esse jogador]
  D -->|Avançar dia| IA[IA negocia entre clubes<br/>+ até 1 proposta para você]
  IA --> A2[Dia seguinte · vendedores<br/>baixam o preço no fim]
  A2 --> D
  D -->|Jogar rodada| F[Janela fecha · IA resolve<br/>os dias que faltam]
```

## Tarefas
1. **Dinheiro e valor do jogador.** Novo `src/game/market.js` com o valor (função pura), caixa inicial pela força do elenco, premiação por vitória/empate em `tickMatch` e por posição em `archive`; saves antigos recebem caixa ao abrir. Teste: seção `dinheiro` no simulador (informativa). Demo: valores de jogadores conhecidos e caixa após uma temporada.
2. **Janela e dias de mercado.** `openWindow` / `advanceDay` / `closeWindow`; abertura na rodada 20 e na nova temporada (ou após escolher clube); `startMatch` fecha; sorteio próprio do mercado. Teste: script que joga até a rodada 20, abre, avança 5 dias e fecha ao jogar.
3. **IA negocia entre clubes.** Clubes com necessidade e dinheiro reforçam a posição mais fraca e vendem excesso, respeitando 18–32 e goleiros suficientes; refazer escalação dos dois clubes; registrar negócios. Teste: seção `mercado` com 5 temporadas seguidas (negócios por janela, caixa não estoura nem zera, elencos sempre 18–32 com goleiro, força não concentra demais) e metas antigas sem regressão.
4. **Negociações do técnico.** Fazer oferta (aceita/recusa/contraproposta até 3x), colocar e tirar da venda, responder propostas da IA (até 1 por dia, priorizando à venda), desconto nos últimos dias; revalidar caixa, limite do elenco e posse do jogador ao fechar. Teste: script com aceitar, recusar, 3 contrapropostas, caixa insuficiente e elenco cheio.
5. **Aba Mercado.** Topo com caixa, "Dia X de 5" e **Avançar dia**; abas internas Buscar / Propostas / Vender / Histórico; filtros aplicados de uma vez e resultados de 20 em 20; linha com posição, nome, clube, overall e preço (o resto no cartão do jogador, que passa a funcionar com qualquer clube); painéis de oferta, proposta e venda; no Início só o aviso curto "Janela aberta · dia 2 de 5"; Jogar rodada avisa que fecha a janela; celular com 5 abas. Teste: sintaxe e build (nada testado no navegador).
6. **Fechamento.** Simulador completo com três sementes, build 6.0 em `src/version.js`, `SPEC.md` e `README.md` atualizados. Nada vai para o Git sem pedido.

## Regras que continuam valendo
- Recuperação de preparo 23 (12 lesionado), expulsões reduzidas e troca obrigatória de lesionado não mudam.
- Todas as metas do `npm run sim` precisam continuar ok.
- Telas simples e limpas (`.kiro/steering/appfoot-design.md`).
- Build sobe conforme `.kiro/steering/appfoot-build.md`.
