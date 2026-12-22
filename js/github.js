import { ErroDados, normalizar } from './dados.js';

const API = 'https://api.github.com/repos/';
const ARQUIVO = 'partidas.json';
const TENTATIVAS = 3;

export function validarConexao(bruta) {
  const usuario = String(bruta?.usuario ?? '').trim();
  const repositorio = String(bruta?.repositorio ?? '').trim();
  const token = String(bruta?.token ?? '').trim();
  if (!/^[A-Za-z0-9-]{1,39}$/.test(usuario)) throw new ErroDados('Informe o usuário do GitHub dono do repositório.');
  if (!/^[A-Za-z0-9._-]{1,100}$/.test(repositorio) || /^\.+$/.test(repositorio)) {
    throw new ErroDados('Informe só o nome do repositório, sem o endereço.');
  }
  // O token clássico (ghp_) abre todos os repositórios da conta; o fine-grained pode abrir só um.
  if (!/^github_pat_[A-Za-z0-9_]{20,244}$/.test(token)) {
    throw new ErroDados('Use um token do tipo fine-grained, inteiro. Ele começa com github_pat_.');
  }
  return { usuario, repositorio, token };
}

function paraBase64(texto) {
  let bin = '';
  for (const b of new TextEncoder().encode(texto)) bin += String.fromCharCode(b);
  return btoa(bin);
}

function deBase64(b64) {
  const bin = atob(b64.replace(/\s/g, ''));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

function interpretar(obterTexto) {
  let json = null;
  try { json = JSON.parse(obterTexto()); } catch { /* normalizar recusa null */ }
  return normalizar(json);
}

function erroDaResposta(resposta) {
  const { status } = resposta;
  if (status === 429 || (status === 403 && resposta.headers.get('x-ratelimit-remaining') === '0')) {
    return new ErroDados('O GitHub limitou os pedidos por enquanto. Espere alguns minutos e tente de novo.');
  }
  if (status === 401) return new ErroDados('O GitHub recusou o token. Ele pode ter vencido ou sido cancelado. Gere outro e conecte de novo na tela Gravação.');
  if (status === 403) return new ErroDados('O GitHub não autorizou. O token precisa da permissão Contents de leitura e escrita.');
  if (status === 404) return new ErroDados('Repositório não encontrado, ou o token não tem acesso a ele.');
  return new ErroDados(`O GitHub não respondeu como esperado (código ${status}). Tente de novo.`);
}

async function lerJson(resposta) {
  try {
    return await resposta.json();
  } catch {
    throw new ErroDados('A resposta não veio do GitHub. Confira se a rede pede login e tente de novo.');
  }
}

export function criarGitHub({ usuario, repositorio, token }) {
  const repo = API + encodeURIComponent(usuario) + '/' + encodeURIComponent(repositorio);
  const arquivo = repo + '/contents/' + ARQUIVO;

  async function pedir(url, { accept = 'application/vnd.github+json', ...opcoes } = {}) {
    try {
      return await fetch(url, {
        ...opcoes,
        // A API responde com cache de 60 s: sem isto, a leitura traz o sha antigo e a gravação conflita.
        cache: 'no-store',
        signal: AbortSignal.timeout(20000),
        headers: { Authorization: `Bearer ${token}`, Accept: accept, 'X-GitHub-Api-Version': '2022-11-28' }
      });
    } catch {
      throw new ErroDados('Sem conexão com o GitHub. Confira a internet e tente de novo.');
    }
  }

  async function conferirRepositorio() {
    const r = await pedir(repo);
    if (!r.ok) throw erroDaResposta(r);
    return lerJson(r);
  }

  async function ler() {
    const r = await pedir(arquivo);
    if (r.status === 404) {
      // 404 é arquivo ainda não criado ou acesso perdido; só o primeiro pode virar lista vazia.
      await conferirRepositorio();
      return { dados: null, sha: null };
    }
    if (!r.ok) throw erroDaResposta(r);
    const { content, sha } = await lerJson(r);
    if (content) return { dados: interpretar(() => deBase64(content)), sha };
    const bruto = await pedir(arquivo, { accept: 'application/vnd.github.raw+json' });
    if (!bruto.ok) throw erroDaResposta(bruto);
    const texto = await bruto.text();
    return { dados: interpretar(() => texto), sha };
  }

  // Relê e reaplica a alteração quando outro aparelho gravou no meio do caminho.
  async function alterar(operacao) {
    for (let i = 0; i < TENTATIVAS; i++) {
      const { dados, sha } = await ler();
      const novo = operacao(dados);
      if (dados && JSON.stringify(novo) === JSON.stringify(dados)) return dados;
      const corpo = { message: 'Atualiza partidas', content: paraBase64(JSON.stringify(novo, null, 1)) };
      if (sha) corpo.sha = sha;
      const r = await pedir(arquivo, { method: 'PUT', body: JSON.stringify(corpo) });
      if (r.ok) return novo;
      if (r.status !== 409 && r.status !== 422) throw erroDaResposta(r);
    }
    throw new ErroDados('Outro aparelho está gravando ao mesmo tempo. Tente de novo.');
  }

  return { conferirRepositorio, ler, alterar };
}
