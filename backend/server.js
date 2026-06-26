const express = require('express');
const cors = require('cors');
const multer = require('multer');
const XLSX = require('xlsx');
const path = require('path');
const fs = require('fs');
const db = require('./database');

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

const upload = multer({ dest: path.join(__dirname, 'uploads') });

// ── Healthcheck ─────────────────────────────────────────────────────────────
app.get('/health', (req, res) => res.status(200).json({ ok: true }));
app.get('/', (req, res) => res.status(200).json({ ok: true }));

// ── Helpers ────────────────────────────────────────────────────────────────

const normalizeString = (str) => {
  if (!str) return '';
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
};

const parseRole = (roleStr) => {
  if (!roleStr) return 'acompañante';
  const s = String(roleStr).toLowerCase();
  if (s.includes('acompañante') || s.includes('acompanante') || s.includes('no jugador') || s.includes('no jugadora')) {
    return 'acompañante';
  }
  if (s.includes('jugador') || s.includes('jugadora') || s.includes('golf')) {
    return 'jugador';
  }
  return 'acompañante';
};

const parseGolfServices = (serviceStr) => {
  if (!serviceStr) return 'Ninguno';
  const s = String(serviceStr).toLowerCase();
  if (s.includes('buggy')) {
    if (s.includes('espera') || s.includes('lista') || s.includes('wait')) return 'Buggy lista de espera';
    return 'Buggy';
  }
  if (s.includes('carro') || s.includes('coche') || s.includes('electric')) {
    if (s.includes('manual')) return 'Carro manual';
    return 'Carro eléctrico';
  }
  return 'Ninguno';
};

const generateId = (prefix) => `${prefix}_${Math.random().toString(36).slice(2, 11)}`;

// ── GET /api/players ────────────────────────────────────────────────────────
app.get('/api/players', async (req, res) => {
  const players = await db.getPlayers();
  const eligible = players.filter((p) => p.role === 'jugador' && p.isRegistered && !p.teamId);
  res.json(eligible);
});

// ── GET /api/all-attendees ──────────────────────────────────────────────────
app.get('/api/all-attendees', async (req, res) => {
  const players = await db.getPlayers();
  res.json(players);
});

// ── GET /api/teams ──────────────────────────────────────────────────────────
app.get('/api/teams', async (req, res) => {
  const teams = await db.getTeams();
  const players = await db.getPlayers();
  const enriched = teams.map((team) => {
    const members = team.memberIds.map((id) => players.find((p) => p.id === id)).filter(Boolean);
    return { ...team, members };
  });
  res.json(enriched);
});

// ── POST /api/teams ─────────────────────────────────────────────────────────
app.post('/api/teams', async (req, res) => {
  const { creatorId, memberIds = [] } = req.body;
  if (!creatorId) return res.status(400).json({ error: 'Se requiere el ID del creador del equipo.' });

  const players = await db.getPlayers();
  const creator = players.find((p) => p.id === creatorId);
  if (!creator) return res.status(404).json({ error: 'Jugador creador no encontrado.' });
  if (creator.teamId) return res.status(400).json({ error: `${creator.name} ya pertenece a un equipo.` });

  const allMemberIds = [creatorId, ...memberIds];
  if (allMemberIds.length > 4) return res.status(400).json({ error: 'Un equipo no puede tener más de 4 integrantes.' });

  for (const id of memberIds) {
    const player = players.find((p) => p.id === id);
    if (!player) return res.status(404).json({ error: `Jugador con ID ${id} no encontrado.` });
    if (player.teamId) return res.status(400).json({ error: `${player.name} ya pertenece a un equipo.` });
  }

  const teamId = generateId('team');
  const newTeam = { id: teamId, creatorName: creator.name, memberIds: allMemberIds, createdAt: new Date().toISOString() };

  const updatedPlayers = players.map((p) => allMemberIds.includes(p.id) ? { ...p, teamId } : p);
  await db.savePlayers(updatedPlayers);

  const teams = await db.getTeams();
  teams.push(newTeam);
  await db.saveTeams(teams);

  res.status(201).json({ message: 'Equipo registrado con éxito.', team: newTeam });
});

// ── GET /api/undo-requests ──────────────────────────────────────────────────
app.get('/api/undo-requests', async (req, res) => {
  const requests = await db.getUndoRequests();
  res.json(requests);
});

// ── POST /api/undo-requests ─────────────────────────────────────────────────
app.post('/api/undo-requests', async (req, res) => {
  const { teamId, requesterName, reason } = req.body;
  if (!teamId || !requesterName || !reason) return res.status(400).json({ error: 'Todos los campos son requeridos.' });

  const teams = await db.getTeams();
  const team = teams.find((t) => t.id === teamId);
  if (!team) return res.status(404).json({ error: 'Equipo no encontrado.' });

  const requests = await db.getUndoRequests();
  const existing = requests.find((r) => r.teamId === teamId);
  if (existing) return res.status(400).json({ error: 'Ya existe una solicitud pendiente para este equipo.' });

  const newRequest = {
    id: generateId('req'),
    teamId,
    teamName: `Equipo de ${team.creatorName}`,
    requesterName,
    reason,
    createdAt: new Date().toISOString()
  };

  requests.push(newRequest);
  await db.saveUndoRequests(requests);
  res.status(201).json({ message: 'Solicitud enviada correctamente. Un administrador la revisará.' });
});

