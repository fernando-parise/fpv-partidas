import test, { beforeEach, afterEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../js/calculo.js';
import * as D from '../js/dados.js';
import { criarArmazenamento } from '../js/armazenamento.js';

const cfg = { usuario: 'dono', repositorio: 'fpv-dados', token: 'github_pat_' + 'a'.repeat(30) };
const bruta = { data: '2026-12-16', mapaId: 'vila-de-verao', drones: 19, abates: 20, impericias: 3, rank: 'S' };
const partida = (id, extra) => ({ ...bruta, id, ...extra });

function memoria() {
  const m = new Map();
  return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

// GitHub de mentira: nenhum pedido sai da máquina.
let gh;
const fetchReal = globalThis.fetch;
const json = (status, corpo) => new Response(JSON.stringify(corpo ?? {}), { status });
function githubFalso() {
  gh = { arquivo: null, versao: 0, puts: 0, perderResposta: false, antesDeGravar: null, statusPut: null, statusGet: null };
  globalThis.fetch = async (url, o = {}) => {
    if (!url.startsWith('https://api.github.com/')) throw new Error('pedido fora do falso: ' + url);
    if (!url.includes('/contents/')) return json(200, { private: true });
    if (o.method === 'PUT') {
      gh.puts++;
      gh.antesDeGravar?.();
      if (gh.statusPut) return json(gh.statusPut);
      const corpo = JSON.parse(o.body);
      const atual = gh.arquivo === null ? undefined : 'sha' + gh.versao;
      if (corpo.sha !== atual) return json(atual && !corpo.sha ? 422 : 409);
      gh.arquivo = Buffer.from(corpo.content, 'base64').toString('utf8');
      gh.versao++;
      if (gh.perderResposta) { gh.perderResposta = false; throw new TypeError('Failed to fetch'); }
      return json(200);
    }
    if (gh.statusGet) return json(gh.statusGet);
    if (gh.arquivo === null) return json(404);
    return json(200, { content: Buffer.from(gh.arquivo).toString('base64'), sha: 'sha' + gh.versao });
  };
}
const noServidor = () => JSON.parse(gh.arquivo);
const gravarPorFora = (op) => { gh.arquivo = JSON.stringify(op(noServidor())); gh.versao++; };

describe('contas', () => {
  // Arredondamento "meio para cima" sobre a fração exata, como o Excel mostra.
  const exato = (n, d, casas) => {
    const e = 10n ** BigInt(casas);
    const q = (BigInt(n) * e * 2n + BigInt(d)) / (2n * BigInt(d));
    return `${(q / e).toLocaleString('pt-BR')},${String(q % e).padStart(casas, '0')}`;
  };

  test('K/D e taxa batem com a fração exata até 200 drones', () => {
    const erros = [];
    for (let d = 1; d <= 200; d++) {
      for (let n = 0; n <= d; n++) {
        if (C.formatarKd(n / d) !== exato(n, d, 3)) erros.push(`kd ${n}/${d}: ${C.formatarKd(n / d)} != ${exato(n, d, 3)}`);
        if (C.formatarTaxa(n / d) !== exato(n * 100, d, 2) + '%') erros.push(`taxa ${n}/${d}: ${C.formatarTaxa(n / d)} != ${exato(n * 100, d, 2)}%`);
      }
    }
    assert.deepEqual(erros.slice(0, 10), [], `${erros.length} divergências`);
  });

  test('total é sobre a soma, não média das partidas', () => {
    const t = C.totalizar([{ drones: 1, abates: 3, impericias: 1 }, { drones: 9, abates: 0, impericias: 0 }]);
    assert.equal(C.formatarKd(C.kd(t)), '0,300');
    assert.equal(C.formatarTaxa(C.taxaImpericia(t)), '10,00%');
  });

  test('somarDias atravessa mês, ano e bissexto', () => {
    assert.equal(C.somarDias('2028-02-28', 1), '2028-02-29');
    assert.equal(C.somarDias('2027-01-01', -1), '2026-12-31');
  });
});

describe('validação', () => {
  const lanca = (extra) => D.lancarPartida(D.dadosIniciais(), partida('a', extra));

  test('limites e tipos errados', () => {
    assert.equal(lanca({ drones: '9999', abates: '9999', impericias: '9999' }).partidas[0].abates, 9999);
    for (const r of [{ drones: null }, { drones: undefined }, { drones: NaN }, { drones: {} }, { abates: '1,5' },
      { abates: '１２' }, { data: 20261216 }, { data: null }, { data: '1999-12-31' }, { data: '2027-02-29' }, { rank: 'ABCD' }, { mapaId: undefined }]) {
      assert.throws(() => lanca(r), D.ErroDados, JSON.stringify(r));
    }
  });

  test('nome de mapa: 40 passa, 41 não; aspas, HTML e acento ficam como texto', () => {
    assert.equal(D.validarNomeMapa('a'.repeat(40)).length, 40);
    assert.throws(() => D.validarNomeMapa('a'.repeat(41)), D.ErroDados);
    assert.equal(D.validarNomeMapa(`D'Ávila "<b>"`), `D'Ávila "<b>"`);
    assert.throws(() => D.cadastrarMapa(D.cadastrarMapa(D.dadosIniciais(), 'x', 'Galpão'), 'y', 'GALPÃO'.normalize('NFD')), /já está/);
  });

  test('nome de mapa só com caractere invisível é recusado', () => {
    assert.throws(() => D.validarNomeMapa('\u200B'), D.ErroDados);
  });

  test('arquivo com nome de mapa que não é texto é recusado', () => {
    assert.throws(() => D.normalizar({ versao: 1, mapas: [{ id: 'a', nome: {} }], partidas: [] }), D.ErroDados);
  });

  test('data no futuro distante é recusada', () => {
    assert.throws(() => lanca({ data: '9999-12-31' }), D.ErroDados);
  });
});

describe('união navegador/GitHub', () => {
  const vazio = () => ({ versao: 1, mapas: [], partidas: [] });

  test('resultado da união sempre passa no normalizar', () => {
    const remoto = D.lancarPartida(D.cadastrarMapa(D.dadosIniciais(), 'r1', 'Porto'), partida('a', { mapaId: 'r1' }));
    let local = D.cadastrarMapa(D.dadosIniciais(), 'l1', 'PORTO');
    local = D.renomearMapa(local, 'mar-seco', 'Deserto');
    local = D.lancarPartida(local, partida('b', { mapaId: 'mar-seco' }));
    local = D.lancarPartida(local, partida('c', { mapaId: 'l1' }));
    const u = D.unir(remoto, local);
    assert.deepEqual(D.normalizar(u), u);
    assert.deepEqual(u.partidas.map((p) => u.mapas.find((m) => m.id === p.mapaId).nome), ['Porto', 'Deserto', 'Porto']);
  });

  test('mapa criado só no navegador, sem partida, sobe', () => {
    assert.deepEqual(D.unir(vazio(), D.cadastrarMapa(D.dadosIniciais(), 'l1', 'Porto')).mapas.map((m) => m.nome), ['Porto']);
  });

  test('mapa inicial renomeado e sem partida não se perde', () => {
    const u = D.unir(vazio(), D.renomearMapa(D.dadosIniciais(), 'mar-seco', 'Deserto'));
    assert.ok(u.mapas.some((m) => m.nome === 'Deserto'));
  });
});

describe('gravação', () => {
  beforeEach(githubFalso);
  afterEach(() => { globalThis.fetch = fetchReal; });
  const conectado = async () => { const st = memoria(); const a = criarArmazenamento(st); await a.conectar(cfg); return { a, st }; };

  test('conflito persistente: 3 tentativas e mensagem clara', async () => {
    const { a } = await conectado();
    gh.puts = 0;
    gh.statusPut = 409;
    await assert.rejects(a.alterar((d) => D.lancarPartida(d, partida('a'))), /ao mesmo tempo/);
    assert.equal(gh.puts, 3);
  });

  test('excluir mapa que recebeu partida em outro aparelho é barrado', async () => {
    const { a } = await conectado();
    gravarPorFora((d) => D.lancarPartida(d, partida('z', { mapaId: 'mar-seco' })));
    await assert.rejects(a.alterar((d) => D.excluirMapa(d, 'mar-seco')), /tem partidas/);
  });

  test('mapa de mesmo nome criado durante a gravação não duplica', async () => {
    const { a } = await conectado();
    gh.antesDeGravar = () => { gh.antesDeGravar = null; gravarPorFora((d) => D.cadastrarMapa(d, 'o', 'Porto')); };
    await assert.rejects(a.alterar((d) => D.cadastrarMapa(d, 'm', 'porto')), /já está/);
  });

  test('resposta perdida + repetir igual não duplica', async () => {
    const { a } = await conectado();
    gh.perderResposta = true;
    const op = (d) => D.lancarPartida(d, partida('a'));
    await assert.rejects(a.alterar(op), /Sem conexão/);
    await a.alterar(op);
    assert.equal(noServidor().partidas.length, 1);
  });

  test('partidas.json sumido não apaga a cópia do navegador', async () => {
    const { a } = await conectado();
    await a.alterar((d) => D.lancarPartida(d, partida('a')));
    gh.arquivo = null;
    await a.carregar();
    assert.equal(a.lerLocal().partidas.length, 1);
  });

  test('429 (limite de pedidos) não manda mexer na permissão do token', async () => {
    const { a } = await conectado();
    gh.statusGet = 429;
    await assert.rejects(a.carregar(), (e) => !/permissão/.test(e.message));
  });

  test('resposta 200 que não é JSON vira mensagem do site', async () => {
    const { a } = await conectado();
    globalThis.fetch = async () => new Response('<html>portal do wifi</html>');
    await assert.rejects(a.carregar(), D.ErroDados);
  });

  test('cópia local estragada com navegador cheio não derruba a leitura', () => {
    const st = memoria();
    st.setItem('fpv_dados', 'lixo');
    st.setItem = () => { throw new Error('QuotaExceededError'); };
    assert.doesNotThrow(() => criarArmazenamento(st).lerLocal());
  });
});

// Tela: DOM mínimo, só o que o tela.js usa.
describe('tela', () => {
  class El {
    constructor(tag) { Object.assign(this, { tag, children: [], dataset: {}, ouvintes: {}, value: '', textContent: '', hidden: false, disabled: false }); this.classList = { toggle() {} }; }
    append(...f) { this.children.push(...f); }
    replaceChildren(...f) { this.children = f; }
    addEventListener(n, f) { this.ouvintes[n] = f; }
    setAttribute() {} removeAttribute() {} focus() {} scrollIntoView() {}
  }
  let ids, doc, st, relogio, n = 0;
  const DataReal = Date;
  const campos = (nomes) => Object.fromEntries(nomes.map((c) => [c, new El('input')]));
  const el = (id) => (ids[id] ??= new El('div'));
  const esperar = () => new Promise((r) => setTimeout(r, 30));

  async function abrir() {
    ids = {};
    st = memoria();
    doc = { hidden: false, ouvintes: {}, getElementById: el, createElement: (t) => new El(t), querySelectorAll: () => [], addEventListener(t, f) { this.ouvintes[t] = f; } };
    for (const [id, nomes] of [['form-partida', ['data', 'mapaId', 'tempo', 'drones', 'perdidos', 'infantaria', 'veiculos', 'artilharia', 'abates', 'impericias', 'rank']], ['form-mapa', ['nome']], ['form-conexao', ['usuario', 'repositorio', 'token']]]) {
      const f = el(id);
      f.elements = campos(nomes);
      f.reset = () => Object.values(f.elements).forEach((c) => { c.value = ''; });
    }
    st.setItem('fpv_github', JSON.stringify(cfg));
    Object.assign(globalThis, { window: { addEventListener() {} }, document: doc, localStorage: st, FormData: class { constructor(f) { return Object.entries(f.elements).map(([k, c]) => [k, c.value]); } } });
    await import('../js/tela.js?n=' + n++);
    await esperar();
  }
  const preencher = (form, v) => { for (const [k, x] of Object.entries(v)) el(form).elements[k].value = x; };
  const enviar = async (form) => { await el(form).ouvintes.submit({ preventDefault() {} }); await esperar(); };

  const FormDataReal = globalThis.FormData;
  beforeEach(() => {
    githubFalso();
    relogio = new DataReal(2026, 11, 16, 23, 50).getTime();
    globalThis.Date = class extends DataReal { constructor(...a) { super(...(a.length ? a : [relogio])); } };
  });
  afterEach(() => { globalThis.fetch = fetchReal; globalThis.Date = DataReal; globalThis.FormData = FormDataReal; delete globalThis.window; delete globalThis.document; delete globalThis.localStorage; });

  test('lança pela tela e limpa o formulário', async () => {
    await abrir();
    preencher('form-partida', { mapaId: 'mar-seco', abates: '1', drones: '2', impericias: '0' });
    await enviar('form-partida');
    assert.equal(noServidor().partidas.length, 1);
    assert.equal(el('form-partida').elements.abates.value, '');
  });

  const digitar = (v) => { preencher('form-partida', v); el('form-partida').ouvintes.input(); };
  const abates = () => el('form-partida').elements.abates;
  const botaoEditar = () => el('cartoes').children[0].children.at(-1).children[0];

  test('digitar os tipos soma e trava o total; limpar devolve o que estava digitado', async () => {
    await abrir();
    digitar({ abates: '9' });
    assert.equal(abates().readOnly, false);
    digitar({ infantaria: '20', veiculos: '3', artilharia: '4' });
    assert.deepEqual([String(abates().value), abates().readOnly], ['27', true]);
    digitar({ infantaria: '', veiculos: '', artilharia: '' });
    assert.deepEqual([abates().value, abates().readOnly], ['9', false]);
  });

  test('editar partida sem tipos depois de uma com tipos mostra o total certo', async () => {
    await abrir();
    digitar({ mapaId: 'mar-seco', drones: '23', impericias: '1', infantaria: '20', veiculos: '3', artilharia: '4' });
    await enviar('form-partida');
    assert.deepEqual([abates().value, abates().readOnly], ['', false]);
    botaoEditar().onclick();
    assert.equal(abates().readOnly, true);
    el('cancelar-edicao').ouvintes.click();
    gravarPorFora((d) => ({ ...d, partidas: [partida('velha')] }));
    doc.ouvintes.visibilitychange();
    await esperar();
    botaoEditar().onclick();
    const e = el('form-partida').elements;
    assert.deepEqual([e.abates.value, e.abates.readOnly, e.tempo.value, e.perdidos.value, e.infantaria.value], [20, false, '', '', '']);
    e.rank.value = 'A';
    await enviar('form-partida');
    assert.deepEqual(noServidor().partidas, [partida('velha', { rank: 'A' })]);
  });

  test('após erro de rede, lançar OUTRO mapa não apaga a partida que chegou a gravar', async () => {
    await abrir();
    preencher('form-partida', { mapaId: 'mar-seco', abates: '27', drones: '26', impericias: '3' });
    gh.perderResposta = true;
    await enviar('form-partida');
    assert.match(el('erro-partida').textContent, /Sem conexão/);
    preencher('form-partida', { mapaId: 'vila-de-verao', abates: '20', drones: '19', impericias: '3' });
    await enviar('form-partida');
    assert.deepEqual(noServidor().partidas.map((p) => p.mapaId), ['mar-seco', 'vila-de-verao']);
  });

  test('após erro de rede, cadastrar OUTRO mapa não substitui o primeiro', async () => {
    await abrir();
    preencher('form-mapa', { nome: 'Porto' });
    gh.perderResposta = true;
    await enviar('form-mapa');
    preencher('form-mapa', { nome: 'Galpão' });
    await enviar('form-mapa');
    assert.deepEqual(noServidor().mapas.map((m) => m.nome).slice(2), ['Porto', 'Galpão']);
  });

  test('aba escondida na virada do dia passa para a data nova', async () => {
    await abrir();
    relogio += 20 * 60000;
    doc.ouvintes.visibilitychange();
    assert.equal(el('form-partida').elements.data.value, '2026-12-17');
  });

  test('aba sempre visível na virada do dia não lança com a data de ontem', async () => {
    await abrir();
    relogio += 20 * 60000;
    preencher('form-partida', { mapaId: 'mar-seco', abates: '1', drones: '2', impericias: '0' });
    await enviar('form-partida');
    assert.equal(noServidor().partidas[0].data, '2026-12-17');
  });
});
