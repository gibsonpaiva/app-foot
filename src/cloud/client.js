import { createClient } from '@supabase/supabase-js';

export function createCloudApi(url, publishableKey) {
  const scope = new URL('./', document.baseURI).pathname;
  const namespace = `${new URL(url).origin}${scope}`;
  const client = createClient(url, publishableKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false,
      storageKey: `appfoot:auth:${namespace}` },
    global: { fetch: async (input, init = {}) => {
      const abort = new AbortController(), stop = () => abort.abort();
      if (init.signal?.aborted) stop(); else init.signal?.addEventListener('abort', stop, {once:true});
      const timer = setTimeout(stop, 30000);
      try { return await fetch(input, {...init, signal: abort.signal}); }
      finally { clearTimeout(timer); init.signal?.removeEventListener('abort', stop); }
    } },
  });
  let authPending;
  async function identify() {
    if (navigator.onLine === false) throw new Error('Sem conexão com o Supabase.');
    // Falha ao renovar uma sessão não autoriza trocá-la por outra biblioteca.
    const {data,error} = await client.auth.getSession();
    if (error) throw new Error('Não foi possível recuperar a sessão do aparelho. Reconecte-se e tente novamente.');
    if (!data.session) {
      const {error: signInError} = await client.auth.signInAnonymously();
      if (signInError) throw new Error('Não foi possível iniciar a sessão anônima. Confira a conexão, a chave pública e Anonymous Sign-ins no Supabase.');
    }
  }
  async function rpc(fn, args = {}) {
    authPending ??= identify().finally(() => { authPending = null; });
    await authPending;
    const {data,error} = await client.rpc(fn, args);
    if (error) {
      const message = error.code === 'PGRST202' && fn === 'af_past_duels' ? 'Consulta de confrontos indisponível. Aplique a migração opcional 03-confrontos.sql.' :
        error.code === 'PGRST202' && fn === 'af_delete' ? 'Exclusão indisponível. Execute o 04-apagar.sql no Supabase.' :
        error.code === 'PGRST202' ? 'RPC indisponível. Execute 01-schema.sql neste projeto e habilite a Data API.' :
        ['22023','P0001'].includes(error.code) ? error.message : 'Não foi possível acessar o Supabase. Confira a conexão e a configuração do projeto.';
      throw Object.assign(new Error(message), {code:error.code});
    }
    return data;
  }
  return { namespace,
    library: () => rpc('af_library'), list: () => rpc('af_list'), catalog: () => rpc('af_catalog'),
    load: id => rpc('af_load', {p_id:id}), round: (id,season,round) => rpc('af_round',{p_id:id,p_season:season,p_round:round}),
    pastDuels: async (id,opponent,seasons,expected) => {
      const rows = await rpc('af_past_duels',{p_id:id,p_opponent:opponent,p_seasons:seasons,p_expected:expected});
      if (!Array.isArray(rows) || rows.length > 3) throw new Error('Resposta inválida na consulta de confrontos.');
      return rows;
    },
    remove: async id => {
      const done = await rpc('af_delete',{p_id:id});
      if (typeof done !== 'boolean') throw new Error('Resposta inválida na exclusão do save.');
      return done;
    },
    pairCode: () => rpc('af_pair_code'), pair: code => rpc('af_pair',{p_code:code}),
    commit: ({id,name,expected,op,state,archives,parent,parentRev}) => rpc('af_commit',{
      p_id:id,p_name:name,p_expected:expected,p_op:op,p_state:state,p_archives:archives,p_parent:parent??null,p_parent_rev:parentRev??null,
    }),
  };
}
