const { Client } = require('@replit/object-storage');

const DB_KEY = 'db.json';
const DEFAULT_DATA = { players: [], teams: [], undoRequests: [] };

let client = null;
function getClient() {
  if (!client) client = new Client();
  return client;
}

async function readDB() {
  try {
    const { ok, value } = await getClient().downloadAsText(DB_KEY);
    if (!ok || !value) return { ...DEFAULT_DATA };
    return JSON.parse(value);
  } catch {
    return { ...DEFAULT_DATA };
  }
}

async function writeDB(data) {
  try {
    await getClient().uploadFromText(DB_KEY, JSON.stringify(data, null, 2));
  } catch (err) {
    console.error('writeDB error:', err.message);
  }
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