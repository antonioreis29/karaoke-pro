import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyPendingRestore, createBackups, DB_FILE } from '../server/backup.mjs';
import { openDb } from '../server/db.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kp-backup-'));
const addSong = (db, n) => db.insertSong({ source: 'local', path: `C:/karaoke/musica-${n}.mp3`, title: `Música ${n}`, artist: 'Teste', format: 'mp3' });

test('cópia automática uma vez por dia e cópias manuais', () => {
  const dir = tmp();
  const db = openDb(dir);
  addSong(db, 1);
  const b = createBackups(db.raw, dir);
  assert.ok(b.daily(), 'primeira cópia do dia');
  assert.equal(b.daily(), null, 'segunda chamada no mesmo dia não copia de novo');
  b.now();
  const list = b.list();
  assert.deepEqual(list.map((x) => x.kind).sort(), ['auto', 'manual']);
  assert.ok(list.every((x) => x.size > 0 && x.at > 0));
  db.close();
});

test('guarda só as 7 cópias automáticas mais recentes', () => {
  const dir = tmp();
  const db = openDb(dir);
  const b = createBackups(db.raw, dir);
  b.now();
  const src = path.join(b.dir, b.list()[0].name);
  for (let d = 1; d <= 9; d++) fs.copyFileSync(src, path.join(b.dir, `2026-01-${String(d).padStart(2, '0')}_10-00-00-auto.sqlite`));
  b.daily(); // a de hoje entra e as mais antigas saem
  const autos = b.list().filter((x) => x.kind === 'auto');
  assert.equal(autos.length, 7);
  assert.ok(!autos.some((x) => x.name.startsWith('2026-01-01') || x.name.startsWith('2026-01-02') || x.name.startsWith('2026-01-03')));
  db.close();
});

test('restaurar volta o banco ao estado da cópia na próxima abertura e guarda o banco anterior', () => {
  const dir = tmp();
  let db = openDb(dir);
  addSong(db, 1);
  const b = createBackups(db.raw, dir);
  const name = b.now(); // cópia com 1 música
  addSong(db, 2);
  addSong(db, 3);
  b.restore(name);
  assert.equal(b.pendingRestore(), true);
  assert.equal(db.allSongs().length, 3, 'o banco aberto não muda até reabrir');
  db.close();

  assert.equal(applyPendingRestore(dir), true);
  db = openDb(dir);
  assert.deepEqual(db.allSongs().map((s) => s.title), ['Música 1']);
  const kinds = createBackups(db.raw, dir).list().map((x) => x.kind);
  assert.ok(kinds.includes('antes-de-restaurar'), 'o banco com 3 músicas ficou guardado');
  assert.equal(fs.existsSync(path.join(dir, `${DB_FILE}.restore`)), false);
  db.close();
});

test('recusa nomes inválidos e arquivos que não são backup', () => {
  const dir = tmp();
  const db = openDb(dir);
  const b = createBackups(db.raw, dir);
  assert.throws(() => b.restore('../karaoke-pro.sqlite'), /não encontrado/);
  fs.mkdirSync(b.dir, { recursive: true });
  const fake = '2026-01-01_10-00-00-manual.sqlite';
  fs.writeFileSync(path.join(b.dir, fake), 'isto não é um banco');
  assert.throws(() => b.restore(fake));
  assert.equal(b.pendingRestore(), false);
  db.close();
});
