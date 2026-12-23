import * as D from './dados.js';
import * as C from './calculo.js';
import { criarArmazenamento } from './armazenamento.js';

const $ = (id) => document.getElementById(id);
const armazenamento = criarArmazenamento(localStorage);
const formPartida = $('form-partida');
const formMapa = $('form-mapa');
const formConexao = $('form-conexao');

const estado = { dados: null, hoje: C.dataLocal(), dia: C.dataLocal(), idPartida: D.novoId(), partidaEnviada: null, idMapa: D.novoId(), mapaEnviado: null, original: null, abatesDigitado: '', ocupado: false, operacoes: 0 };

function criar(tag, props = {}, ...filhos) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...filhos);
  return e;
}

function avisar(texto, falha = false) {
  $('aviso').textContent = texto;
  $('aviso').classList.toggle('falha', falha);
  $('aviso').hidden = !texto;
}

function mostrarErro(id, texto) {
  $(id).textContent = texto;
  $(id).hidden = !texto;
}

function mensagem(erro) {
  if (erro instanceof D.ErroDados) return erro.message;
  console.error(erro);
  return 'Algo deu errado. Recarregue a página e tente de novo.';
}

async function executar(tarefa, aoFalhar) {
  if (estado.ocupado) return false;
  estado.ocupado = true;
  estado.operacoes++;
  let ok = false;
  const botoes = [...document.querySelectorAll('button')].filter((b) => !b.disabled);
  botoes.forEach((b) => { b.disabled = true; });
  avisar('');
  try {
    estado.dados = await tarefa();
    ok = true;
  } catch (erro) {
    aoFalhar(mensagem(erro));
  }
  botoes.forEach((b) => { b.disabled = false; });
  estado.ocupado = false;
  desenhar();
  if (!ok) recarregar();
  return ok;
}

// Traz o que mudou em outro aparelho sem travar a tela nem mexer no que está sendo digitado.
async function recarregar() {
  if (estado.ocupado) return;
  const operacoes = estado.operacoes;
  try {
    const dados = await armazenamento.carregar();
    if (operacoes !== estado.operacoes || JSON.stringify(dados) === JSON.stringify(estado.dados)) return;
    estado.dados = dados;
    desenhar();
  } catch { /* a próxima gravação mostra o erro */ }
}

const nomeMapa = (id) => estado.dados.mapas.find((m) => m.id === id)?.nome ?? '';

function abrirTela(nome) {
  avisar('');
  for (const b of document.querySelectorAll('nav button')) {
    if (b.dataset.tela === nome) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
    $('tela-' + b.dataset.tela).hidden = b.dataset.tela !== nome;
  }
}

function irParaDia(data) {
  estado.dia = data;
  if (!estado.original) formPartida.elements.data.value = data;
  desenhar();
}

// Com os tipos preenchidos o total é a soma deles; sem os tipos volta a ser digitado.
function atualizarAbates() {
  const { abates, infantaria, veiculos, artilharia } = formPartida.elements;
  const tipos = [infantaria, veiculos, artilharia].map((c) => String(c.value).trim());
  const porTipo = tipos.some((t) => t !== '');
  if (porTipo && !abates.readOnly) estado.abatesDigitado = abates.value;
  if (!porTipo && abates.readOnly) abates.value = estado.abatesDigitado;
  abates.readOnly = porTipo;
  if (!porTipo) return;
  const soma = tipos.reduce((total, t) => total + Number(t), 0);
  abates.value = Number.isInteger(soma) ? soma : '';
}

function limparFormulario() {
  estado.original = null;
  estado.partidaEnviada = null;
  estado.idPartida = D.novoId();
  formPartida.reset();
  formPartida.elements.abates.readOnly = false;
  formPartida.elements.data.value = estado.dia;
  mostrarErro('erro-partida', '');
  desenharFormulario();
}

function editarPartida(p) {
  estado.original = p;
  estado.idPartida = p.id;
  formPartida.elements.abates.readOnly = false;
  for (const campo of ['data', 'mapaId', 'tempo', 'drones', 'perdidos', 'infantaria', 'veiculos', 'artilharia', 'abates', 'impericias', 'rank']) {
    formPartida.elements[campo].value = p[campo] ?? '';
  }
  atualizarAbates();
  mostrarErro('erro-partida', '');
  desenharFormulario();
  formPartida.scrollIntoView({ block: 'start' });
  formPartida.elements.tempo.focus();
}

