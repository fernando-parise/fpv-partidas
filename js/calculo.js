export function dataLocal(d = new Date()) {
  const dois = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`;
}

export function somarDias(data, dias) {
  const [a, m, d] = data.split('-').map(Number);
  return dataLocal(new Date(a, m - 1, d + dias));
}

export function dataBr(data) {
  return data.split('-').reverse().join('/');
}

export function kd(p) {
  return p.drones > 0 ? p.abates / p.drones : 0;
}

export function taxaImpericia(p) {
  return p.drones > 0 ? p.impericias / p.drones : 0;
}

// 23/160 em ponto flutuante dá 14,374999...%, que arredondaria para baixo; o Excel mostra 14,38%.
function semRuido(valor) {
  return Number(valor.toPrecision(12));
}

export function formatarKd(valor) {
  return semRuido(valor).toLocaleString('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
}

export function formatarTaxa(valor) {
  return semRuido(valor * 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%';
}

export function totalizar(partidas) {
  const total = { drones: 0, abates: 0, impericias: 0 };
  for (const p of partidas) {
    total.drones += p.drones;
    total.abates += p.abates;
    total.impericias += p.impericias;
  }
  return total;
}
