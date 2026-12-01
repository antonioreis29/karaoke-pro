// Backup do banco: uma cópia automática por dia (as últimas 7 ficam guardadas), cópias manuais e restauração.
// A cópia usa VACUUM INTO, que grava um retrato consistente do banco mesmo com o app em uso.
// Restaurar não troca o arquivo com o banco aberto: a cópia escolhida fica marcada e entra na próxima abertura.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const DB_FILE = 'karaoke-pro.sqlite';
const KEEP = { auto: 7, manual: 10, 'antes-de-restaurar': 3 };
const NAME = /^(\d{4}-\d{2}-\d{2})_(\d{2})-(\d{2})-(\d{2})-(auto|manual|antes-de-restaurar)\.sqlite$/;

const pad = (n) => String(n).padStart(2, '0');
const stamp = (d = new Date()) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
const sqlString = (s) => `'${String(s).replace(/'/g, "''")}'`;
const backupDir = (dataDir) => path.join(dataDir, 'backups');

function writeCopy(db, dir, kind) {
  fs.mkdirSync(dir, { recursive: true });
  let file = path.join(dir, `${stamp()}-${kind}.sqlite`);
  for (let i = 1; fs.existsSync(file); i++) file = path.join(dir, `${stamp(new Date(Date.now() + i * 1000))}-${kind}.sqlite`);
  db.exec(`VACUUM INTO ${sqlString(file)}`);
  return path.basename(file);
}

function listIn(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .map((name) => ({ name, m: NAME.exec(name) }))
    .filter((x) => x.m)
    .map(({ name, m }) => ({
      name,
      kind: m[5],
      at: new Date(`${m[1]}T${m[2]}:${m[3]}:${m[4]}`).getTime(),
      size: fs.statSync(path.join(dir, name)).size,
    }))
    .sort((a, b) => b.at - a.at);
}

/** Confere se o arquivo é um banco do Karaoke Pro em bom estado. */
function validate(file) {
  let db;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    if (db.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok') throw new Error('o arquivo está danificado');
    const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name));
    for (const t of ['songs', 'requests', 'settings']) if (!tables.has(t)) throw new Error('não é um backup do Karaoke Pro');
  } finally {
    db?.close();
  }
}

/**
 * Antes de abrir o banco: se uma restauração foi pedida, guarda uma cópia do banco atual
 * ("antes-de-restaurar") e coloca a cópia escolhida no lugar.
 */
export function applyPendingRestore(dataDir) {
  const file = path.join(dataDir, DB_FILE);
  const pending = `${file}.restore`;
  if (!fs.existsSync(pending)) return false;
  try {
    validate(pending);
  } catch {
    fs.rmSync(pending, { force: true }); // cópia ruim: o banco atual continua
    return false;
  }
  if (fs.existsSync(file)) {
    const current = new DatabaseSync(file);
    try {
      writeCopy(current, backupDir(dataDir), 'antes-de-restaurar');
    } finally {
      current.close();
    }
  }
  // o diário (-wal) e o índice (-shm) pertencem ao banco antigo: aplicados à cópia, a estragariam
  for (const ext of ['-wal', '-shm']) fs.rmSync(file + ext, { force: true });
  fs.renameSync(pending, file);
  return true;
}

export function createBackups(db, dataDir) {
  const dir = backupDir(dataDir);

  function prune() {
    const all = listIn(dir);
    for (const [kind, keep] of Object.entries(KEEP)) {
      all.filter((b) => b.kind === kind).slice(keep).forEach((b) => fs.rmSync(path.join(dir, b.name), { force: true }));
    }
  }

  return {
    dir,
    list: () => listIn(dir),

    /** Cópia feita pelo operador. */
    now() {
      const name = writeCopy(db, dir, 'manual');
      prune();
      return name;
    },

    /** Uma cópia automática por dia: feita ao abrir o app e conferida de tempos em tempos (o app pode virar a noite aberto). */
    daily() {
      const today = stamp().slice(0, 10);
      if (listIn(dir).some((b) => b.kind === 'auto' && b.name.startsWith(today))) return null;
      const name = writeCopy(db, dir, 'auto');
      prune();
      return name;
    },

    /** Marca uma cópia para entrar no lugar do banco na próxima vez que o app abrir. */
    restore(name) {
      if (!NAME.test(name || '') || !listIn(dir).some((b) => b.name === name)) throw new Error('Backup não encontrado');
      const src = path.join(dir, name);
      validate(src);
      fs.copyFileSync(src, path.join(dataDir, `${DB_FILE}.restore`));
    },

    pendingRestore: () => fs.existsSync(path.join(dataDir, `${DB_FILE}.restore`)),
  };
}
