import test from 'node:test';
import assert from 'node:assert/strict';
import { dataLocal, dataBr, somarDias, kd, taxaImpericia, formatarKd, formatarTaxa, totalizar } from '../js/calculo.js';

const marSeco = { drones: 26, abates: 27, impericias: 3 };
const vila = { drones: 19, abates: 20, impericias: 3 };

test('números iguais aos do Excel', () => {
  assert.equal(formatarKd(kd(marSeco)), '1,038');
  assert.equal(formatarTaxa(taxaImpericia(marSeco)), '11,54%');
  assert.equal(formatarKd(kd(vila)), '1,053');
  assert.equal(formatarTaxa(taxaImpericia(vila)), '15,79%');
});

test('total do dia calcula sobre a soma', () => {
  const t = totalizar([marSeco, vila]);
  assert.deepEqual(t, { drones: 45, abates: 47, impericias: 6 });
  assert.equal(formatarKd(kd(t)), '1,044');
  assert.equal(formatarTaxa(taxaImpericia(t)), '13,33%');
});

test('dia sem partida não divide por zero', () => {
  assert.equal(formatarKd(kd(totalizar([]))), '0,000');
  assert.equal(formatarTaxa(taxaImpericia(totalizar([]))), '0,00%');
});

test('data usa o dia local, mesmo às 23h', () => {
  assert.equal(dataLocal(new Date(2026, 11, 16, 23, 30)), '2026-12-16');
  assert.equal(somarDias('2026-12-31', 1), '2027-01-01');
  assert.equal(somarDias('2026-03-01', -1), '2026-02-28');
  assert.equal(dataBr('2026-12-16'), '16/12/2026');
});
