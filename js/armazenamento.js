import { ErroDados, dadosIniciais, normalizar, unir } from './dados.js';
import { criarGitHub, validarConexao } from './github.js';

const CHAVE_DADOS = 'fpv_dados_2';
// Chave própria por formato: uma aba antiga aberta trataria a versão 2 como dado estragado.
const CHAVE_ANTIGA = 'fpv_dados';
const CHAVE_CONEXAO = 'fpv_github';

export function criarArmazenamento(storage) {
  function guardarLocal(dados) {
    try {
      storage.setItem(CHAVE_DADOS, JSON.stringify(dados));
    } catch {
      throw new ErroDados('O navegador não deixou gravar. Confira se não está em janela anônima ou sem espaço.');
    }
  }

  function guardarCopia(dados) {
    // Outra aba pode ter desconectado enquanto o pedido estava em andamento.
    if (!conexao()) return;
    try { guardarLocal(dados); } catch { /* o GitHub já gravou; a cópia local é só conveniência */ }
  }

  function lerChave(chave) {
    const texto = storage.getItem(chave);
    if (texto === null) return null;
    try {
      return normalizar(JSON.parse(texto));
    } catch {
      try {
        storage.setItem(`${chave}_invalidos`, texto);
        storage.removeItem(chave);
      } catch { /* sem espaço para a cópia: o original fica onde está */ }
      return null;
    }
  }

  function lerLocal() {
    const atual = lerChave(CHAVE_DADOS);
    const antigo = lerChave(CHAVE_ANTIGA);
    if (!antigo) return atual ?? dadosIniciais();
    const dados = atual ? unir(atual, antigo) : antigo;
    try {
      guardarLocal(dados);
      storage.removeItem(CHAVE_ANTIGA);
    } catch { /* sem espaço: a chave antiga fica e a passagem é tentada de novo na próxima leitura */ }
    return dados;
  }

  function conexao() {
    try { return validarConexao(JSON.parse(storage.getItem(CHAVE_CONEXAO))); } catch { return null; }
  }

  // Conectar sempre cria o arquivo. Se ele sumiu do repositório, a cópia do navegador vale e volta na próxima gravação.
  async function carregar() {
    const c = conexao();
    if (!c) return lerLocal();
    const dados = (await criarGitHub(c).ler()).dados ?? lerLocal();
    guardarCopia(dados);
    return dados;
  }

  async function alterar(operacao) {
    const c = conexao();
    if (!c) {
      const novo = operacao(lerLocal());
      guardarLocal(novo);
      return novo;
    }
    const novo = await criarGitHub(c).alterar((dados) => operacao(dados ?? lerLocal()));
    guardarCopia(novo);
    return novo;
  }

  async function conectar(bruta) {
    if (conexao()) throw new ErroDados('Este navegador já está conectado. Desconecte antes de trocar.');
    const c = validarConexao(bruta);
    const github = criarGitHub(c);
    const repo = await github.conferirRepositorio();
    if (repo.private !== true) throw new ErroDados('Esse repositório é público. Use um repositório privado para as partidas.');
    const local = lerLocal();
    const dados = await github.alterar((remoto) => (remoto ? unir(remoto, local) : local));
    if (JSON.stringify(lerLocal()) !== JSON.stringify(local)) {
      throw new ErroDados('Outra aba gravou uma alteração durante a conexão. Clique em Conectar de novo.');
    }
    storage.setItem(CHAVE_CONEXAO, JSON.stringify(c));
    guardarCopia(dados);
    return dados;
  }

  // Apaga a cópia local junto: se ficasse, reconectar traria de volta partidas já excluídas.
  function desconectar() {
    storage.removeItem(CHAVE_CONEXAO);
    storage.removeItem(CHAVE_DADOS);
    storage.removeItem(CHAVE_ANTIGA);
    return dadosIniciais();
  }

  return { conexao, lerLocal, carregar, alterar, conectar, desconectar };
}
