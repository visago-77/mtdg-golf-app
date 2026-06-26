const { Client } = require('@replit/object-storage');

const client = new Client();
const DB_KEY = 'db.json';

const DEFAULT_DATA = { players: [], teams: [], undoRequests: [] };

async function readDB() {
  try {
    const { ok, value } = await client.downloadAsText(DB_KEY);
    if (!ok || !value) return { ...DEFAULT_DATA };
    return JSON.parse(value);
  } catch {
    return { ...DEFAULT_DATA };
  }
}

async function writeDB(data) {
  await client.uploadFromText(DB_KEY, JSON.stringify(data, null, 2));
}

async function getPlayers() {
  const db = await readDB();
  return db.players || [];
}

async function savePlayers(players) {
  const db = await readDB();
  db.players = players;
  await writeDB(db);
}

async function getTeams() {
  const db = await readDB();
  return db.teams || [];
}

async function saveTeams(teams) {
  const db = await readDB();
  db.teams = teams;
  await writeDB(db);
}

async function getUndoRequests() {
  const db = await readDB();
  return db.undoRequests || [];
}

async function saveUndoRequests(requests) {
  const db = await readDB();
  db.undoRequests = requests;
  await writeDB(db);
}

module.exports = {
  readDB, writeDB,
  getPlayers, savePlayers,
  getTeams, saveTeams,
  getUndoRequests, saveUndoRequests
};