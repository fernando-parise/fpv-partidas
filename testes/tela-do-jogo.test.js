import test, { beforeEach, afterEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../js/dados.js';
import { criarArmazenamento } from '../js/armazenamento.js';

const cfg = { usuario: 'dono', repositorio: 'fpv-dados', token: 'github_pat_' + 'a'.repeat(30) };
const base = { data: '2026-12-16', mapaId: 'vila-de-verao', drones: 19, abates: 20, impericias: 3, rank: 'S' };
const partida = (id, extra) => ({ ...base, id, ...extra });
const tipos = { infantaria: 20, veiculos: 3, artilharia: 4, abates: 27 };
const arquivo = (versao, partidas, mapas = D.dadosIniciais().mapas) => JSON.stringify({ versao, mapas, partidas });

function memoria() {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

// GitHub de mentira: nenhum pedido sai da máquina.
let gh;
const fetchReal = globalThis.fetch;
const json = (status, corpo) => new Response(JSON.stringify(corpo ?? {}), { status });
beforeEach(() => {
  gh = { arquivo: null, versao: 0, puts: 0, perderResposta: false };
  globalThis.fetch = async (url, o = {}) => {
    if (!url.startsWith('https://api.github.com/')) throw new Error('pedido fora do falso: ' + url);
    if (!url.includes('/contents/')) return json(200, { private: true });
    if (o.method === 'PUT') {
      const corpo = JSON.parse(o.body);
      if (corpo.sha !== (gh.arquivo === null ? undefined : 'sha' + gh.versao)) return json(409);
      gh.arquivo = Buffer.from(corpo.content, 'base64').toString('utf8');
      gh.versao++;
      gh.puts++;
      if (gh.perderResposta) { gh.perderResposta = false; throw new TypeError('Failed to fetch'); }
      return json(200);
    }
    if (gh.arquivo === null) return json(404);
    return json(200, { content: Buffer.from(gh.arquivo).toString('base64'), sha: 'sha' + gh.versao });
  };
});
afterEach(() => { globalThis.fetch = fetchReal; });
const noServidor = () => JSON.parse(gh.arquivo);

describe('passagem da chave antiga', () => {
  test('partida excluída no site novo não volta quando uma aba antiga grava outra', async () => {
    const st = memoria();
    st.setItem('fpv_dados', arquivo(1, [partida('a'), partida('b')]));
    const a = criarArmazenamento(st);
    await a.alterar((d) => D.excluirPartida(d, 'a'));
    // A aba antiga já não acha a chave dela: parte do zero.
    st.setItem('fpv_dados', arquivo(1, [partida('c')]));
    assert.deepEqual(a.lerLocal().partidas.map((p) => p.id), ['b', 'c']);
  });

  test('mapas iniciais renomeado e excluído no site novo não voltam pela aba antiga', async () => {
    const st = memoria();
    const a = criarArmazenamento(st);
    await a.alterar((d) => D.excluirMapa(D.renomearMapa(d, 'vila-de-verao', 'Porto'), 'mar-seco'));
    st.setItem('fpv_dados', arquivo(1, [partida('c')]));
    const d = a.lerLocal();
    assert.deepEqual(d.mapas, [{ id: 'vila-de-verao', nome: 'Porto' }]);
    assert.deepEqual(d.partidas.map((p) => [p.id, p.mapaId]), [['c', 'vila-de-verao']]);
  });

  test('conectar com dados só na chave antiga sobe tudo como versão 2', async () => {
    const st = memoria();
    st.setItem('fpv_dados', arquivo(1, [partida('a')]));
    await criarArmazenamento(st).conectar(cfg);
    assert.equal(noServidor().versao, 2);
    assert.deepEqual(noServidor().partidas.map((p) => p.id), ['a']);
    assert.equal(st.getItem('fpv_dados'), null);
  });
});

// Tela: DOM mínimo. Como no navegador, o valor de um campo é sempre texto.
describe('tela', () => {
  class El {
    #valor = '';
    constructor(tag) { Object.assign(this, { tag, children: [], dataset: {}, ouvintes: {}, textContent: '', hidden: false, disabled: false }); this.classList = { toggle() {} }; }
    get value() { return this.#valor; }
    set value(v) { this.#valor = String(v); }
    append(...f) { this.children.push(...f); }
    replaceChildren(...f) { this.children = f; }
    addEventListener(n, f) { this.ouvintes[n] = f; }
    setAttribute() {} removeAttribute() {} focus() {} scrollIntoView() {}
  }
  const CAMPOS = ['data', 'mapaId', 'tempo', 'drones', 'perdidos', 'infantaria', 'veiculos', 'artilharia', 'abates', 'impericias', 'rank'];
  let ids, st, janela, n = 0;
  const DataReal = Date;
  const FormDataReal = globalThis.FormData;
  const el = (id) => (ids[id] ??= new El('div'));
  const esperar = () => new Promise((r) => setTimeout(r, 30));
  const form = () => el('form-partida').elements;

  async function abrir({ conectado = true, preparar } = {}) {
    ids = {};
    st = memoria();
    janela = {};
    for (const [id, nomes] of [['form-partida', CAMPOS], ['form-mapa', ['nome']], ['form-conexao', ['usuario', 'repositorio', 'token']]]) {
      const f = el(id);
      f.elements = Object.fromEntries(nomes.map((c) => [c, new El('input')]));
      f.reset = () => Object.values(f.elements).forEach((c) => { c.value = ''; });
    }
    if (conectado) st.setItem('fpv_github', JSON.stringify(cfg));
    preparar?.(st);
    Object.assign(globalThis, {
      window: { addEventListener(t, f) { janela[t] = f; } },
      document: { hidden: false, getElementById: el, createElement: (t) => new El(t), querySelectorAll: () => [], addEventListener() {} },
      localStorage: st,
      FormData: class { constructor(f) { return Object.entries(f.elements).map(([k, c]) => [k, c.value]); } }
    });
    await import('../js/tela.js?jogo=' + n++);
    await esperar();
  }
  const preencher = (v) => { for (const [k, x] of Object.entries(v)) form()[k].value = x; };
  const digitar = (v) => { preencher(v); el('form-partida').ouvintes.input(); };
  const enviar = async () => { await el('form-partida').ouvintes.submit({ preventDefault() {} }); await esperar(); };
  const editar = () => el('cartoes').children[0].children.at(-1).children[0].onclick();
  const cartaoEmPares = () => {
    const itens = el('cartoes').children[0].children.find((c) => c.tag === 'dl').children;
    return Object.fromEntries(itens.filter((c) => c.tag === 'dt').map((dt) => [dt.textContent, itens[itens.indexOf(dt) + 1].textContent]));
  };
  const linhas = (tag) => el('historico').children[0].children[0].children.find((c) => c.tag === tag).children.map((tr) => tr.children.map((td) => td.textContent));

  beforeEach(() => {
    const agora = new DataReal(2026, 11, 16, 12).getTime();
    globalThis.Date = class extends DataReal { constructor(...a) { super(...(a.length ? a : [agora])); } };
  });
  afterEach(() => { globalThis.Date = DataReal; globalThis.FormData = FormDataReal; delete globalThis.window; delete globalThis.document; delete globalThis.localStorage; });

  test('tempo digitado sem dois-pontos é gravado com eles e o total é a soma', async () => {
    await abrir();
    digitar({ mapaId: 'mar-seco', tempo: '943', drones: '23', perdidos: '0', impericias: '1', infantaria: '20', artilharia: '4' });
    await enviar();
    const [p] = noServidor().partidas;
    assert.deepEqual([p.tempo, p.perdidos, p.infantaria, p.veiculos, p.artilharia, p.abates], ['09:43', 0, 20, 0, 4, 24]);
    assert.equal(cartaoEmPares()['Drones perdidos'], 0, 'zero informado não vira traço');
  });

  test('perdidos maior que drones: mostra erro, não grava e mantém o que foi digitado', async () => {
    await abrir();
    digitar({ mapaId: 'mar-seco', tempo: '15:43', drones: '5', perdidos: '6', impericias: '1', infantaria: '2' });
    await enviar();
    assert.match(el('erro-partida').textContent, /Drones perdidos/);
    assert.equal(gh.arquivo === null || noServidor().partidas.length === 0, true);
    assert.deepEqual([form().tempo.value, form().perdidos.value, form().abates.value, form().abates.readOnly], ['15:43', '6', '2', true]);
  });

  test('editar partida com tipos: mudar um tipo atualiza o total gravado', async () => {
    gh.arquivo = arquivo(2, [partida('a', { ...tipos, tempo: '15:43', perdidos: 1 })]);
    await abrir();
    editar();
    assert.deepEqual(['tempo', 'perdidos', 'infantaria', 'veiculos', 'artilharia', 'abates'].map((c) => form()[c].value), ['15:43', '1', '20', '3', '4', '27']);
    digitar({ veiculos: '5' });
    await enviar();
    assert.equal(el('erro-partida').textContent, '');
    assert.deepEqual([noServidor().partidas[0].veiculos, noServidor().partidas[0].abates], [5, 29]);
  });

  test('editar apagando tipos, tempo e perdidos remove os campos do arquivo', async () => {
    gh.arquivo = arquivo(2, [partida('a', { ...tipos, tempo: '15:43', perdidos: 1 })]);
    await abrir();
    editar();
    digitar({ infantaria: '', veiculos: '', artilharia: '', tempo: '', perdidos: '' });
    assert.deepEqual([form().abates.value, form().abates.readOnly], ['27', false]);
    digitar({ abates: '12' });
    await enviar();
    const [p] = noServidor().partidas;
    for (const c of ['tempo', 'perdidos', 'infantaria', 'veiculos', 'artilharia']) assert.ok(!(c in p), c);
    assert.equal(p.abates, 12);
  });

  test('partida de arquivo versão 1 no GitHub recebe os tipos pela edição', async () => {
    gh.arquivo = arquivo(1, [partida('a')]);
    await abrir();
    editar();
    digitar({ infantaria: '10', tempo: '1543' });
    await enviar();
    assert.equal(el('erro-partida').textContent, '');
    assert.equal(noServidor().versao, 2);
    assert.deepEqual([noServidor().partidas[0].abates, noServidor().partidas[0].tempo], [10, '15:43']);
  });

  test('edição com resposta perdida: repetir o envio salva sem erro nem duplicata', async () => {
    gh.arquivo = arquivo(1, [partida('a')]);
    await abrir();
    editar();
    digitar({ infantaria: '10' });
    gh.perderResposta = true;
    await enviar();
    assert.match(el('erro-partida').textContent, /Sem conexão/);
    await enviar();
    assert.equal(el('erro-partida').textContent, '');
    assert.equal(noServidor().partidas.length, 1);
    assert.equal(gh.puts, 1);
  });

  test('edição é recusada se outro aparelho incluiu os perdidos no meio', async () => {
    gh.arquivo = arquivo(2, [partida('a')]);
    await abrir();
    editar();
    gh.arquivo = arquivo(2, [partida('a', { perdidos: 2 })]);
    gh.versao++;
    digitar({ rank: 'A' });
    await enviar();
    assert.match(el('erro-partida').textContent, /alterada em outro aparelho/);
    assert.equal(noServidor().partidas[0].perdidos, 2);
  });

  test('campos não informados: traço no cartão e no histórico, total em branco', async () => {
    gh.arquivo = arquivo(1, [partida('a')]);
    await abrir();
    const c = cartaoEmPares();
    for (const r of ['Tempo', 'Drones perdidos', 'Infantaria', 'Veículos', 'Artilharia']) assert.equal(c[r], '—', r);
    assert.deepEqual(linhas('tbody')[0].slice(2, 9), ['—', 19, '—', 20, '—', '—', '—']);
    assert.deepEqual(linhas('tfoot')[0].slice(2, 9), ['', 19, '', 20, '', '', '']);
  });

  test('aba antiga grava com o site novo aberto: a partida aparece sem perder as outras', async () => {
    await abrir({ conectado: false, preparar: (s) => s.setItem('fpv_dados', arquivo(1, [partida('a')])) });
    assert.equal(el('cartoes').children.length, 1);
    st.setItem('fpv_dados', arquivo(1, [partida('c', { mapaId: 'mar-seco' })]));
    janela.storage();
    assert.equal(el('cartoes').children.length, 2);
    assert.equal(st.getItem('fpv_dados'), null);
  });
});
