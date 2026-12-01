import test from 'node:test';
import assert from 'node:assert/strict';
import {safeMedia} from '../src/media.js';

const origin = 'https://example.supabase.co';
const path = '/storage/v1/object/sign/catalog-media/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/33333333-3333-4333-8333-333333333333.png';
test('permite imágenes raster preparadas y firma del bucket del proyecto', () => {
  assert.equal(safeMedia('data:image/png;base64,YQ==', origin), 'data:image/png;base64,YQ==');
  assert.equal(safeMedia(origin + path + '?token=abc', origin), origin + path + '?token=abc');
});
test('rechaza imágenes externas, URLs públicas, rutas ajenas y contenido ejecutable', () => {
  for (const value of [
    'javascript:alert(1)',
    'data:image/svg+xml;base64,PHN2Zz4=',
    'https://attacker.invalid' + path + '?token=x',
    'https://example.supabase.co.attacker.invalid' + path + '?token=x',
    'https://user:pass@example.supabase.co' + path + '?token=x',
    origin + path,
    origin + path.replace('/sign/', '/public/') + '?token=x',
    origin + path.replace('/catalog-media/', '/other-bucket/') + '?token=x',
    origin + path.replace('.png', '.svg') + '?token=x',
    origin + path.replace('33333333-3333-4333-8333-333333333333.png', '../secret.png') + '?token=x'
  ]) assert.equal(safeMedia(value, origin), '', value);
});

