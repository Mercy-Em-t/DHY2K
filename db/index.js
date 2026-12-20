import { DatabaseSync } from 'node:sqlite';
import { runMigrations } from './migrate.js';
import { seedDatabase } from './seed.js';

export function openDatabase(filename = ':memory:') {
  const db = new DatabaseSync(filename);
  db.exec('PRAGMA foreign_keys = ON;');
  return db;
}

export function bootstrapDatabase(filename = ':memory:') {
  const db = openDatabase(filename);
  runMigrations(db);
  seedDatabase(db);
  return db;
}

export { runMigrations, seedDatabase };
