import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../js/dados.js';

const base = { id: 'p1', data: '2026-12-16', mapaId: 'vila-de-verao', drones: '19', abates: '20', impericias: '3', rank: 's' };
const com = (extra) => ({ ...base, ...extra });

test('lança convertendo número e rank', () => {
  const d = D.lancarPartida(D.dadosIniciais(), base);
  assert.deepEqual(d.partidas, [{ id: 'p1', data: '2026-12-16', mapaId: 'vila-de-verao', drones: 19, abates: 20, impericias: 3, rank: 'S' }]);
});

test('lançar de novo com o mesmo id não duplica', () => {
  const d = D.lancarPartida(D.lancarPartida(D.dadosIniciais(), base), base);
  assert.equal(d.partidas.length, 1);
});

test('recusa partida inválida', () => {
  const ruins = [{ drones: '0' }, { drones: '' }, { drones: '-1' }, { drones: '1.5' }, { drones: '1e2' }, { drones: '10000' },
    { abates: '' }, { abates: '-2' }, { impericias: '20' }, { mapaId: 'nao-existe' }, { data: '2026-02-30' }, { data: '' }, { rank: '<b>' }];
  for (const r of ruins) assert.throws(() => D.lancarPartida(D.dadosIniciais(), com(r)), D.ErroDados, JSON.stringify(r));
});

test('aceita partida sem rank e com abates acima dos drones', () => {
  assert.equal(D.lancarPartida(D.dadosIniciais(), com({ rank: '', abates: '40' })).partidas[0].abates, 40);
});

test('alterar partida excluída em outro aparelho avisa', () => {
  assert.throws(() => D.alterarPartida(D.dadosIniciais(), base, base), /já foi excluída/);
});

test('editar com valores velhos não desfaz a correção do outro aparelho', () => {
  const d = D.lancarPartida(D.dadosIniciais(), base);
  const original = d.partidas[0];
  const outro = D.alterarPartida(d, com({ abates: '8' }), original);
  assert.throws(() => D.alterarPartida(outro, com({ rank: 'A' }), original), /alterada em outro aparelho/);
  assert.equal(D.alterarPartida(outro, com({ abates: '8' }), original).partidas[0].abates, 8);
});

test('unir mantém mapa inicial renomeado antes de conectar', () => {
  let local = D.renomearMapa(D.dadosIniciais(), 'mar-seco', 'Deserto');
  local = D.lancarPartida(local, com({ mapaId: 'mar-seco' }));
  const u = D.unir(D.dadosIniciais(), local);
  assert.deepEqual(u.mapas.map((m) => m.nome), ['Mar Seco', 'Vila de Verão', 'Deserto']);
  assert.equal(u.partidas[0].mapaId, u.mapas[2].id);
  assert.notEqual(u.mapas[2].id, 'mar-seco');
});

test('cadastro de mapas', () => {
  let d = D.cadastrarMapa(D.dadosIniciais(), 'm3', '  Porto   Velho ');
  assert.equal(d.mapas.at(-1).nome, 'Porto Velho');
  assert.throws(() => D.cadastrarMapa(d, 'm4', 'vila de verao'), /já está cadastrado/);
  assert.throws(() => D.cadastrarMapa(d, 'm4', '  '), D.ErroDados);
  d = D.renomearMapa(d, 'm3', 'Porto');
  assert.equal(d.mapas.at(-1).nome, 'Porto');
  assert.equal(D.excluirMapa(d, 'm3').mapas.length, 2);
  assert.throws(() => D.excluirMapa(D.lancarPartida(d, base), 'vila-de-verao'), /tem partidas/);
});

test('mapas que faltam no dia', () => {
  const d = D.lancarPartida(D.dadosIniciais(), base);
  assert.deepEqual(D.mapasFaltando(d, '2026-12-16').map((m) => m.id), ['mar-seco']);
  assert.equal(D.mapasFaltando(d, '2026-12-17').length, 2);
});

test('normalizar aceita o próprio formato e recusa o resto', () => {
  const d = D.lancarPartida(D.dadosIniciais(), base);
  assert.deepEqual(D.normalizar(JSON.parse(JSON.stringify(d))), d);
  for (const r of [null, {}, { ...d, versao: 3 }, { ...d, partidas: [com({ drones: 0 })] }, { ...d, partidas: [d.partidas[0], d.partidas[0]] }, { ...d, mapas: [null] }]) {
    assert.throws(() => D.normalizar(r), /não reconhece/);
  }
});

