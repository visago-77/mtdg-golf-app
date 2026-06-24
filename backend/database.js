const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, 'db.json');

// Initialize database with default schema if it doesn't exist
function initDB() {
  if (!fs.existsSync(DB_PATH)) {
    const defaultData = {
      players: [],
      teams: [],
      undoRequests: []
    };
    fs.writeFileSync(DB_PATH, JSON.stringify(defaultData, null, 2), 'utf8');
  }
}

// Read database contents
function readDB() {
  initDB();
  try {
    const rawData = fs.readFileSync(DB_PATH, 'utf8');
    return JSON.parse(rawData);
  } catch (error) {
    console.error('Error reading database file, returning default schema:', error);
    return { players: [], teams: [], undoRequests: [] };
  }
}

// Write database contents
function writeDB(data) {
  try {
    fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2), 'utf8');
    return true;
  } catch (error) {
    console.error('Error writing to database file:', error);
    return false;
  }
}

// Helpers for players
function getPlayers() {
  const db = readDB();
  return db.players || [];
}

function savePlayers(players) {
  const db = readDB();
  db.players = players;
  writeDB(db);
}

// Helpers for teams
function getTeams() {
  const db = readDB();
  return db.teams || [];
}

function saveTeams(teams) {
  const db = readDB();
  db.teams = teams;
  writeDB(db);
}

// Helpers for undo requests
function getUndoRequests() {
  const db = readDB();
  return db.undoRequests || [];
}

function saveUndoRequests(requests) {
  const db = readDB();
  db.undoRequests = requests;
  writeDB(db);
}

module.exports = {
  readDB,
  writeDB,
  getPlayers,
  savePlayers,
  getTeams,
  saveTeams,
  getUndoRequests,
  saveUndoRequests
};
