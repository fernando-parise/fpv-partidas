import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { criarArmazenamento } from '../js/armazenamento.js';
import { validarConexao } from '../js/github.js';
import { dadosIniciais, lancarPartida, excluirPartida, cadastrarMapa } from '../js/dados.js';

const cfg = { usuario: 'dono', repositorio: 'fpv-dados', token: 'github_pat_' + 'a'.repeat(30) };
const partida = (id) => ({ id, data: '2026-12-16', mapaId: 'vila-de-verao', drones: 19, abates: 20, impericias: 3, rank: 'S' });

function memoria() {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

let servidor;
const fetchReal = globalThis.fetch;
const resposta = (status, corpo) => new Response(JSON.stringify(corpo ?? {}), { status });

beforeEach(() => {
  servidor = { arquivo: null, versao: 0, privado: true, acesso: true, gravacoes: 0, antesDeGravar: null, pedidos: [] };
  globalThis.fetch = async (url, o = {}) => {
    servidor.pedidos.push({ url, ...o });
    if (servidor.status) return resposta(servidor.status);
    if (!servidor.acesso) return resposta(404);
    if (!url.includes('/contents/')) return resposta(200, { private: servidor.privado });
    if (o.method === 'PUT') {
      servidor.antesDeGravar?.();
      const corpo = JSON.parse(o.body);
      const atual = servidor.arquivo === null ? undefined : 'sha' + servidor.versao;
      if (corpo.sha !== atual) return resposta(atual && !corpo.sha ? 422 : 409);
      servidor.arquivo = Buffer.from(corpo.content, 'base64').toString('utf8');
      servidor.versao++;
      servidor.gravacoes++;
      return resposta(200);
    }
    if (servidor.arquivo === null) return resposta(404);
    if (o.headers.Accept.includes('raw')) return new Response(servidor.arquivo);
    const content = servidor.grande ? '' : Buffer.from(servidor.arquivo).toString('base64').replace(/(.{60})/g, '$1\n');
    return resposta(200, { content, sha: 'sha' + servidor.versao });
  };
});
afterEach(() => { globalThis.fetch = fetchReal; });

const noServidor = () => JSON.parse(servidor.arquivo);

test('sem conexão grava só no navegador', async () => {
  const st = memoria();
  await criarArmazenamento(st).alterar((d) => lancarPartida(d, partida('a')));
  assert.equal((await criarArmazenamento(st).carregar()).partidas.length, 1);
  assert.equal(servidor.pedidos.length, 0);
});

test('conectar sobe o que estava no navegador, com acento certo', async () => {
  const a = criarArmazenamento(memoria());
  await a.alterar((d) => lancarPartida(d, partida('a')));
  await a.conectar(cfg);
  assert.equal(noServidor().partidas.length, 1);
  assert.equal(noServidor().mapas[1].nome, 'Vila de Verão');
  assert.equal((await a.carregar()).mapas[1].nome, 'Vila de Verão');
});

test('segundo aparelho junta sem perder nada', async () => {
  const a = criarArmazenamento(memoria());
  const b = criarArmazenamento(memoria());
  await a.alterar((d) => lancarPartida(d, partida('a')));
  await b.alterar((d) => lancarPartida(d, partida('b')));
  await a.conectar(cfg);
  await b.conectar(cfg);
  assert.deepEqual(noServidor().partidas.map((p) => p.id), ['a', 'b']);
});

test('gravação simultânea relê e reaplica', async () => {
  const a = criarArmazenamento(memoria());
  await a.conectar(cfg);
  servidor.antesDeGravar = () => {
    servidor.antesDeGravar = null;
    servidor.arquivo = JSON.stringify(lancarPartida(noServidor(), partida('outro')));
    servidor.versao++;
  };
  await a.alterar((d) => lancarPartida(d, partida('meu')));
  assert.deepEqual(noServidor().partidas.map((p) => p.id), ['outro', 'meu']);
});

test('acesso perdido não vira lista vazia nem apaga a cópia local', async () => {
  const a = criarArmazenamento(memoria());
  await a.alterar((d) => lancarPartida(d, partida('a')));
  await a.conectar(cfg);
  servidor.acesso = false;
  await assert.rejects(a.carregar(), /não encontrado/);
  assert.equal(a.lerLocal().partidas.length, 1);
});

test('arquivo estragado no GitHub não é sobrescrito', async () => {
  const a = criarArmazenamento(memoria());
  await a.conectar(cfg);
  servidor.arquivo = '{ quebrado';
  await assert.rejects(a.alterar((d) => lancarPartida(d, partida('a'))), /não reconhece/);
  assert.equal(servidor.arquivo, '{ quebrado');
});

test('arquivo grande é lido pelo conteúdo bruto', async () => {
  const a = criarArmazenamento(memoria());
  await a.alterar((d) => lancarPartida(d, partida('a')));
  await a.conectar(cfg);
  servidor.grande = true;
  assert.equal((await a.carregar()).partidas.length, 1);
});

test('recusa repositório público e não guarda o token', async () => {
  servidor.privado = false;
  const a = criarArmazenamento(memoria());
  await assert.rejects(a.conectar(cfg), /público/);
  assert.equal(a.conexao(), null);
  assert.equal(servidor.gravacoes, 0);
});

test('token recusado, sem permissão e sem internet dão mensagem sem expor o token', async () => {
  const a = criarArmazenamento(memoria());
  await a.conectar(cfg);
  for (const [status, texto] of [[401, /recusou o token/], [403, /permissão Contents/], [500, /código 500/]]) {
    servidor.status = status;
    await assert.rejects(a.carregar(), (e) => texto.test(e.message) && !e.message.includes(cfg.token));
  }
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  await assert.rejects(a.carregar(), /Sem conexão/);
});

test('desconectar e reconectar não ressuscita partida excluída', async () => {
  const a = criarArmazenamento(memoria());
  const b = criarArmazenamento(memoria());
  await a.alterar((d) => lancarPartida(d, partida('a')));
  await a.conectar(cfg);
  await b.conectar(cfg);
  a.desconectar();
  await b.alterar((d) => excluirPartida(d, 'a'));
  await a.conectar(cfg);
  assert.equal(noServidor().partidas.length, 0);
});

test('desconectar em outra aba durante o pedido não deixa cópia', async () => {
  const st = memoria();
  const a = criarArmazenamento(st);
  await a.conectar(cfg);
  servidor.antesDeGravar = () => criarArmazenamento(st).desconectar();
  await a.alterar((d) => lancarPartida(d, partida('a')));
  assert.equal(st.getItem('fpv_dados'), null);
});

test('lançar em outra aba durante a conexão não perde a partida', async () => {
  const st = memoria();
  const a = criarArmazenamento(st);
  servidor.antesDeGravar = () => { servidor.antesDeGravar = null; criarArmazenamento(st).alterar((d) => lancarPartida(d, partida('x'))); };
  await assert.rejects(a.conectar(cfg), /Conectar de novo/);
  await a.conectar(cfg);
  assert.deepEqual(noServidor().partidas.map((p) => p.id), ['x']);
});

test('todo pedido vai para a API do GitHub e sem cache', async () => {
  const a = criarArmazenamento(memoria());
  await a.conectar(cfg);
  await a.alterar((d) => cadastrarMapa(d, 'm3', 'Porto'));
  for (const p of servidor.pedidos) {
    assert.ok(p.url.startsWith('https://api.github.com/repos/dono/fpv-dados'));
    assert.equal(p.cache, 'no-store');
    assert.ok(!p.url.includes(cfg.token));
  }
});

test('dados locais estragados ficam guardados à parte', () => {
  const st = memoria();
  st.setItem('fpv_dados', 'lixo');
  assert.deepEqual(criarArmazenamento(st).lerLocal(), dadosIniciais());
  assert.equal(st.getItem('fpv_dados_invalidos'), 'lixo');
});

test('valida os campos da conexão', () => {
  for (const r of [{ usuario: 'a/b' }, { usuario: '' }, { repositorio: '..' }, { repositorio: 'a/b' }, { token: 'curto' }, { token: 'ghp_' + 'a'.repeat(36) }, { token: cfg.token + '\nx' }]) {
    assert.throws(() => validarConexao({ ...cfg, ...r }));
  }
  assert.deepEqual(validarConexao({ ...cfg, token: ` ${cfg.token}\n` }), cfg);
});