test('unir junta sem duplicar e casa mapa de mesmo nome', () => {
  const remoto = { versao: 1, mapas: [{ id: 'r1', nome: 'Porto' }], partidas: [com({ id: 'a', mapaId: 'r1' })] };
  let local = D.cadastrarMapa(D.dadosIniciais(), 'l1', 'porto');
  local = D.lancarPartida(local, com({ id: 'b', mapaId: 'l1' }));
  local = D.lancarPartida(local, com({ id: 'a', mapaId: 'l1' }));
  const u = D.unir(remoto, local);
  assert.deepEqual(u.mapas, remoto.mapas);
  assert.deepEqual(u.partidas.map((p) => [p.id, p.mapaId]), [['a', 'r1'], ['b', 'r1']]);
});

test('unir leva mapa inicial só quando ele tem partida', () => {
  const remoto = { versao: 1, mapas: [], partidas: [] };
  assert.equal(D.unir(remoto, D.dadosIniciais()).mapas.length, 0);
  assert.deepEqual(D.unir(remoto, D.lancarPartida(D.dadosIniciais(), base)).mapas.map((m) => m.id), ['vila-de-verao']);
});

const doJogo = { tempo: '15:43', drones: '23', perdidos: '1', infantaria: '20', veiculos: '3', artilharia: '4', abates: '', impericias: '2' };
const lancar = (extra) => D.lancarPartida(D.dadosIniciais(), com(extra)).partidas[0];

test('tela final do jogo: abates é a soma dos tipos', () => {
  assert.deepEqual(lancar(doJogo), { id: 'p1', data: '2026-12-16', mapaId: 'vila-de-verao', tempo: '15:43', drones: 23, perdidos: 1, infantaria: 20, veiculos: 3, artilharia: 4, abates: 27, impericias: 2, rank: 'S' });
  assert.equal(lancar({ ...doJogo, abates: '99' }).abates, 27);
});

test('tipo em branco vale zero quando outro foi informado', () => {
  const p = lancar({ ...doJogo, veiculos: '', artilharia: ' ' });
  assert.deepEqual([p.infantaria, p.veiculos, p.artilharia, p.abates], [20, 0, 0, 20]);
  assert.equal(lancar({ infantaria: '0', abates: '' }).abates, 0);
});

test('tempo aceita com e sem dois-pontos', () => {
  for (const [entra, sai] of [['15:43', '15:43'], ['1543', '15:43'], [' 943 ', '09:43'], ['0:07', '00:07'], ['75:00', '75:00'], ['105:20', '105:20']]) {
    assert.equal(lancar({ tempo: entra }).tempo, sai, entra);
    assert.equal(lancar({ tempo: sai }).tempo, sai);
  }
  for (const t of ['15:75', 'abc', '43', '15:4', '1:15:43', '-1:20', '<b>']) assert.throws(() => lancar({ tempo: t }), D.ErroDados, t);
});

test('recusa campos novos inválidos', () => {
  for (const r of [{ perdidos: '20' }, { perdidos: '-1' }, { perdidos: 'x' }, { infantaria: '1.5' }, { veiculos: '-1' }, { infantaria: '9999', veiculos: '1' }]) {
    assert.throws(() => lancar(r), D.ErroDados, JSON.stringify(r));
  }
});

test('campo não informado fica ausente, não vira zero', () => {
  const p = lancar({ tempo: '', perdidos: '', infantaria: '', veiculos: '', artilharia: '' });
  for (const c of ['tempo', 'perdidos', 'infantaria', 'veiculos', 'artilharia']) assert.ok(!(c in p), c);
  assert.equal(lancar({ perdidos: '0' }).perdidos, 0);
});

test('arquivo versão 1 é lido inteiro e passa a versão 2', () => {
  const antigo = { versao: 1, mapas: [{ id: 'm', nome: 'Porto' }], partidas: [com({ mapaId: 'm', drones: 19, abates: 20, impericias: 3, rank: 'S' })] };
  assert.deepEqual(D.normalizar(antigo), { ...antigo, versao: 2 });
});

test('mudança só no tempo em outro aparelho é percebida', () => {
  const d = D.lancarPartida(D.dadosIniciais(), com(doJogo));
  const original = d.partidas[0];
  const outro = D.alterarPartida(d, com({ ...doJogo, tempo: '10:00' }), original);
  assert.throws(() => D.alterarPartida(outro, com({ ...doJogo, rank: 'A' }), original), /alterada em outro aparelho/);
});
