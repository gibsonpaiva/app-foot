#!/bin/zsh
# Inicia o AppFoot neste Mac. Mostra "online" e a build no Terminal; Ctrl+C encerra o servidor.
# O Finder pode iniciar o Terminal em outra pasta.
cd -- "${0:A:h}" || exit 1
path+=(/opt/homebrew/bin /usr/local/bin)

port=4173   # Porta fixa: outra porta seria outra origem, sem acesso à carreira salva.
local_url="http://localhost:${port}/"
bold=$'\e[1m'; green=$'\e[32m'; dim=$'\e[2m'; red=$'\e[31m'; off=$'\e[0m'
server=''

fail() {
  print -u2 "${red}$1${off}"
  [[ -n $server ]] && kill $server 2>/dev/null
  read -k 1 '?Pressione uma tecla para fechar.'
  exit 1
}

if ! command -v node >/dev/null || [[ ! -x node_modules/.bin/vite ]]; then
  fail 'O AppFoot precisa do Node.js e das dependências locais. Consulte “Jogar no computador” no README.md.'
fi

build=$(sed -n "s/.*BUILD = '\([^']*\)'.*/\1/p" src/version.js 2>/dev/null)
build=${build:-?}

# Porta ocupada: um servidor do AppFoot em segundo plano não tem janela para o Ctrl+C.
pid=$(/usr/sbin/lsof -nP -iTCP:${port} -sTCP:LISTEN -t 2>/dev/null | head -n1)
if [[ -n $pid ]]; then
  running=$(ps -p $pid -o command= 2>/dev/null)
  if [[ $running != *vite* ]]; then
    fail "A porta ${port} está ocupada por outro programa (PID ${pid}). Feche-o e abra o iniciar.command de novo."
  fi
  print "Já existe um servidor do AppFoot rodando em segundo plano (PID ${pid}), sem esta janela para controlá-lo."
  read -k 1 'ans?Encerrar e reiniciar aqui? [S/n] '; print
  [[ $ans == [nN] ]] && exec /usr/bin/open "$local_url"
  kill $pid 2>/dev/null
  for i in {1..20}; do
    /usr/sbin/lsof -nP -iTCP:${port} -sTCP:LISTEN -t >/dev/null 2>&1 || break
    sleep 0.25
  done
fi

# Compila de novo se faltar a build ou se algo mudou depois dela (o service worker é o último arquivo gravado).
stale=0
[[ ! -f dist/index.html || ! -f dist/sw.js ]] && stale=1
if (( ! stale )) && [[ -n $(find src public scripts/pwa index.html vite.config.js package.json .env.local -type f -newer dist/sw.js 2>/dev/null | head -n1) ]]; then
  stale=1
fi
if (( stale )); then
  print "Compilando o AppFoot (build ${build})..."
  npm run build -- --logLevel warn || fail 'Falha ao compilar. Veja a mensagem acima.'
fi

node_modules/.bin/vite preview --host 0.0.0.0 --port $port --strictPort --logLevel warn &
server=$!
trap 'print; print "Encerrando o servidor..."; kill $server 2>/dev/null; wait $server 2>/dev/null; print "${dim}AppFoot offline.${off}"; exit 0' INT TERM

ready=0
for i in {1..80}; do
  if /usr/bin/curl --noproxy '*' -fs --max-time 1 -o /dev/null "${local_url}manifest.webmanifest"; then ready=1; break; fi
  kill -0 $server 2>/dev/null || fail 'O servidor não iniciou. Veja a mensagem acima.'
  sleep 0.25
done
(( ready )) || fail 'O servidor demorou demais para responder.'

ip=$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null)
print
print "${bold}${green}● AppFoot online${off}  ${bold}Build ${build}${off}"
print "  Neste Mac:  ${bold}${local_url}${off}"
if [[ -n $ip ]]; then
  print "  Na rede:    ${bold}http://${ip}:${port}/${off}"
else
  print "  Na rede:    ${dim}Mac sem Wi-Fi; o celular só conecta quando houver rede.${off}"
fi
print
print "${dim}Deixe esta janela aberta enquanto joga. Ctrl+C encerra o servidor.${off}"

/usr/bin/open "$local_url"
wait $server
print -u2 "${red}O servidor parou sozinho.${off}"
fail 'Abra o iniciar.command de novo.'
