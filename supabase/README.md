# Supabase do AppFoot

O Supabase guarda a biblioteca privada e a versão confirmada de cada carreira. Para instalar, você precisa de acesso de administrador ao **projeto Supabase que será usado pelo jogo**. Para jogar, basta abrir o app: não há formulário de conta, e-mail ou senha.

## 1. Preparar o projeto no painel

1. Em **Authentication**, habilite **Anonymous Sign-ins**. Na primeira abertura online o cliente usa `signInAnonymously()`; o Supabase cria uma identidade de Auth e a sessão assume o papel `authenticated`. A chave publishable identifica o projeto, mas não dá acesso a uma biblioteca por si só. Não programe limpeza automática de usuários anônimos em uso: a identidade é o vínculo do aparelho com seus saves.
2. Em **Authentication → Rate Limits**, revise o limite de entradas anônimas e acompanhe o uso antes de divulgar o app. Um limite muito baixo também pode bloquear jogadores legítimos na mesma rede. Consulte [Anonymous Sign-ins e prevenção de abuso](https://supabase.com/docs/guides/auth/auth-anonymous) e [limites do Supabase Auth](https://supabase.com/docs/guides/auth/rate-limits). CAPTCHA exige integração do cliente; não presuma que está ativo.
3. No **SQL Editor**, como proprietário, execute o conteúdo completo de [01-schema.sql](./01-schema.sql). Ele cria oito tabelas no schema privado `appfoot`, com RLS habilitada e nenhuma política de acesso direto (*default deny*). **Mantenha `appfoot` fora de Exposed schemas** na configuração da Data API. As funções que o jogo chama ficam em `public`; apenas `authenticated` recebe permissão de execução. Não abra tabelas ou views para `anon`.
4. Só depois do primeiro script, execute [02-catalog.sql](./02-catalog.sql) no mesmo projeto. Ele instala o catálogo inicial de 2025, com 20 clubes na A e 20 na B; atualizar o catálogo não reescreve carreiras existentes. Os dois scripts bastam no painel, sem instalar CLI, `psql`, extensões ou criar buckets de imagens.

**Atualização de instalações anteriores:** para incluir no pop-up confrontos de temporadas antigas que só existem nos arquivos do banco, execute [03-confrontos.sql](./03-confrontos.sql) uma vez no SQL Editor. A RPC de leitura `af_past_duels` exige sessão e vínculo com a biblioteca e confere a revisão do save. Não altera carreiras. O `01-schema.sql` atual já a inclui. As notas, a tabela da temporada corrente e os confrontos de edições encerradas com a versão nova funcionam sem essa migração.

**Apagar saves (build 3.1):** para o botão **Apagar** de **Meus saves** funcionar, execute [04-apagar.sql](./04-apagar.sql) uma vez no SQL Editor. Ele cria a RPC `af_delete`, que remove um save da sua biblioteca com as rodadas arquivadas dele, sem tocar em outros saves nem em cópias. Sem essa migração o app mostra "Exclusão indisponível" e nada é apagado.
## 2. Conectar o app

Na raiz do AppFoot, copie `.env.example` para `.env.local`. Se o modelo ainda não estiver presente, crie `.env.local` com estas duas linhas e substitua os exemplos pela URL e pela **publishable key** do mesmo projeto (painel **Connect / API Keys**):

```dotenv
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

Use **somente** a chave `sb_publishable_...`. O build publica somente a URL e a chave publishable em `appfoot-config.json`, visível para todos. Nunca coloque `service_role`, `sb_secret_...`, senha do banco ou chave da API-Football nesse arquivo, em mensagens ou no cliente. A [documentação das chaves](https://supabase.com/docs/guides/api/api-keys) explica a diferença. A API-Football só participa da [importação opcional de dados de desenvolvimento](../README.md#para-desenvolver).

Com **Node.js 22.12+** e npm, na pasta do AppFoot:

```sh
npm ci && npm run build
npm run preview
```

Abra a URL **Local** impressa pelo preview. No Mac, após o build, pode usar `iniciar.command` (porta 4173). Para desenvolvimento, use `npm ci && npm run dev`. Mudou `.env.local`? Reinicie o servidor de desenvolvimento ou refaça o build e sirva o novo `dist/`; iniciar o preview sozinho não recompila. Sem configuração, a edição com Supabase mostra instruções e não cria um save exclusivamente local.

No celular, use o mesmo app configurado para o mesmo projeto. Para instalar a PWA, publique **apenas `dist/`** em HTTPS. Na atualização, abra online, espere o download, **feche todas as abas e a janela instalada** e reabra. Não limpe os dados do site. Consulte [Produção e celular](../README.md#produção-e-celular).

**Se ainda abrir direto na carreira local:** você pode estar com a PWA anterior. Após gerar e servir o novo build, abra o app online, feche todas as janelas do AppFoot e reabra no mesmo endereço. Não limpe os dados do site antes de importar.

## 3. Criar, continuar e parear

- **Primeiro aparelho:** abra online → **Meus saves → Novo save**, dê um nome e escolha o clube. Para continuar, use **Abrir save**. Em **Arquivo de rodadas**, escolha save, temporada, rodada encerrada e confronto para ver placar, gols, forças e notas disponíveis, sem entrar na carreira.
- **Já jogava a versão local:** abra a versão configurada no mesmo navegador/perfil e endereço anterior (protocolo, domínio, porta e caminho). Se houver carreira compatível no IndexedDB, **Importar carreira local** permite dar um novo nome à cópia. O original continua no aparelho. Não troque de `localhost:4173` para `localhost:5173` esperando encontrar a mesma carreira.
- **Do PC para o celular (ou o contrário):** pause e espere **Sincronizado** no aparelho de origem. Clique em **QR Code para celular** no rodapé. No segundo aparelho, antes de criar ou importar qualquer save, escaneie com a câmera, abra o jogo e toque em **Conectar e abrir meus saves**. Nenhum código precisa ser digitado. Na rede local, mantenha o Mac ligado e os aparelhos no mesmo Wi-Fi de confiança. O fluxo manual de **Gerar código / Entrar com um código** continua como alternativa. Use os dois aparelhos online. O QR Code e o código manual valem até **10 minutos**, são de **uso único** e gerar um novo invalida o anterior da mesma biblioteca. Quem tem o convite pode ler e alterar **todos** os saves: não publique imagens do QR. Não há fusão de bibliotecas: o servidor recusa abandonar uma biblioteca com saves e o cliente bloqueia a troca se há envios pendentes. Nenhum SQL adicional é necessário para o QR.
- **Perdeu o aparelho:** se outro navegador/aparelho ainda tem uma sessão da biblioteca, gere nele um código novo e pareie o substituto vazio. Isso não revoga a sessão perdida. Sem nenhuma sessão restante nem um código ainda válido, o jogo não oferece recuperação por nome, e-mail ou senha. Pareie um segundo aparelho enquanto ainda tem acesso. O que nunca chegou ao banco só existe no aparelho de origem.
- **Conflito:** se dois aparelhos avançarem a mesma revisão, o original confirmado permanece e o progresso divergente recebe outro nome, `Nome (conflito xxxxxxxx)`. Reconecte o aparelho com a alteração, aguarde **Sincronizado** e use **Atualizar lista**; abra a versão que deseja continuar. Nenhuma mesclagem é necessária ou automática. Se **outra aba** do mesmo navegador tiver alterado a carreira, reabra o save antes de continuar.

### Offline, sincronização e backup

| Onde | O que fica lá |
|---|---|
| Postgres do projeto | Fonte oficial dos saves **confirmados**, catálogo e rodadas publicadas. Só o que recebeu confirmação estará disponível em outro aparelho. |
| IndexedDB do aparelho | Cópia de trabalho do checkpoint, catálogo/arquivos já obtidos e fila de gravações pendentes. **Salvo neste aparelho** ainda não significa **Sincronizado**. Após o primeiro acesso online, uma carreira já aberta pode continuar sem rede; não conte com um save ou arquivo nunca baixado. Reconecte e mantenha o app aberto para concluir o envio. |
| Cache da PWA | Arquivos para abrir o jogo offline: interface, configuração pública, bytes dos escudos/retratos e ícones. O catálogo dos clubes vem do Postgres, não do pacote da PWA. O catálogo e o checkpoint guardam referências às imagens, não esses bytes. O cache não recupera uma biblioteca nem substitui um backup. |
| Backup administrativo | Proteção do banco separado do aparelho. Confira retenção, possibilidade de restauração e disponibilidade de PITR em **Database → Backups**, conforme o plano. Para cópia independente, planeje exportação administrativa que cubra o schema privado e os vínculos de Auth; exportar uma planilha de estatísticas não restaura a biblioteca. [Backups do Supabase](https://supabase.com/docs/guides/platform/backups). |

## 4. Onde consultar cada dado

Para um jogador, use **Meus saves → Arquivo de rodadas**, **Elenco** e a **súmula**. Para o administrador, use o **Table Editor** (selecione `appfoot`) ou o **SQL Editor** como dono. As views são consultas de leitura, não tabelas adicionais nem endpoints públicos.

| Tabela em `appfoot` | Conteúdo |
|---|---|
| `catalog` | Snapshot inicial, temporada, hash do arquivo de origem e atribuição. Não reflete evolução durante o jogo. |
| `libraries`, `members` | Identificador da biblioteca e associação de cada `user_id` de Auth a ela. O nome do save não é credencial. |
| `pair_codes` | Hash do código vigente e expiração por biblioteca; o texto para digitar é mostrado no aparelho que o gerou. |
| `saves` | Nome, revisão, atualização e `state` (checkpoint completo): clubes, elencos atuais, calendário `fixtures`, `live`, `lastMatch` e `history` das temporadas. |
| `commit_ops` | Operações já aceitas e respectivas revisões, para que repetir um envio não o aplique duas vezes. Não guarda backups de cada checkpoint. |
| `rounds`, `round_data` | Índice por biblioteca/save/temporada/rodada e conteúdo imutável ligado por `rounds.data_id = round_data.id`: `matches`, `clubs`, `tables`, `topScorers`, `bestPlayers` e, no fechamento da edição, campeões, acessos e quedas. Uma cópia pode compartilhar o conteúdo das rodadas herdadas. |

### Consultas para copiar no SQL Editor

Descubra o par de IDs do save. Nos exemplos seguintes, substitua `11111111-1111-1111-1111-111111111111` pelo **library_id** e `22222222-2222-2222-2222-222222222222` pelo **save_id**. Ajuste `2025` e `1` para uma temporada e uma rodada **encerrada**. A rodada no checkpoint é a próxima a jogar (39 indica edição encerrada).

```sql
select season, jsonb_array_length(snapshot->'clubs') as clubes from appfoot.catalog;
select library_id, id as save_id, name, season, round, rev, updated_at
from appfoot.saves order by updated_at desc;
```

**Gols e demais lances.** `v_goals` traz uma linha por evento de gol com autor e minuto quando registrados. Para cartões, substituições e outros lances, use `v_matches.match.events`; a ordem do array desempata eventos do mesmo minuto. Os placares estão em `v_matches.home_goals` e `away_goals`, mesmo quando só há o resultado.

```sql
select division, home, away, minute, club_id, player_id, description
from appfoot.v_goals
where library_id = '11111111-1111-1111-1111-111111111111' and save_id = '22222222-2222-2222-2222-222222222222'
  and season = 2025 and round = 1
order by division, home, minute;

select m.division, m.home, m.away, e.lance->>'minute' as minuto,
       e.lance->>'type' as tipo, e.lance->>'team' as clube,
       e.lance->>'player' as atleta, e.lance->>'text' as descricao
from appfoot.v_matches m
cross join lateral jsonb_array_elements(m.match->'events') with ordinality as e(lance, ordem)
where m.library_id = '11111111-1111-1111-1111-111111111111' and m.save_id = '22222222-2222-2222-2222-222222222222'
  and m.season = 2025 and m.round = 1
order by m.division, m.home, e.ordem;
```

**Scouting, geral e potencial atuais.** `rating` é a estimativa de scouting da base (1–100, quando disponível); `overall` é a habilidade geral usada e alterada pelo motor (1–99). `potential` é o teto de evolução. `goals` e `minutes` são acumulados da temporada, não lances individuais.

```sql
select club_id, player_name, rating as scouting, overall as geral, potential, goals, minutes
from appfoot.v_players
where library_id = '11111111-1111-1111-1111-111111111111' and save_id = '22222222-2222-2222-2222-222222222222'
order by overall desc, player_name;
```

**Atuação e médias (0–10).** A nota daquele jogo está em `matches[].sides[].stats[].matchRating`; só quem jogou recebe nota. O elenco arquivado traz a média da temporada até a rodada, o número de jogos com nota e a média acumulada da carreira até ali. A média considera somente partidas com nota, não todos os jogos ou minutos. As views `appfoot.v_match_ratings` (por atuação) e `appfoot.v_round_players` (elenco e força ao encerrar a rodada) já expõem esses campos. Os exemplos abaixo mostram também como consultar diretamente os arquivos.

```sql
select m.division, m.home, m.away, lado->>'id' as clube, atleta->>'id' as atleta_id,
       (atleta->>'minutes')::int as minutos, (atleta->>'matchRating')::numeric as nota_no_jogo
from appfoot.v_matches m
cross join lateral jsonb_array_elements(m.match->'sides') as lados(lado)
cross join lateral jsonb_array_elements(lado->'stats') as stats(atleta)
where m.library_id = '11111111-1111-1111-1111-111111111111' and m.save_id = '22222222-2222-2222-2222-222222222222'
  and m.season = 2025 and m.round = 1 and (atleta->>'minutes')::int > 0
order by m.division, m.home, clube, atleta_id;

select c->>'name' as clube, p->>'name' as atleta, (p->>'matchRating')::numeric as ultima_atuacao,
       (p->>'averageMatchRating')::numeric as media_temporada, (p->>'ratedGames')::int as jogos_com_nota,
       (p#>>'{careerTotals,averageMatchRating}')::numeric as media_carreira
from appfoot.rounds r join appfoot.round_data d on d.id = r.data_id
cross join lateral jsonb_array_elements(d.data->'clubs') as clubes(c)
cross join lateral jsonb_array_elements(c->'players') as elenco(p)
where r.library_id = '11111111-1111-1111-1111-111111111111' and r.save_id = '22222222-2222-2222-2222-222222222222'
  and r.season = 2025 and r.round = 1
order by clube, atleta;
```

**Extensão administrativa prevista:** ao instalar a revisão que acrescenta `match_rating`, `average_match_rating` e `rated_games` a `appfoot.v_players`, consulte essas colunas para o checkpoint atual. `appfoot.v_match_ratings` dará acesso às atuações por confronto e `appfoot.v_round_players` ao elenco arquivado por rodada. As consultas acima independem dessa extensão.

**Força atual e histórica.** São três valores da escalação do clube: ataque, meio e defesa. `v_strength` lê a revisão atual; para saber quanto valiam ao fechar uma rodada, leia `clubs[].teamStrength` daquela rodada, não o elenco de hoje.

```sql
select season, round, rev, club_name, attack, midfield, defense
from appfoot.v_strength
where library_id = '11111111-1111-1111-1111-111111111111' and save_id = '22222222-2222-2222-2222-222222222222'
order by division, club_name;

select r.season, r.round, c->>'name' as clube, (c#>>'{teamStrength,attack}')::numeric as ataque,
       (c#>>'{teamStrength,midfield}')::numeric as meio, (c#>>'{teamStrength,defense}')::numeric as defesa
from appfoot.rounds r join appfoot.round_data d on d.id = r.data_id
cross join lateral jsonb_array_elements(d.data->'clubs') as clubes(c)
where r.library_id = '11111111-1111-1111-1111-111111111111' and r.save_id = '22222222-2222-2222-2222-222222222222'
  and r.season = 2025 and r.round = 1
order by clube;
```

**Legado:** a importação preserva o checkpoint e arquiva os placares ainda presentes no calendário da temporada. Só a última rodada pode ter a súmula detalhada do técnico e dados de elenco, quando disponíveis. O legado guardava a súmula do técnico e, para outros confrontos, em geral apenas o placar (`scoreOnly`). Não deduza autores, lances, notas ou forças históricas a partir de placares ou totais. Nos arquivos `legacy`, os elencos refletem o momento da captura; com partida em andamento, os dois clubes em campo são omitidos e os rankings daquela divisão podem faltar. Ausência de evento ou `NULL` não significa zero.

## 5. Espaço, cotas e continuidade

O contrato aceita até **64 saves por biblioteca**, nomes de **1–120 caracteres**, **32 MiB por checkpoint**, **4 MiB por arquivo de rodada** e até **38 arquivos / 16 MiB de arquivos por commit**. Os tetos em bytes se referem ao JSON em texto no banco; não são tamanhos típicos nem espaço reservado. Para medir o seu projeto sem incluir os bytes de imagens do app:

```sql
select c.relname as tabela, pg_size_pretty(pg_total_relation_size(c.oid)) as espaco_com_indices
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'appfoot' and c.relkind = 'r'
order by pg_total_relation_size(c.oid) desc;
```

Rodadas, elencos, índices e operações ocupam espaço conforme se joga. Não há estimativa fixa de temporadas por plano. Monitore [uso do projeto](https://supabase.com/docs/guides/platform/manage-your-usage), [tamanho do banco](https://supabase.com/docs/guides/platform/database-size), tráfego e Auth. Verifique também o espaço livre no aparelho: a fila offline depende dele. Aumentar a cota do projeto não aumenta o IndexedDB nem muda os limites por envio.
