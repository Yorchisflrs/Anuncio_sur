import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createHash, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { DatabaseSync, backup } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { defaultConfig } from '../backend/src/config.mjs';
const digest = buffer => createHash('sha256').update(buffer).digest('hex');
async function entries(directory) {
  const result = [];
  for (const d of await fs.readdir(directory, { withFileTypes: true })) {
    if (d.isSymbolicLink()) throw new Error('No se incluyen enlaces simbólicos en un respaldo.');
    const full = path.join(directory, d.name);
    if (d.isDirectory()) result.push(...await entries(full)); else if (d.isFile()) result.push(full);
  }
  return result;
}
async function copyIfExists(from, to) { if (await fs.stat(from).catch(() => null)) await fs.cp(from, to, { recursive: true, dereference: false, filter: async p => !(await fs.lstat(p)).isSymbolicLink() }); }
function command(command, args, env, input = null) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    const output = []; child.stdout.on('data', b => output.push(b)); child.stderr.on('data', () => {});
    child.on('error', () => reject(new Error('No se pudo ejecutar la herramienta de respaldo. Revisa MYSQLDUMP_PATH o MYSQL_PATH.')));
    child.on('close', code => code === 0 ? resolve(Buffer.concat(output)) : reject(new Error('La herramienta de base de datos no completó el respaldo o la restauración.')));
    child.stdin.end(input);
  });
}
export async function createBackup(config, destination) {
  const target = path.resolve(destination);
  for (const folder of [config.uploadDir, config.privateUploadDir].filter(Boolean)) {
    const relative = path.relative(path.resolve(folder), target);
    if (!relative || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative))) throw new Error('Guarda los respaldos fuera de las carpetas públicas y privadas de archivos.');
  }
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.mkdir(target, { recursive: false });
  if (config.databaseClient === 'mysql') {
    const sql = await command(process.env.MYSQLDUMP_PATH || 'mysqldump', ['--single-transaction', '--skip-lock-tables', '--no-tablespaces', '--default-character-set=utf8mb4', '-h', config.dbHost, '-P', String(config.dbPort), '-u', config.dbUser, config.dbName], { ...process.env, MYSQL_PWD: config.dbPassword });
    await fs.writeFile(path.join(target, 'database.sql'), sql, { mode: 0o600 });
  } else {
    const db = new DatabaseSync(config.databasePath, { readOnly: true });
    try { await backup(db, path.join(target, 'database.sqlite')); } finally { db.close(); }
  }
  await copyIfExists(config.uploadDir, path.join(target, 'uploads'));
  if (config.privateUploadDir && path.resolve(config.privateUploadDir) !== path.resolve(config.uploadDir, '.privado')) await copyIfExists(config.privateUploadDir, path.join(target, 'private'));
  const files = {};
  for (const file of await entries(target)) files[path.relative(target, file).split(path.sep).join('/')] = digest(await fs.readFile(file));
  await fs.writeFile(path.join(target, 'manifest.json'), JSON.stringify({ version: 1, creado: new Date().toISOString(), database: config.databaseClient, files }, null, 2), { mode: 0o600 });
  return { directory: target, files: Object.keys(files).length };
}
export async function verifyBackup(directory, { mysqlRestore = false, config = defaultConfig } = {}) {
  const source = path.resolve(directory), manifest = JSON.parse(await fs.readFile(path.join(source, 'manifest.json')));
  if (manifest.version !== 1 || !Object.keys(manifest.files || {}).length) throw new Error('Manifiesto no válido.');
  for (const [relative, hash] of Object.entries(manifest.files)) {
    const file = path.resolve(source, relative);
    if (!file.startsWith(source + path.sep) || digest(await fs.readFile(file)) !== hash) throw new Error('Falló la integridad de un archivo.');
  }
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'avisosur-restore-check-'));
  try {
    await fs.cp(source, path.join(temporary, 'restored'), { recursive: true });
    for (const [relative, hash] of Object.entries(manifest.files)) if (digest(await fs.readFile(path.join(temporary, 'restored', relative))) !== hash) throw new Error('El archivo restaurado difiere.');
    let restored = false;
    if (manifest.database === 'sqlite') {
      const db = new DatabaseSync(path.join(temporary, 'restored', 'database.sqlite'));
      try { if (db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') throw new Error('Base restaurada inválida.'); db.prepare('SELECT COUNT(*) FROM anuncios').get(); restored = true; } finally { db.close(); }
    } else if (mysqlRestore) {
      const mysql = (await import('mysql2/promise')).default;
      const connection = await mysql.createConnection({ host: config.dbHost, port: config.dbPort, user: config.dbUser, password: config.dbPassword });
      const testDb = 'avisosur_restore_check_' + randomUUID().replaceAll('-', '');
      try {
        if (!/^avisosur_restore_check_[a-f0-9]+$/.test(testDb)) throw new Error('Nombre temporal no válido.');
        await connection.query('CREATE DATABASE `' + testDb + '` CHARACTER SET utf8mb4');
        await command(process.env.MYSQL_PATH || 'mysql', ['-h', config.dbHost, '-P', String(config.dbPort), '-u', config.dbUser, testDb], { ...process.env, MYSQL_PWD: config.dbPassword }, await fs.readFile(path.join(source, 'database.sql')));
        await connection.query('SELECT COUNT(*) FROM `' + testDb + '`.anuncios'); restored = true;
      } finally { await connection.query('DROP DATABASE IF EXISTS `' + testDb + '`'); await connection.end(); }
    }
    return { files: Object.keys(manifest.files).length, integrity: true, databaseRestore: restored, database: manifest.database };
  } finally {
    if (!temporary.startsWith(path.join(os.tmpdir(), 'avisosur-restore-check-'))) throw new Error('Ruta temporal inesperada.');
    await fs.rm(temporary, { recursive: true, force: true });
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const verify = process.argv[2] === '--verify';
    const result = verify ? await verifyBackup(process.argv[3], { mysqlRestore: process.argv.includes('--mysql-restore-test') }) : await createBackup(defaultConfig, process.argv[2] || path.resolve('backups', 'avisosur-' + Date.now()));
    console.log(JSON.stringify(result, null, 2));
  } catch (err) { console.error('Respaldo:', err.message); process.exitCode = 1; }
}