async function excluirPartida(p) {
  if (!confirm(`Excluir a partida em ${nomeMapa(p.mapaId)} de ${C.dataBr(p.data)}?`)) return;
  const ok = await executar(() => armazenamento.alterar((d) => D.excluirPartida(d, p.id)), (t) => avisar(t, true));
  if (!ok) return;
  if (estado.idPartida === p.id) limparFormulario();
  avisar('Partida excluída.');
}

function desenharFormulario() {
  $('titulo-form').textContent = estado.original ? 'Editar partida' : 'Lançar partida';
  $('gravar-partida').textContent = estado.original ? 'Salvar alteração' : 'Lançar partida';
  $('cancelar-edicao').hidden = !estado.original;
}

function desenharMapasDoFormulario() {
  const campo = formPartida.elements.mapaId;
  const atual = campo.value;
  campo.replaceChildren(
    criar('option', { value: '', textContent: estado.dados.mapas.length ? 'Escolha o mapa' : 'Cadastre um mapa primeiro' }),
    ...estado.dados.mapas.map((m) => criar('option', { value: m.id, textContent: m.nome }))
  );
  campo.value = estado.dados.mapas.some((m) => m.id === atual) ? atual : '';
}

const ouTraco = (valor) => valor ?? '—';

function cartao(p) {
  const linha = (rotulo, valor, classe = '') => [criar('dt', { className: classe, textContent: rotulo }), criar('dd', { textContent: valor })];
  const destaque = criar('div', { className: 'destaque' },
    criar('div', {}, criar('span', { textContent: 'K/D' }), criar('strong', { className: 'kd', textContent: C.formatarKd(C.kd(p)) })));
  if (p.rank) {
    destaque.append(criar('div', { className: 'rank' },
      criar('span', { textContent: 'RANK' }),
      criar('strong', { className: p.rank.startsWith('S') ? 's' : '', textContent: p.rank })));
  }
  return criar('article', { className: 'cartao' },
    criar('h3', { textContent: nomeMapa(p.mapaId) }),
    criar('time', { dateTime: p.data, textContent: C.dataBr(p.data) }),
    destaque,
    criar('dl', {},
      ...linha('Tempo', ouTraco(p.tempo)),
      ...linha('Drones utilizados', p.drones),
      ...linha('Drones perdidos', ouTraco(p.perdidos)),
      ...linha('Abates', p.abates),
      ...linha('Infantaria', ouTraco(p.infantaria), 'parte'),
      ...linha('Veículos', ouTraco(p.veiculos), 'parte'),
      ...linha('Artilharia', ouTraco(p.artilharia), 'parte'),
      ...linha('Imperícias', p.impericias),
      ...linha('Taxa de imperícia', C.formatarTaxa(C.taxaImpericia(p)))),
    criar('div', { className: 'botoes' },
      criar('button', { type: 'button', textContent: 'Editar', onclick: () => editarPartida(p) }),
      criar('button', { type: 'button', textContent: 'Excluir', onclick: () => excluirPartida(p) })));
}

function desenharDia() {
  const { dados, dia } = estado;
  const partidas = D.partidasDoDia(dados, dia);
  const faltando = D.mapasFaltando(dados, dia);
  $('dia-titulo').textContent = C.dataBr(dia);
  $('dia-hoje').hidden = dia === C.dataLocal();

  if (!partidas.length) {
    $('total-dia').replaceChildren(criar('p', { className: 'vazio', textContent: 'Nenhuma partida neste dia. Lance a primeira no formulário.' }));
  } else {
    const t = C.totalizar(partidas);
    const item = (rotulo, valor) => criar('div', {}, criar('dt', { textContent: rotulo }), criar('dd', { textContent: valor }));
    $('total-dia').replaceChildren(criar('dl', { className: 'total' },
      item('K/D do dia', C.formatarKd(C.kd(t))),
      item('Abates', t.abates),
      item('Drones', t.drones),
      item('Imperícias', t.impericias),
      item('Taxa de imperícia', C.formatarTaxa(C.taxaImpericia(t))),
      item('Mapas jogados', `${dados.mapas.length - faltando.length} de ${dados.mapas.length}`)));
  }

  $('faltando').replaceChildren(...(faltando.length ? [criar('div', { className: 'faltando' },
    criar('span', { textContent: 'Falta jogar' }),
    ...faltando.map((m) => criar('button', {
      type: 'button',
      textContent: m.nome,
      onclick: () => {
        if (estado.original) limparFormulario();
        formPartida.elements.mapaId.value = m.id;
        formPartida.elements.tempo.focus();
      }
    })))] : []));
  $('cartoes').replaceChildren(...partidas.map(cartao));
}

