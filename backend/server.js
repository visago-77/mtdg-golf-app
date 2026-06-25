const express = require('express');
const cors = require('cors');
const multer = require('multer');
const XLSX = require('xlsx');
const path = require('path');
const fs = require('fs');
const db = require('./database');

const app = express();
const PORT = 5000;

app.use(cors());
app.use(express.json());

const upload = multer({ dest: path.join(__dirname, 'uploads') });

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
  if (
    s.includes('acompañante') ||
    s.includes('acompanante') ||
    s.includes('no jugador') ||
    s.includes('no jugadora')
  ) {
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
    if (s.includes('espera') || s.includes('lista') || s.includes('wait')) {
      return 'Buggy lista de espera';
    }
    return 'Buggy';
  }
  if (s.includes('carro') || s.includes('coche') || s.includes('electric')) {
    if (s.includes('manual')) return 'Carro manual';
    return 'Carro eléctrico';
  }
  return 'Ninguno';
};

const generateId = (prefix) =>
  `${prefix}_${Math.random().toString(36).slice(2, 11)}`;

// ── GET /api/players ────────────────────────────────────────────────────────
// Returns players eligible to join a team (jugador, active, no team yet)
app.get('/api/players', (req, res) => {
  const players = db.getPlayers();
  const eligible = players.filter(
    (p) => p.role === 'jugador' && p.isRegistered && !p.teamId
  );
  res.json(eligible);
});

// ── GET /api/all-attendees ──────────────────────────────────────────────────
app.get('/api/all-attendees', (req, res) => {
  const players = db.getPlayers();
  res.json(players);
});

// ── GET /api/teams ──────────────────────────────────────────────────────────
// Returns teams enriched with full member objects
app.get('/api/teams', (req, res) => {
  const teams = db.getTeams();
  const players = db.getPlayers();

  const enriched = teams.map((team) => {
    const members = team.memberIds
      .map((id) => players.find((p) => p.id === id))
      .filter(Boolean);
    return { ...team, members };
  });

  res.json(enriched);
});

// ── POST /api/teams ─────────────────────────────────────────────────────────
app.post('/api/teams', (req, res) => {
  const { creatorId, memberIds = [] } = req.body;

  if (!creatorId) {
    return res.status(400).json({ error: 'Se requiere el ID del creador del equipo.' });
  }

  const players = db.getPlayers();
  const creator = players.find((p) => p.id === creatorId);

  if (!creator) {
    return res.status(404).json({ error: 'Jugador creador no encontrado.' });
  }
  if (creator.teamId) {
    return res.status(400).json({ error: `${creator.name} ya pertenece a un equipo.` });
  }

  const allMemberIds = [creatorId, ...memberIds];

  if (allMemberIds.length > 4) {
    return res.status(400).json({ error: 'Un equipo no puede tener más de 4 integrantes.' });
  }

  // Validate all members
  for (const id of memberIds) {
    const player = players.find((p) => p.id === id);
    if (!player) {
      return res.status(404).json({ error: `Jugador con ID ${id} no encontrado.` });
    }
    if (player.teamId) {
      return res.status(400).json({ error: `${player.name} ya pertenece a un equipo.` });
    }
  }

  const teamId = generateId('team');
  const newTeam = {
    id: teamId,
    creatorName: creator.name,
    memberIds: allMemberIds,
    createdAt: new Date().toISOString()
  };

  // Assign teamId to all members
  const updatedPlayers = players.map((p) => {
    if (allMemberIds.includes(p.id)) {
      return { ...p, teamId };
    }
    return p;
  });

  db.savePlayers(updatedPlayers);

  const teams = db.getTeams();
  teams.push(newTeam);
  db.saveTeams(teams);

  res.status(201).json({ message: 'Equipo registrado con éxito.', team: newTeam });
});

// ── GET /api/undo-requests ──────────────────────────────────────────────────
app.get('/api/undo-requests', (req, res) => {
  const requests = db.getUndoRequests();
  res.json(requests);
});

// ── POST /api/undo-requests ─────────────────────────────────────────────────
app.post('/api/undo-requests', (req, res) => {
  const { teamId, requesterName, reason } = req.body;

  if (!teamId || !requesterName || !reason) {
    return res.status(400).json({ error: 'Todos los campos son requeridos.' });
  }

  const teams = db.getTeams();
  const team = teams.find((t) => t.id === teamId);
  if (!team) {
    return res.status(404).json({ error: 'Equipo no encontrado.' });
  }

  const requests = db.getUndoRequests();

  // Prevent duplicate pending requests for the same team
  const existing = requests.find((r) => r.teamId === teamId);
  if (existing) {
    return res.status(400).json({ error: 'Ya existe una solicitud pendiente para este equipo.' });
  }

  const newRequest = {
    id: generateId('req'),
    teamId,
    teamName: `Equipo de ${team.creatorName}`,
    requesterName,
    reason,
    createdAt: new Date().toISOString()
  };

  requests.push(newRequest);
  db.saveUndoRequests(requests);

  res.status(201).json({ message: 'Solicitud enviada correctamente. Un administrador la revisará.' });
});