// ── POST /api/teams/:id/dissolve ────────────────────────────────────────────
app.post('/api/teams/:id/dissolve', async (req, res) => {
  const { id } = req.params;

  let teams = await db.getTeams();
  const team = teams.find((t) => t.id === id);
  if (!team) return res.status(404).json({ error: 'Equipo no encontrado.' });

  let players = await db.getPlayers();
  const memberIds = team.memberIds;
  const activeMembers = players.filter((p) => memberIds.includes(p.id) && p.isRegistered !== false);
  const deregisteredIds = players.filter((p) => memberIds.includes(p.id) && p.isRegistered === false).map((p) => p.id);

  players = players.map((p) => activeMembers.some((m) => m.id === p.id) ? { ...p, teamId: null } : p);
  players = players.filter((p) => !deregisteredIds.includes(p.id));
  teams = teams.filter((t) => t.id !== id);

  let requests = await db.getUndoRequests();
  requests = requests.filter((r) => r.teamId !== id);

  await db.savePlayers(players);
  await db.saveTeams(teams);
  await db.saveUndoRequests(requests);

  res.json({ message: 'Equipo disuelto correctamente.' });
});

// ── POST /api/upload ────────────────────────────────────────────────────────
app.post('/api/upload', upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No se recibió ningún archivo.' });

  const flush = req.body.flush === 'true';
  const filePath = req.file.path;

  try {
    const workbook = XLSX.readFile(filePath);
    const sheetName = workbook.SheetNames[0];
    const sheet = workbook.Sheets[sheetName];
    const sheetData = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });

    if (sheetData.length < 2) {
      fs.unlinkSync(filePath);
      return res.status(400).json({ error: 'El archivo no contiene datos suficientes.' });
    }

    let headerRowIndex = -1;
    for (let i = 0; i < Math.min(15, sheetData.length); i++) {
      const rowStr = sheetData[i].join(' ').toLowerCase();
      if (rowStr.includes('nombre') || rowStr.includes('tipo reserva') || rowStr.includes('inscripcion')) {
        headerRowIndex = i;
        break;
      }
    }

    if (headerRowIndex === -1) {
      fs.unlinkSync(filePath);
      return res.status(400).json({ error: 'No se encontró la fila de cabeceras.' });
    }

    const rawHeaders = sheetData[headerRowIndex];
    const headers = rawHeaders.map((h) => String(h).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim());

    const findAll = (keyword) => {
      const indices = [];
      for (let i = 0; i < headers.length; i++) { if (headers[i].includes(keyword)) indices.push(i); }
      return indices;
    };

    const nameCols    = findAll('nombre y apellidos');
    const roleCols    = findAll('tipo de inscripcion');
    const golfCols    = findAll('servicios extra golf');
    const licenseCols = findAll('licencia');

    if (nameCols.length === 0) {
      fs.unlinkSync(filePath);
      return res.status(400).json({ error: 'No se encontró la columna "Nombre y apellidos".' });
    }

    const parsedPlayers = [];
    for (let r = headerRowIndex + 1; r < sheetData.length; r++) {
      const row = sheetData[r];
      if (!row || row.length === 0) continue;
      if (!row.some((c) => String(c).trim() !== '')) continue;

      const numPassengers = Math.min(2, nameCols.length);
      for (let p = 0; p < numPassengers; p++) {
        const nameIdx = nameCols[p];
        const roleIdx = roleCols.length > p ? roleCols[p] : -1;
        const golfIdx = golfCols.length > p ? golfCols[p] : -1;
        const name = String(row[nameIdx] || '').trim();
        if (!name) continue;
        const role = parseRole(roleIdx !== -1 ? row[roleIdx] : 'jugador');
        if (role !== 'jugador') continue;
        const golfServices = parseGolfServices(golfIdx !== -1 ? row[golfIdx] : '');
        const licenseNumber = licenseCols.length > p ? String(row[licenseCols[p]] || '').trim() : '';
        parsedPlayers.push({ name, golfServices, licenseNumber });
      }
    }

    const uniquePlayers = [];
    const seenNames = new Set();
    for (const p of parsedPlayers) {
      const norm = normalizeString(p.name);
      if (norm && !seenNames.has(norm)) { seenNames.add(norm); uniquePlayers.push(p); }
    }

    if (uniquePlayers.length === 0) {
      fs.unlinkSync(filePath);
      return res.status(400).json({ error: 'No se encontraron jugadores en el archivo.' });
    }

    let existingPlayers = flush ? [] : await db.getPlayers();
    if (flush) { await db.saveTeams([]); await db.saveUndoRequests([]); }

    existingPlayers.forEach((p) => (p.tempTouched = false));

    for (const player of uniquePlayers) {
      const normName = normalizeString(player.name);
      const existing = existingPlayers.find((p) => normalizeString(p.name) === normName)
  if (existing) {
        existing.golfServices = player.golfServices;
        existing.licenseNumber = player.licenseNumber;
        existing.isRegistered = true;
        existing.tempTouched = true;
      } else {
        existingPlayers.push({
          id: generateId('player'),
          name: player.name,
          golfServices: player.golfServices,
          licenseNumber: player.licenseNumber,
          isRegistered: true,
          teamId: null,
          tempTouched: true,
        });
      }
    }

    if (!flush) {
      existingPlayers = existingPlayers.filter((p) => p.tempTouched || p.teamId);
    }
    existingPlayers.forEach((p) => delete p.tempTouched);

    await db.savePlayers(existingPlayers);
    fs.unlinkSync(filePath);
    res.json({ message: `${uniquePlayers.length} jugadores procesados.`, count: uniquePlayers.length });
  } catch (err) {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    res.status(500).json({ error: 'Error procesando el archivo.', details: err.message });
  }
});

app.listen(PORT, () => console.log(`Server running on port ${PORT}`));