function desenharHistorico() {
  const partidas = estado.dados.partidas.map((p, i) => ({ p, i }));
  const maisRecente = (a, b) => b.p.data.localeCompare(a.p.data) || b.i - a.i;
  partidas.sort($('ordem').value === 'kd' ? (a, b) => C.kd(b.p) - C.kd(a.p) || maisRecente(a, b) : maisRecente);
  if (!partidas.length) {
    $('historico').replaceChildren(criar('p', { className: 'vazio', textContent: 'Nenhuma partida lançada ainda.' }));
    return;
  }
  // O total deixa em branco o que as partidas antigas não têm: a soma sairia incompleta.
  const semSoma = () => '';
  const numeros = (p, opcional) => [opcional(p.tempo), p.drones, opcional(p.perdidos), p.abates, opcional(p.infantaria), opcional(p.veiculos), opcional(p.artilharia), p.impericias, C.formatarKd(C.kd(p)), C.formatarTaxa(C.taxaImpericia(p))];
  const celula = (valor) => criar('td', { textContent: valor });
  const titulos = ['Data', 'Mapa', 'Tempo', 'Drones', 'Perdidos', 'Abates', 'Infantaria', 'Veículos', 'Artilharia', 'Imperícias', 'K/D', 'Imperícia (%)', 'Rank'];
  $('historico').replaceChildren(criar('div', { className: 'rolagem', tabIndex: 0, ariaLabel: 'Tabela de partidas' }, criar('table', {},
    criar('thead', {}, criar('tr', {}, ...titulos.map((t) => criar('th', { scope: 'col', textContent: t })))),
    criar('tbody', {}, ...partidas.map(({ p }) => criar('tr', {},
      criar('td', {}, criar('button', { type: 'button', textContent: C.dataBr(p.data), onclick: () => { irParaDia(p.data); abrirTela('dia'); } })),
      celula(nomeMapa(p.mapaId)), ...numeros(p, ouTraco).map(celula), celula(p.rank)))),
    criar('tfoot', {}, criar('tr', {}, celula('Total'), celula(''), ...numeros(C.totalizar(estado.dados.partidas), semSoma).map(celula), celula(''))))));
}

function desenharMapas() {
  const { mapas, partidas } = estado.dados;
  $('lista-mapas').replaceChildren(...mapas.map((m) => {
    const quantas = partidas.filter((p) => p.mapaId === m.id).length;
    const texto = quantas === 0 ? 'Nenhuma partida' : quantas === 1 ? '1 partida' : `${quantas} partidas`;
    const item = criar('li', {},
      criar('span', { className: 'nome' }, m.nome, criar('small', { textContent: texto })),
      criar('button', { type: 'button', textContent: 'Renomear', onclick: () => renomear(m) }));
    if (!quantas) item.append(criar('button', { type: 'button', textContent: 'Excluir', onclick: () => excluirMapa(m) }));
    return item;
  }));
}

async function renomear(m) {
  const nome = prompt('Novo nome do mapa', m.nome);
  if (nome === null) return;
  mostrarErro('erro-mapa', '');
  if (await executar(() => armazenamento.alterar((d) => D.renomearMapa(d, m.id, nome)), (t) => mostrarErro('erro-mapa', t))) avisar('Mapa renomeado.');
}

async function excluirMapa(m) {
  if (!confirm(`Excluir o mapa ${m.nome}?`)) return;
  mostrarErro('erro-mapa', '');
  if (await executar(() => armazenamento.alterar((d) => D.excluirMapa(d, m.id)), (t) => mostrarErro('erro-mapa', t))) avisar('Mapa excluído.');
}

function desenharGravacao() {
  const c = armazenamento.conexao();
  $('situacao').textContent = c
    ? `As partidas estão sendo gravadas no GitHub, em ${c.usuario}/${c.repositorio}.`
    : 'As partidas estão sendo gravadas só neste navegador.';
  formConexao.hidden = !!c;
  $('desconectar').hidden = !c;
}

