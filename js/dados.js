import { dataLocal } from './calculo.js';

export class ErroDados extends Error {}

// A versão 1 não tinha tempo, perdidos nem abates por tipo. Subiu para o site antigo recusar o arquivo em vez de apagar esses campos.
const VERSAO = 2;
const LIMITE = 9999;
const MAPAS_INICIAIS = [
  { id: 'mar-seco', nome: 'Mar Seco' },
  { id: 'vila-de-verao', nome: 'Vila de Verão' }
];

export function dadosIniciais() {
  return { versao: VERSAO, mapas: MAPAS_INICIAIS.map((m) => ({ ...m })), partidas: [] };
}

export function novoId() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function chaveNome(nome) {
  return nome.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

function dataValida(data) {
  if (typeof data !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(data)) return false;
  const [a, m, d] = data.split('-').map(Number);
  return a >= 2000 && a <= 2100 && dataLocal(new Date(a, m - 1, d)) === data;
}

function inteiro(valor, nome, minimo) {
  const texto = String(valor ?? '').trim();
  if (!/^\d+$/.test(texto) || Number(texto) < minimo || Number(texto) > LIMITE) {
    throw new ErroDados(`${nome}: informe um número inteiro de ${minimo} a ${LIMITE}.`);
  }
  return Number(texto);
}

const vazio = (valor) => String(valor ?? '').trim() === '';

// Texto e não segundos: 943 gravado como número seria relido como 9:43.
function validarTempo(valor) {
  const partes = /^(\d{1,3}):?(\d{2})$/.exec(String(valor).trim());
  if (!partes || Number(partes[2]) > 59) throw new ErroDados('Tempo: informe minutos e segundos, como 15:43.');
  return `${String(Number(partes[1])).padStart(2, '0')}:${partes[2]}`;
}

function validarTipos(bruta) {
  if (vazio(bruta.infantaria) && vazio(bruta.veiculos) && vazio(bruta.artilharia)) return null;
  const tipo = (valor, nome) => (vazio(valor) ? 0 : inteiro(valor, nome, 0));
  const tipos = {
    infantaria: tipo(bruta.infantaria, 'Infantaria'),
    veiculos: tipo(bruta.veiculos, 'Veículos'),
    artilharia: tipo(bruta.artilharia, 'Artilharia')
  };
  return { ...tipos, abates: inteiro(tipos.infantaria + tipos.veiculos + tipos.artilharia, 'Total de abates', 0) };
}

export function validarNomeMapa(nome) {
  const limpo = String(nome ?? '').replace(/\s+/g, ' ').replace(/[\p{Cc}\p{Cf}]/gu, '').trim();
  if (!limpo) throw new ErroDados('Informe o nome do mapa.');
  if (limpo.length > 40) throw new ErroDados('O nome do mapa pode ter até 40 letras.');
  return limpo;
}

export function validarPartida(bruta, mapas) {
  if (!dataValida(bruta.data)) throw new ErroDados('Informe uma data válida.');
  if (!mapas.some((m) => m.id === bruta.mapaId)) throw new ErroDados('Escolha um mapa da lista.');
  const drones = inteiro(bruta.drones, 'Drones utilizados', 1);
  const tipos = validarTipos(bruta) ?? { abates: inteiro(bruta.abates, 'Abates', 0) };
  const impericias = inteiro(bruta.impericias, 'Imperícias', 0);
  if (impericias > drones) throw new ErroDados('Imperícias não pode ser maior que drones utilizados.');
  const opcionais = {};
  if (!vazio(bruta.tempo)) opcionais.tempo = validarTempo(bruta.tempo);
  if (!vazio(bruta.perdidos)) {
    opcionais.perdidos = inteiro(bruta.perdidos, 'Drones perdidos', 0);
    if (opcionais.perdidos > drones) throw new ErroDados('Drones perdidos não pode ser maior que drones utilizados.');
  }
  const rank = String(bruta.rank ?? '').trim().toUpperCase();
  if (!/^([A-Z]{1,3}[+-]?)?$/.test(rank)) throw new ErroDados('Rank: use de uma a três letras, como S ou A+.');
  return { id: bruta.id, data: bruta.data, mapaId: bruta.mapaId, drones, ...tipos, impericias, rank, ...opcionais };
}

// Lança em vez de descartar o item ruim: descartar e regravar apagaria dado do arquivo.
export function normalizar(bruto) {
  const invalido = () => new ErroDados('O arquivo de partidas está num formato que este site não reconhece.');
  if (!bruto || ![1, VERSAO].includes(bruto.versao) || !Array.isArray(bruto.mapas) || !Array.isArray(bruto.partidas)) throw invalido();
  const ids = new Set();
  const conferirId = (item) => {
    if (!item || typeof item.id !== 'string' || !/^[a-z0-9-]{1,40}$/.test(item.id) || ids.has(item.id)) throw invalido();
    ids.add(item.id);
  };
  try {
    const mapas = bruto.mapas.map((m) => { conferirId(m); if (typeof m.nome !== 'string') throw invalido(); return { id: m.id, nome: validarNomeMapa(m.nome) }; });
    const partidas = bruto.partidas.map((p) => { conferirId(p); return validarPartida(p, mapas); });
    return { versao: VERSAO, mapas, partidas };
  } catch {
    throw invalido();
  }
}

// Repetir com o mesmo id não duplica: a resposta do GitHub pode se perder depois de gravar.
export function lancarPartida(dados, partida) {
  const nova = validarPartida(partida, dados.mapas);
  return { ...dados, partidas: [...dados.partidas.filter((p) => p.id !== nova.id), nova] };
}

export function alterarPartida(dados, partida, original) {
  const atual = dados.partidas.find((p) => p.id === partida.id);
  if (!atual) throw new ErroDados('Essa partida já foi excluída em outro aparelho.');
  const nova = validarPartida(partida, dados.mapas);
  const texto = JSON.stringify(atual);
  if (texto !== JSON.stringify(original) && texto !== JSON.stringify(nova)) {
    throw new ErroDados('Essa partida foi alterada em outro aparelho. Cancele e edite de novo com os valores atuais.');
  }
  return { ...dados, partidas: dados.partidas.map((p) => (p.id === nova.id ? nova : p)) };
}

export function excluirPartida(dados, id) {
  return { ...dados, partidas: dados.partidas.filter((p) => p.id !== id) };
}

function conferirNomeLivre(dados, nome, id) {
  if (dados.mapas.some((m) => m.id !== id && chaveNome(m.nome) === chaveNome(nome))) {
    throw new ErroDados(`O mapa ${nome} já está cadastrado.`);
  }
}

export function cadastrarMapa(dados, id, nome) {
  const limpo = validarNomeMapa(nome);
  conferirNomeLivre(dados, limpo, id);
  return { ...dados, mapas: [...dados.mapas.filter((m) => m.id !== id), { id, nome: limpo }] };
}

export function renomearMapa(dados, id, nome) {
  if (!dados.mapas.some((m) => m.id === id)) throw new ErroDados('Esse mapa já foi excluído em outro aparelho.');
  const limpo = validarNomeMapa(nome);
  conferirNomeLivre(dados, limpo, id);
  return { ...dados, mapas: dados.mapas.map((m) => (m.id === id ? { id, nome: limpo } : m)) };
}

export function excluirMapa(dados, id) {
  if (dados.partidas.some((p) => p.mapaId === id)) {
    throw new ErroDados('Esse mapa tem partidas lançadas e não pode ser excluído.');
  }
  return { ...dados, mapas: dados.mapas.filter((m) => m.id !== id) };
}

// Junta o que foi lançado só no navegador com o que já está no GitHub.
export function unir(remoto, local) {
  const mapas = [...remoto.mapas];
  const destino = new Map();
  for (const m of local.mapas) {
    const inicial = MAPAS_INICIAIS.find((i) => i.id === m.id);
    const renomeado = inicial && chaveNome(inicial.nome) !== chaveNome(m.nome);
    const igual = (!renomeado && mapas.find((r) => r.id === m.id)) || mapas.find((r) => chaveNome(r.nome) === chaveNome(m.nome));
    if (igual) {
      destino.set(m.id, igual.id);
      continue;
    }
    if (inicial && !renomeado && !local.partidas.some((p) => p.mapaId === m.id)) continue;
    const id = mapas.some((r) => r.id === m.id) ? novoId() : m.id;
    mapas.push({ id, nome: m.nome });
    destino.set(m.id, id);
  }
  const existentes = new Set(remoto.partidas.map((p) => p.id));
  const novas = local.partidas
    .filter((p) => !existentes.has(p.id))
    .map((p) => ({ ...p, mapaId: destino.get(p.mapaId) }));
  return { ...remoto, mapas, partidas: [...remoto.partidas, ...novas] };
}

export function partidasDoDia(dados, data) {
  return dados.partidas.filter((p) => p.data === data);
}

export function mapasFaltando(dados, data) {
  const jogados = new Set(partidasDoDia(dados, data).map((p) => p.mapaId));
  return dados.mapas.filter((m) => !jogados.has(m.id));
}