// ── POST /api/teams/:id/dissolve ────────────────────────────────────────────
app.post('/api/teams/:id/dissolve', (req, res) => {
  const { id } = req.params;

  let teams = db.getTeams();
  const team = teams.find((t) => t.id === id);
  if (!team) {
    return res.status(404).json({ error: 'Equipo no encontrado.' });
  }

  let players = db.getPlayers();

  // For each member: if active (isRegistered), free them; if de-registered, remove them
  const memberIds = team.memberIds;
  const activeMembers = players.filter(
    (p) => memberIds.includes(p.id) && p.isRegistered !== false
  );
  const deregisteredIds = players
    .filter((p) => memberIds.includes(p.id) && p.isRegistered === false)
    .map((p) => p.id);

  // Free active members (clear teamId)
  players = players.map((p) => {
    if (activeMembers.some((m) => m.id === p.id)) {
      return { ...p, teamId: null };
    }
    return p;
  });

  // Remove de-registered members
  players = players.filter((p) => !deregisteredIds.includes(p.id));

  // Remove the team
  teams = teams.filter((t) => t.id !== id);

  // Remove any pending undo requests for this team
  let requests = db.getUndoRequests();
  requests = requests.filter((r) => r.teamId !== id);

  db.savePlayers(players);
  db.saveTeams(teams);
  db.saveUndoRequests(requests);

  res.json({ message: 'Equipo disuelto correctamente.' });
});

// ── POST /api/upload ────────────────────────────────────────────────────────
app.post('/api/upload', upload.single('file'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No se recibió ningún archivo.' });
  }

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

    // ── Find the header row ──────────────────────────────────────────────────
    let headerRowIndex = -1;
    for (let i = 0; i < Math.min(15, sheetData.length); i++) {
      const rowStr = sheetData[i].join(' ').toLowerCase();
      if (
        rowStr.includes('nombre') ||
        rowStr.includes('tipo reserva') ||
        rowStr.includes('inscripcion')
      ) {
        headerRowIndex = i;
        break;
      }
    }

    if (headerRowIndex === -1) {
      fs.unlinkSync(filePath);
      return res.status(400).json({
        error:
          'No se encontró la fila de cabeceras. El Excel debe tener columnas como "Nombre y apellidos", "Tipo Reserva", "Tipo de inscripción", etc.'
      });
    }

    // ── Map columns by header name ───────────────────────────────────────────
    const rawHeaders = sheetData[headerRowIndex];
    const headers = rawHeaders.map((h) =>
      String(h).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim()
    );

    // Find ALL occurrences of each column name
    const findAll = (keyword) => {
      const indices = [];
      for (let i = 0; i < headers.length; i++) {
        if (headers[i].includes(keyword)) indices.push(i);
      }
      return indices;
    };

    const nameCols      = findAll('nombre y apellidos');      // e.g. [1, 12]
    const roleCols      = findAll('tipo de inscripcion');      // e.g. [8, 19]
    const golfCols      = findAll('servicios extra golf');     // e.g. [10, 21]
    const licenseCols   = findAll('numero licencia');          // e.g. [7, 18]
    const reservaCol    = headers.findIndex((h) => h.includes('tipo reserva'));

    // Need at least one "nombre y apellidos" column
    if (nameCols.length === 0) {
      fs.unlinkSync(filePath);
      return res.status(400).json({
        error:
          'No se encontró la columna "Nombre y apellidos". Verifica el formato del Excel.'
      });
    }

    // ── Parse rows ───────────────────────────────────────────────────────────
    const parsedPlayers = []; // only jugadores are stored

    for (let r = headerRowIndex + 1; r < sheetData.length; r++) {
      const row = sheetData[r];

      // Skip empty rows
      if (!row || row.length === 0) continue;
      const hasContent = row.some((c) => String(c).trim() !== '');
      if (!hasContent) continue;

      // Process each passenger block on this row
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

        parsedPlayers.push({
          name,
          golfServices,
          licenseNumber
        });
      }
    }

    // ── Deduplicate by normalised name ───────────────────────────────────────
    const uniquePlayers = [];
    const seenNames = new Set();
    for (const p of parsedPlayers) {
      const norm = normalizeString(p.name);
      if (norm && !seenNames.has(norm)) {
        seenNames.add(norm);
        uniquePlayers.push(p);
      }
    }

    if (uniquePlayers.length === 0) {
      fs.unlinkSync(filePath);
      return res.status(400).json({
        error:
          'No se encontraron jugadores en el archivo. Verifica que las columnas "Tipo de Inscripción" contienen la palabra "Jugador".'
      });
    }

    let existingPlayers = flush ? [] : db.getPlayers();
    let existingTeams = flush ? [] : db.getTeams();
    let existingRequests = flush ? [] : db.getUndoRequests();

    if (flush) {
      db.saveTeams([]);
      db.saveUndoRequests([]);
    }

    // Reset tempTouched flag
    existingPlayers.forEach((p) => (p.tempTouched = false));

    for (const player of uniquePlayers) {
      const normName = normalizeString(player.name);
      const existing = existingPlayers.find(
        (p) => normalizeString(p.name) === normName
      );

      if (existing) {
        existing.name = player.name;
        existing.role = 'jugador';
        existing.golfServices = player.golfServices;
        existing.licenseNumber = player.licenseNumber || existing.licenseNumber;
        existing.isRegistered = true;
        existing.tempTouched = true;
      } else {
        existingPlayers.push({
          id: generateId('player'),
          name: player.name,
          role: 'jugador',
          golfServices: player.golfServices,
          licenseNumber: player.licenseNumber || '',
          teamId: null,
          isRegistered: true,
          tempTouched: true
        });
      }
    }

    // Mark players not in the import as de-registered (only if not flushing)
    if (!flush) {
      existingPlayers.forEach((p) => {
        if (!p.tempTouched) {
          p.isRegistered = false;
        }
      });
    }

    // Clean up tempTouched flag
    existingPlayers.forEach((p) => delete p.tempTouched);

    db.savePlayers(existingPlayers);

    fs.unlinkSync(filePath);

    res.json({
      message: `Importación completada. ${uniquePlayers.length} jugador(es) procesado(s).`
    });
  } catch (err) {
    console.error('Error processing upload:', err);
    try { fs.unlinkSync(filePath); } catch (_) {}
    res.status(500).json({ error: 'Error al procesar el archivo. Verifica que sea un Excel o CSV válido.' });
  }
});