function desenhar() {
  desenharFormulario();
  desenharMapasDoFormulario();
  desenharDia();
  desenharHistorico();
  desenharMapas();
  desenharGravacao();
}

formPartida.addEventListener('input', atualizarAbates);

formPartida.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  mostrarErro('erro-partida', '');
  if (estado.ocupado) return;
  virarDia();
  const campos = Object.fromEntries(new FormData(formPartida));
  const enviada = JSON.stringify(campos);
  const { original } = estado;
  // Se o envio anterior gravou e só a resposta se perdeu, repetir o id com outros valores apagaria aquela partida.
  if (!original && estado.partidaEnviada && estado.partidaEnviada !== enviada) estado.idPartida = D.novoId();
  estado.partidaEnviada = enviada;
  const partida = { id: estado.idPartida, ...campos };
  const operacao = (d) => (original ? D.alterarPartida(d, partida, original) : D.lancarPartida(d, partida));
  const ok = await executar(() => armazenamento.alterar(operacao), (t) => mostrarErro('erro-partida', t));
  if (!ok) return;
  estado.dia = partida.data;
  limparFormulario();
  desenhar();
  formPartida.elements.mapaId.focus({ preventScroll: true });
  avisar(original ? 'Alteração salva.' : `Partida lançada: ${nomeMapa(partida.mapaId)}.`);
});

formMapa.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  mostrarErro('erro-mapa', '');
  if (estado.ocupado) return;
  const nome = formMapa.elements.nome.value;
  if (estado.mapaEnviado !== null && estado.mapaEnviado !== nome) estado.idMapa = D.novoId();
  estado.mapaEnviado = nome;
  const id = estado.idMapa;
  if (!await executar(() => armazenamento.alterar((d) => D.cadastrarMapa(d, id, nome)), (t) => mostrarErro('erro-mapa', t))) return;
  estado.idMapa = D.novoId();
  estado.mapaEnviado = null;
  formMapa.reset();
  formMapa.elements.nome.focus();
  avisar(`Mapa cadastrado: ${nomeMapa(id)}.`);
});

formConexao.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  mostrarErro('erro-conexao', '');
  const conexao = Object.fromEntries(new FormData(formConexao));
  if (!await executar(() => armazenamento.conectar(conexao), (t) => mostrarErro('erro-conexao', t))) return;
  formConexao.reset();
  avisar('Conectado. As partidas agora ficam gravadas no GitHub.');
});

$('desconectar').addEventListener('click', async () => {
  if (!confirm('Desconectar este aparelho? As partidas continuam no GitHub, mas somem deste navegador.')) return;
  if (await executar(async () => armazenamento.desconectar(), (t) => avisar(t, true))) avisar('Aparelho desconectado.');
});

$('cancelar-edicao').addEventListener('click', limparFormulario);
$('dia-anterior').addEventListener('click', () => irParaDia(C.somarDias(estado.dia, -1)));
$('dia-seguinte').addEventListener('click', () => irParaDia(C.somarDias(estado.dia, 1)));
$('dia-hoje').addEventListener('click', () => irParaDia(C.dataLocal()));
$('ordem').addEventListener('change', desenharHistorico);
for (const b of document.querySelectorAll('nav button')) b.addEventListener('click', () => abrirTela(b.dataset.tela));

// Aba que ficou aberta de um dia para o outro não pode lançar com a data de ontem.
function virarDia() {
  const ontem = estado.hoje;
  estado.hoje = C.dataLocal();
  if (estado.hoje === ontem) return;
  const { data } = formPartida.elements;
  if (!estado.original && data.value === ontem) data.value = estado.hoje;
  if (estado.dia === ontem) estado.dia = estado.hoje;
  desenhar();
}

function aoVoltar() {
  if (document.hidden) return;
  virarDia();
  recarregar();
}
document.addEventListener('visibilitychange', aoVoltar);
window.addEventListener('focus', aoVoltar);

window.addEventListener('storage', () => {
  if (estado.ocupado) return;
  estado.dados = armazenamento.lerLocal();
  desenhar();
});

estado.dados = armazenamento.lerLocal();
limparFormulario();
desenhar();
if (armazenamento.conexao()) {
  executar(() => armazenamento.carregar(), (t) => avisar(`${t} Mostrando a última cópia deste navegador.`, true));
}
