# AppFoot

Você é o técnico de um clube da Série A: escala o time, acompanha a partida lance a lance e disputa o Brasileirão. A Série B também joga cada rodada e fornece os quatro promovidos. O jogador não precisa cadastrar e-mail ou senha nem ter chave da API-Football. As carreiras ficam na biblioteca privada **Meus saves**, no Supabase.

## Jogar no computador

**Se o app já está publicado e configurado**, abra o endereço online e vá a **Meus saves**. Os passos abaixo são só para quem vai hospedar ou desenvolver o jogo.

1. No projeto Supabase, ative **Anonymous Sign-ins**. No **SQL Editor**, execute `supabase/01-schema.sql` e depois `supabase/02-catalog.sql`. O [guia do banco](./supabase/README.md) explica permissões, catálogo, consultas e backups.
2. Na raiz do AppFoot, copie `.env.example` para `.env.local`. Preencha `VITE_SUPABASE_URL=https://<project-ref>.supabase.co` e `VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...` com os dados do seu projeto. Use somente a chave **publishable**, nunca `service_role`, `sb_secret_...`, senha do banco ou chave da API-Football.
3. Com **Node.js 22.12+** e npm, abra o Terminal na pasta do projeto:

   ```sh
   npm ci && npm run build
   npm run preview
   ```

Abra o endereço **Local** do preview (normalmente `http://localhost:4173/`). **No Mac**, depois do build, você também pode abrir `iniciar.command` pelo Finder. O atalho usa a porta 4173, recompila sozinho quando o código mudou, mostra no Terminal "AppFoot online" com o número da build e os endereços do Mac e da rede. Se já houver um servidor do AppFoot em segundo plano, ele pergunta se deve reiniciá-lo na janela, para você poder encerrar com `Ctrl+C`. Para desenvolver, use `npm ci && npm run dev` (normalmente `http://localhost:5173/`). Deixe o Terminal aberto enquanto joga; `Ctrl+C` encerra o servidor. Ao mudar `.env.local`, reinicie o dev ou gere outro build antes do preview.

**Sem configuração**, a edição com Supabase exibe instruções; não cria save novo só local. A carreira antiga em IndexedDB é preservada. Depois de configurar, abra o **mesmo endereço, navegador e perfil** usados antes. Em **Meus saves → Importar carreira local**, dê um novo nome à cópia. Essa importação é opcional e mantém o original no aparelho.

### Sua primeira rodada

1. Em **Meus saves → Novo save**, dê um nome à carreira e toque em **Começar nova carreira**. Selecione um clube da **Série A** e toque em **Assumir clube**. O time já começa escalado em 4-4-2.
2. Em **Elenco**, toque no titular no campo ou na lista **Titulares**. Antes do jogo, escolha **Ver perfil** para consultar estatísticas ou **Substituir** para abrir o banco. Na pausa e no intervalo, tocar no titular já abre o banco. Os reservas aptos da mesma posição aparecem primeiro; toque no nome de quem entra para efetivar a troca. Fechar a lista não altera o time. Antes da partida, mudar a **Formação** mantém os mesmos titulares. Se faltar, por exemplo, um atacante no 4-3-3, escolha pelo nome quem vai jogar ali e confira a perda de força antes de confirmar. **Cancelar** mantém o time anterior. Para usar um especialista do banco, toque no titular e escolha **Substituir** depois de confirmar o esquema. Se preferir refazer o time inteiro, **Escalação automática** escolhe pela força (overall e preparo), só nas posições naturais. Se faltar especialista apto, ela não altera nada. **Preparo**, ao lado, faz o mesmo pelos mais descansados: em cada posição escolhe o de maior preparo entre os que têm overall até 15 pontos abaixo do melhor. Em **Tática**, o botão **Esquemas salvos** abre a lista; ali, dê um nome à formação e à tática atuais e aplique depois quando quiser; a escalação não é guardada. Passando o mouse em **Elenco** na barra lateral aparece **Estatísticas**, com o top 10 de gols, assistências e médias do seu time (no celular, o link fica no topo do Elenco).
3. Em **Início → Jogar rodada**, acompanhe placar e lances. Aos 45 minutos, o jogo para automaticamente. Toque em **Fazer substituições** para ajustar o time ou em **Iniciar 2º tempo** para seguir sem trocar ninguém. Se fizer trocas, volte ao placar para iniciar o segundo tempo. Nos demais minutos, você ainda pode usar **Pausar jogo → Escalação e tática**. **Acelerar a 4×** muda a velocidade, não as regras. Há torcida nos gols e apitos no intervalo (2) e no fim (3), sintetizados pelo navegador; **Som ligado/desligado** silencia. Em partida ao vivo, **Espaço** pausa o jogo. Se um titular seu se lesionar durante a partida, o jogo pausa e só continua depois que você trocar o lesionado (se houver troca e reserva disponíveis). No computador, as teclas **1**, **2**, **3**, **4** e **5** abrem Início, Elenco, Partidas, Classificação e Mercado. O cartão da próxima partida mostra a posição do adversário na tabela.
4. No apito final, o quadro **Gols e assistências** aparece logo abaixo do placar: cada gol traz minuto, clube, autor e quem deu o passe, quando houver, com a marca **pênalti**, **falta**, **de cabeça** ou **contra** quando for o caso. Ele também aparece no arquivo de rodadas. Gols anteriores à atualização não recebem assistências retroativas. **Partidas** mostra os confrontos e **Classificação** mostra tabela e artilharia de ambas as divisões. Depois da 38ª rodada, abra o balanço e escolha **Iniciar próxima temporada**. Se seu clube caiu, você precisa assumir um dos 20 da nova Série A para continuar a mesma carreira.

