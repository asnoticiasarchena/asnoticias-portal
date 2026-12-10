import assert from 'node:assert/strict';
import { readVolumePolicy, madridHour, isUrgentEditorialText, volumeMode } from './lib/publication-volume.mjs';

const policy = readVolumePolicy({});
assert.deepEqual(policy, { maxPerDay: 10, urgentExtra: 3, activeStart: 7, activeEnd: 23 });
assert.deepEqual(
  readVolumePolicy({ EDITORIAL_DAILY_MAX_POSTS: '6', EDITORIAL_URGENT_EXTRA_POSTS: '0', EDITORIAL_ACTIVE_HOURS: '8-22' }),
  { maxPerDay: 6, urgentExtra: 0, activeStart: 8, activeEnd: 22 },
);
assert.deepEqual(readVolumePolicy({ EDITORIAL_DAILY_MAX_POSTS: 'x', EDITORIAL_ACTIVE_HOURS: '23-7' }).activeStart, 7);

// Madrid is UTC+1 in winter and UTC+2 in summer.
assert.equal(madridHour(new Date('2026-12-10T06:00:00Z')), 7);
assert.equal(madridHour(new Date('2026-12-10T22:30:00Z')), 23);
assert.equal(madridHour(new Date('2026-12-10T23:00:00Z')), 0);
assert.equal(madridHour(new Date('2026-07-10T05:00:00Z')), 7);

assert.equal(volumeMode(policy, { hour: 7, publishedToday: 0 }).mode, 'open');
assert.equal(volumeMode(policy, { hour: 23, publishedToday: 9 }).mode, 'open');
assert.deepEqual(volumeMode(policy, { hour: 6, publishedToday: 0 }), { mode: 'urgent_only', reason: 'outside_active_hours' });
assert.deepEqual(volumeMode(policy, { hour: 0, publishedToday: 2 }), { mode: 'urgent_only', reason: 'outside_active_hours' });
assert.deepEqual(volumeMode(policy, { hour: 12, publishedToday: 10 }), { mode: 'urgent_only', reason: 'daily_cap_reached' });
assert.deepEqual(volumeMode(policy, { hour: 12, publishedToday: 13 }), { mode: 'closed', reason: 'daily_cap_reached' });
assert.equal(volumeMode(policy, { hour: 3, publishedToday: 13 }).mode, 'closed');

assert.ok(isUrgentEditorialText('Muere un motorista en un accidente en la RM-15'));
assert.ok(isUrgentEditorialText('Incendio en una nave de Molina', ''));
assert.ok(isUrgentEditorialText('Aemet activa la alerta naranja por lluvias'));
assert.ok(isUrgentEditorialText('Buscan a un joven desaparecido en Cieza'));
assert.ok(isUrgentEditorialText('Atropellan a una mujer en Archena'));
assert.ok(isUrgentEditorialText('Llamadas al 112 por la DANA'));
assert.ok(!isUrgentEditorialText('La CHS sigue con la planificación hidrológica 2028-2033'));
assert.ok(!isUrgentEditorialText('Cieza suma 1.244 firmas contra la montería de Almadenes'));
assert.ok(!isUrgentEditorialText('Contrato temporal para la piscina municipal'));

console.log('PASS publication volume policy');