// ── GET /api/export ─────────────────────────────────────────────────────────
app.get('/api/export', (req, res) => {
  const teams = db.getTeams();
  const players = db.getPlayers();

  const rows = [];

  rows.push(['MTDG - Listado de equipos Scramble']);
  rows.push([]);
  rows.push(['Equipo', 'Integrante', 'Número Licencia', 'Tipo', 'Servicios Golf', 'Estado']);

  teams.forEach((team, idx) => {
    const members = team.memberIds
      .map((id) => players.find((p) => p.id === id))
      .filter(Boolean);

    members.forEach((member) => {
      rows.push([
        `Equipo ${idx + 1}`,
        member.name,
        member.licenseNumber || '',
        member.role === 'jugador' ? 'Jugador' : 'Acompañante',
        member.golfServices || 'Ninguno',
        member.isRegistered ? 'Activo' : 'Dado de Baja'
      ]);
    });

    rows.push([]);
  });

  // Players without a team
  const unassigned = players.filter(
    (p) => p.role === 'jugador' && p.isRegistered && !p.teamId
  );
  if (unassigned.length > 0) {
    rows.push(['Jugadores sin equipo', '', '', '', '', '']);
    unassigned.forEach((p) => {
      rows.push(['', p.name, p.licenseNumber || '', 'Jugador', p.golfServices || 'Ninguno', 'Activo']);
    });
  }

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, 'Equipos');

  const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

  res.setHeader(
    'Content-Disposition',
    'attachment; filename="MTDG_Equipos_Scramble.xlsx"'
  );
  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  res.send(buffer);
});

// ── Admin password verification ─────────────────────────────────────────────
app.post('/api/admin/verify', (req, res) => {
  const { password } = req.body;
  const expectedHash = 'eaa9b0f243ad66ad64403bb2ad3fc4c739c68e106ce4f8195dd204a6de5d9799'; // sha256('m3t4l1c4')
  const hash = require('crypto').createHash('sha256').update(password).digest('hex');
  if (hash === expectedHash) {
    res.json({ valid: true });
  } else {
    res.status(401).json({ valid: false, error: 'Contraseña incorrecta.' });
  }
});

// ── POST /api/players/manual ──────────────────────────────────────────────
app.post('/api/players/manual', (req, res) => {
  const { name, golfServices, licenseNumber } = req.body;
  if (!name || !name.trim()) {
    return res.status(400).json({ error: 'El nombre es obligatorio.' });
  }

  const players = db.getPlayers();
  const normalizedName = normalizeString(name);
  const existing = players.find((p) => normalizeString(p.name) === normalizedName);
  if (existing) {
    return res.status(400).json({ error: 'Ya existe un jugador con ese nombre.' });
  }

  const newPlayer = {
    id: generateId('player'),
    name: name.trim(),
    role: 'jugador',
    golfServices: golfServices || 'Ninguno',
    licenseNumber: licenseNumber ? String(licenseNumber).trim() : '',
    teamId: null,
    isRegistered: true
  };

  players.push(newPlayer);
  db.savePlayers(players);

  res.status(201).json({ message: 'Jugador añadido correctamente.', player: newPlayer });
});

// ── Serve built frontend static files ───────────────────────────────────────
app.use(express.static(path.join(__dirname, 'public')));

// ── SPA fallback: serve index.html for any non-API route ───────────────────
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// ── Start server ────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`Backend running on port ${PORT}`);
});