**Cartão do jogador:** em **Elenco** (campo, listas e reservas) e no **Mercado**, passe o mouse sobre um jogador no computador ou segure o dedo nele por meio segundo no celular. O cartão mostra posição, idade, geral, preparo, média, valor e até duas características, com o efeito de cada uma. Soltar o dedo fecha o cartão sem acionar o jogador; um toque curto continua abrindo as ações de sempre. A lista completa de características está em **Ver perfil**.

**Notas e confrontos:** antes de jogar, cada jogador em **Elenco** mostra, sob o nome, uma barra verde de preparo com o percentual e **Média: nota** da temporada (`—` se ainda não tem nota). Durante a partida, a mesma linha mostra a nota do jogo. A nota vale pela **vaga em que o jogador atuou**: quem joga improvisado perde pontos, e gols sofridos pesam mais para goleiro e defensor. Perder um pênalti e marcar contra tiram pontos; defender um pênalti dá pontos ao goleiro. Durante a partida, abra **Atuação atual (0–10)** e toque no time para ver as notas minuto a minuto. Na pausa, o elenco mostra a nota provisória no lugar da média. Em **Classificação → Tabela**, toque no clube para ver os últimos três confrontos encerrados que você disputou contra ele, inclusive em outras temporadas. Se houver menos de três, aparecem apenas os existentes.

**Para continuar**, use **Meus saves → Abrir save**. **Apagar** remove o save de vez, com confirmação, da nuvem e do aparelho (exige internet e a migração `supabase/04-apagar.sql`); outros aparelhos conectados deixam de listá-lo na próxima atualização da lista. Em **Arquivo de rodadas**, você pode consultar os confrontos, gols, notas e forças de uma rodada encerrada. **Salvo neste aparelho** indica que o navegador guardou o progresso, mas o envio ainda pode estar pendente. Aguarde **Sincronizado** antes de trocar de dispositivo. Em caso de conflito entre aparelhos, o original fica intacto e a versão divergente aparece na lista como cópia com `conflito` no nome.

**Para jogar no PC e no celular**, espere **Sincronizado** no aparelho de origem e clique em **QR Code para celular** no canto inferior esquerdo. Escaneie com a câmera do celular, abra o endereço e toque em **Conectar e abrir meus saves**. Não é preciso digitar nada. Faça isso antes de criar um save no segundo aparelho. O QR Code permite acesso à biblioteca inteira, vale até 10 minutos e só pode ser usado uma vez; não compartilhe capturas de tela. Depois do primeiro vínculo, basta voltar pelo mesmo navegador e endereço. O código manual continua disponível como alternativa em **Meus saves**. Se perder um deles, gere novo código em outro que ainda tenha acesso. [Detalhes do pareamento e da recuperação](./supabase/README.md#3-criar-continuar-e-parear).

## Mercado de transferências

Abra a aba **Mercado** (tecla **5**). No topo ficam o seu **caixa** (em R$ milhões) e o dia da janela.

- **Janelas:** depois da rodada 19 e, a partir da 2ª temporada, também antes da rodada 1. Cada uma tem **5 dias**. Toque em **Avançar dia** para os clubes negociarem e chegarem propostas. **Jogar rodada** fecha a janela, e os dias que faltam são resolvidos sozinhos.
- **Comprar:** em **Buscar**, filtre, toque no jogador e faça a oferta. O clube aceita, recusa ou faz uma contraproposta; são até 3 ofertas por jogador na janela. Os principais custam mais, e o pedido cai um pouco nos últimos dias.
- **Vender:** em **Vender**, toque em **Colocar à venda** e informe o preço. Isso aumenta a chance de receber proposta por ele; pedindo mais de 1,4 vez o valor, a chance não aumenta.
- **Propostas:** chega no máximo uma por dia. **Aceitar**, **Recusar** ou **Contrapropor**; ela some ao avançar o dia.
- **Limites:** elenco de 18 a 32 jogadores, com pelo menos 2 goleiros. Sem salários nem empréstimos. O dinheiro vem das vendas, das vitórias e empates e da posição no fim da temporada.
- **Histórico:** mostra as transferências da temporada atual e da anterior.

## Como o resultado é decidido

O placar sai de uma simulação minuto a minuto, e a escalação pesa de verdade:

- **Overall na vaga:** o que conta é o overall do jogador **na vaga em que ele joga**. Um meia na defesa rende 84% do overall; um atacante de zagueiro, 55%. No gol é o pior caso: jogador de linha rende só 15% a 17%, e goleiro na linha, 18% a 25%. Na simulação, um meia no gol sofre de 1,8 a 3,5 vezes mais gols e perde de 60% a 90% dos jogos contra um time parecido.
- **Preparo:** cansaço derruba a força. Com 80% de preparo o jogador rende 96%, com 60% rende 85%, com 40% rende 70% e com 0% rende 35%. Time cansado perde pontos.
- **Tática:** postura ofensiva cria mais ataque, mas deixa a defesa aberta e dá mais lances aos dois lados; a defensiva fecha a defesa e contra-ataca time ofensivo. Marcação intensa protege mais, cansa mais, rende mais cartões e cede mais faltas e pênaltis. Ritmo acelerado gera mais lances, cansa mais e favorece o time melhor; o cadenciado ajuda o mais fraco.
- **Formação:** não existe uma melhor contra todas. O 3-5-2 leva vantagem no meio contra o 4-4-2, o 4-3-3 abre as pontas do 3-5-2 e o 4-4-2 se dá bem contra o 4-3-3. Os adversários jogam em 4-4-2, então o 3-5-2 costuma render mais contra eles.
- **Moral e forma:** time confiante e em boa sequência rende um pouco mais.
- **Goleiro:** quem chuta contra quem defende importa: a qualidade do chute e a chance de defesa comparam a força do atacante com a do goleiro.
- **Lances:** a jogada nasce de bola rolando, escanteio, falta direta ou pênalti. A finalização pode ser de cabeça e terminar em gol, defesa, bloqueio, trave ou para fora. Também há gol contra, que vale no placar e não entra na artilharia.
- **Características:** as 14 têm efeito, cada uma na sua situação, mas o overall continua mais importante. Finalização, cabeceio, cruzamento, passe, armação e velocidade ajudam no ataque; drible cava faltas e pênaltis; desarme e marcação seguram o adversário; posicionamento, saída do gol, defesa de pênaltis e reflexos ajudam o goleiro (posicionamento também faz o jogador de linha finalizar mais); resistência faz cansar menos. Em desarme, marcação e drible, ter mais jogadores que a média dos elencos ajuda, com ganho cada vez menor, e ter menos atrapalha.
- **Hora do gol:** saem mais lances no fim do jogo, principalmente do minuto 76 em diante.
- **Posse:** o número na tela varia de um jogo para outro e é só estatística; quem cria os lances é decidido pelo meio-campo.

**Aviso:** colocar um jogador fora da posição, ou escalar um time cansado, derruba o rendimento de forma real. Antes de jogar, confira os avisos de improviso em **Elenco** e a barra de preparo de cada titular.

Com isso, o favorito claro em casa vence de 55% a 66% das vezes, e times parelhos em casa vencem de 42% a 50%. Esses são números de projeto da simulação. A média de gols segue a da Série A de 2023 a 2025 (1,45 do mandante e 1,03 do visitante).

### Novidades da build 6.1

- Os times do computador compram para as posições que faltam e vendem o excesso: depois de uma janela, ninguém fica com mais de 5 goleiros, 12 defensores, 12 meias ou 9 atacantes. O seu elenco não tem esse limite.

### Novidades da build 6.0

- **Mercado de transferências:** compre e venda jogadores; os outros clubes também negociam entre si.
- Cada clube tem caixa e cada jogador, um valor, que aparece no cartão.
- Em saves antigos, a primeira janela abre depois da rodada 19; se você já passou dela, na temporada seguinte.

### Novidades da build 5.1

- Todas as 14 características agora têm efeito na partida. As novas:
  - **Desarme:** o adversário cria menos chances.
  - **Marcação:** o adversário converte menos.
  - **Velocidade:** finaliza mais com a bola rolando.
  - **Drible:** cava mais faltas e pênaltis.
  - **Resistência:** cansa menos.
  - **Posicionamento:** o goleiro pega mais cabeçadas; o jogador de linha finaliza mais.
  - **Saída do gol:** o goleiro pega mais chutes com o pé, na bola rolando e no escanteio.

### Novidades da build 5.0

- Os lances têm origem (bola rolando, escanteio, falta direta ou pênalti), com cabeçada, bloqueio, trave, gol contra e narração nova.
- A súmula marca gols de pênalti, de falta, de cabeça e contra.
- Sete características dos jogadores passam a ter efeito na partida.
- Pênalti perdido ou defendido e gol contra contam na nota.
- Cartão do jogador ao passar o mouse ou segurar o dedo, na tela **Elenco**.
- Saves antigos continuam funcionando; resultados já jogados não mudam.

### Novidades da build 4.0

- O motor foi calibrado com as médias da Série A de 2023 a 2025.
- Mais lances e gols no fim do jogo.
- Menos defesas de goleiro, e a posse exibida varia mais de um jogo para outro.
- Mais cartões amarelos (cerca de 5 por jogo); as expulsões ficam abaixo do real, por escolha do jogo.
- Os adversários fazem substituições do 2º tempo até os minutos finais, cerca de 5 por time.
- Cada defensor pesa mais na defesa do time.
- Saves antigos continuam funcionando; resultados já jogados não mudam.

### Novidades da build 3.0

- Motor de partida reformulado: a força de cada jogador depende da vaga em que ele joga, do preparo, do moral e da forma.
- Goleiro improvisado e jogador de linha no gol rendem muito pouco; goleiro no ataque quase não marca.
- Preparo pesa mais: de 100% a 0% a força cai de 100% para 35%.
- Quem chuta e a defesa do goleiro dependem da força de cada um.
- A diferença de força entre os times pesa mais no resultado, e times parelhos ficam equilibrados.
- Postura, marcação e ritmo têm efeitos mais claros; as formações formam um ciclo de vantagens.
- A nota vale pela vaga em que o jogador atuou, conta assistências e gols sofridos em campo e desconta o improviso. **Média** e **Nome do jogo** seguem a nota nova.
- Saves e partidas ao vivo antigos continuam funcionando. Partidas novas usam outra sequência de sorteios; resultados já jogados não mudam.

## Produção e celular

No celular, o jogo mantém a escala normal ao tocar duas vezes, fazer pinça ou preencher um campo. Você ainda pode deslizar as tabelas para os lados.

O build gera `dist/`. Para uso em um endereço permanente, hospede **o conteúdo de `dist/`** em um servidor estático **HTTPS**, mantendo a estrutura das pastas. Não publique a pasta do projeto. O preview é para uso local; a interface é estática e se conecta ao projeto Supabase configurado no build.

**Para abrir no celular pela rede do Mac:** use `iniciar.command` em um Wi-Fi de confiança e escaneie o **QR Code para celular**. Mantenha o servidor aberto e os aparelhos na mesma rede. Se um preview antigo estiver rodando apenas em `localhost`, encerre-o com `Ctrl+C` e abra o atalho novamente. Para desenvolvimento na rede, use `npm run dev -- --host 0.0.0.0`. Em uma hospedagem HTTPS, o QR Code abre o endereço publicado, inclusive quando o app está em uma subpasta. `localhost` no celular aponta para o próprio celular. Um IP da rede via HTTP pode servir a página, mas não é um contexto seguro para o *service worker*. Use a URL HTTPS da versão de produção para instalar e jogar offline no aparelho.

**No iPhone:** abra a URL HTTPS no Safari → **Compartilhar → Adicionar à Tela de Início**. Se aparecer **Abrir como App**, ative e confirme em **Adicionar**. Abra pelo ícone ainda com conexão. No Android ou computador, procure **Instalar aplicativo** no menu do navegador, se disponível. [Guia oficial da Apple](https://support.apple.com/pt-br/guide/iphone/iphea86e5236/ios).

**Antes de ficar sem conexão:** abra online, na versão de produção, o save que pretende jogar. Em **Instalar app → Jogar sem conexão**, aguarde **Pronto para jogar offline neste navegador**. Esse aviso confirma o download dos arquivos do app, não o envio da carreira nem de todas as rodadas. O IndexedDB mantém a cópia de trabalho e a fila para sincronizar quando houver rede. O Supabase é a fonte oficial do progresso confirmado. O servidor de desenvolvimento não oferece o precache. Para atualizar a PWA, abra online, deixe baixar a nova versão, **feche todas as abas do AppFoot e a janela do app instalado** e reabra. Não limpe os dados do site: você pode perder a sessão e os envios pendentes.

## Quais dados estou usando?

Os **participantes** são os das Séries A e B de **2025**. Os **elencos e idades** são do patch comunitário **2027.15**, não uma lista oficial de inscritos em 2025. São 1.245 atletas de fonte e dois reservas simulados do Paysandu. Notas e potencial são estimativas. Os 40 clubes exibem escudos da API-Football, incluídos no aplicativo para uso offline. Os retratos ainda usam a silhueta local. A troca dos escudos também vale para saves existentes, sem importar dados de jogadores nem alterar a temporada.

**Onde ver os créditos:** no jogo, abra **Carreira → Créditos e licenças**, leia [CREDITS.md](./CREDITS.md) no projeto ou abra `credits.txt` no endereço do app (ex.: `http://localhost:5173/credits.txt` em desenvolvimento). Ao distribuir, mantenha os créditos acessíveis: [Brasfoot-Next e colaboradores](https://github.com/Brasfoot-Next), [banco no commit utilizado](https://github.com/Brasfoot-Next/database/tree/0e8cd437110adfa79252732a0e6f2f300dab6ac0), alterações do AppFoot e [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) para a base adaptada. Os resultados de [openfootball](https://github.com/openfootball/south-america/tree/87c56de7a684f1de9e907e22ea09e990284a3e93/brazil) e os monogramas/silhueta do AppFoot são CC0. Essas licenças não concedem direitos a escudos ou fotos oficiais.

## Para desenvolver

| Onde | O que procurar |
|---|---|
| `index.html`, `src/main.js`, `src/storage.js` | Entrada da página, inicialização e formato da carreira local antiga. |
| `supabase/`, `src/cloud/` | [Instalação do banco e consultas SQL](./supabase/README.md); catálogo, RPCs, biblioteca privada e fila offline. |
| `src/ui/`, `src/game/` | Tela Meus saves, arquivo de rodadas e telas de jogo; regras da escalação, partidas, calendário, temporadas e mercado. |
| `public/data/` | `league.json` é a origem do catálogo inicial instalado pelo seed SQL; `images/` contém recursos do app e `provenance/` registra a origem do snapshot. |
| `scripts/data/` | Insumos de 2025, geração offline e importador opcional para desenvolvimento. |
| `scripts/sim/` | Simulador do motor de partida e metas do Brasileirão real. |
| `public/manifest.webmanifest`, `public/icons/`, `scripts/pwa/`, `vite.config.js` | Manifesto, ícones e geração do precache do build. |
| `reference/` | Imagens de referência visual, fora da distribuição do jogo. |

**Para conferir o equilíbrio das partidas**, rode o simulador (cerca de 5 min no modo completo, sem rede):

```sh
npm run sim
```

Use `npm run sim -- --quick` para uma prévia, `-- --only=liga,placares` para escolher seções e `-- --seed=7` para outras sementes. Detalhes em [SPEC.md](./SPEC.md#simulador-e-calibração).

**O snapshot já vem pronto.** Só para regenerar a versão distribuída, na pasta do projeto:

```sh
node scripts/data/generate.mjs
```

O comando usa os insumos locais, sem chave nem conexão. Para preparar **outra base** em desenvolvimento, use o `apikey.txt` privado na raiz do projeto (chave e host `v3.football.api-sports.io` em linhas separadas), ou defina `API_FOOTBALL_KEY` no ambiente local, que tem prioridade. Não use o prefixo `VITE_` nem publique o arquivo. Execute:

```sh
node scripts/data/import.mjs --season 2025 --max-requests 90
```

A saída padrão vai para `scripts/data/dev/2025/data/`, sem substituir a base pública. Se a cota acabar, repita o comando quando houver saldo: páginas já obtidas ficam em cache. O jogo não consulta a API durante as partidas. Veja [API-Football v3](https://www.api-football.com/documentation-v3), [termos do provedor](https://www.api-football.com/terms) e [CREDITS.md](./CREDITS.md) antes de ativar dados ou baixar imagens. Só ative ou distribua dados para os quais tenha os direitos necessários.

[Regras do jogo e formato do salvamento](./SPEC.md) · [Administração do banco e consultas SQL](./supabase/README.md).
