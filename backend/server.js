const express = require('express');
const cors = require('cors');
const multer = require('multer');
const XLSX = require('xlsx');
const path = require('path');
const fs = require('fs');
const db = require('./database');

const app = express();
const PORT = 3001;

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
  if (!serviceStr) return '';
  const s = String(serviceStr).toLowerCase();
  if (s.includes('buggy')) return 'Buggy';
  return '';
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

    // Find header row (first row with a "nombre" or "name" like column)
    let headerRowIndex = 0;
    for (let i = 0; i < Math.min(10, sheetData.length); i++) {
      const rowStr = sheetData[i].join(' ').toLowerCase();
      if (
        rowStr.includes('nombre') ||
        rowStr.includes('pasajero') ||
        rowStr.includes('apellido') ||
        rowStr.includes('asistente')
      ) {
        headerRowIndex = i;
        break;
      }
    }

    const headers = sheetData[headerRowIndex].map((h) =>
      String(h).toLowerCase().trim()
    );

    // Detect column indices — try to find passenger 1 and passenger 2 columns
    const findCol = (...keywords) =>
      headers.findIndex((h) => keywords.some((kw) => h.includes(kw)));

    // Passenger 1
    const p1NameIdx = findCol('pasajero 1', 'nombre pasajero 1', 'nombre 1', 'p1 nombre');
    const p1RoleIdx = findCol('rol pasajero 1', 'inscripcion pasajero 1', 'tipo pasajero 1', 'modalidad pasajero 1');
    const p1ServicesIdx = findCol('servicios pasajero 1', 'golf pasajero 1', 'servicio pasajero 1');

    // Passenger 2
    const p2NameIdx = findCol('pasajero 2', 'nombre pasajero 2', 'nombre 2', 'p2 nombre');
    const p2RoleIdx = findCol('rol pasajero 2', 'inscripcion pasajero 2', 'tipo pasajero 2', 'modalidad pasajero 2');
    const p2ServicesIdx = findCol('servicios pasajero 2', 'golf pasajero 2', 'servicio pasajero 2');

    // Fallback: single-column name/role/services layout
    const singleNameIdx = p1NameIdx === -1 ? findCol('nombre', 'nombre completo', 'asistente', 'apellido') : -1;
    const singleRoleIdx = p1RoleIdx === -1 ? findCol('rol', 'tipo', 'modalidad', 'inscripcion') : -1;
    const singleServicesIdx = p1ServicesIdx === -1 ? findCol('servicio', 'golf') : -1;

    const parsedAttendees = [];

    for (let r = headerRowIndex + 1; r < sheetData.length; r++) {
      const row = sheetData[r];

      if (p1NameIdx !== -1) {
        // Two-passenger format
        const p1Name = String(row[p1NameIdx] || '').trim();
        if (p1Name) {
          parsedAttendees.push({
            name: p1Name,
            role: parseRole(p1RoleIdx !== -1 ? row[p1RoleIdx] : 'jugador'),
            golfServices: parseGolfServices(p1ServicesIdx !== -1 ? row[p1ServicesIdx] : '')
          });
        }

        if (p2NameIdx !== -1) {
          const p2Name = String(row[p2NameIdx] || '').trim();
          if (p2Name) {
            const p2Role =
              p2RoleIdx !== -1
                ? row[p2RoleIdx]
                : p1RoleIdx !== -1
                ? row[p1RoleIdx]
                : 'acompañante';
            parsedAttendees.push({
              name: p2Name,
              role: parseRole(p2Role),
              golfServices: parseGolfServices(p2ServicesIdx !== -1 ? row[p2ServicesIdx] : '')
            });
          }
        }
      } else if (singleNameIdx !== -1) {
        // Single-passenger format
        const name = String(row[singleNameIdx] || '').trim();
        if (name) {
          parsedAttendees.push({
            name,
            role: parseRole(singleRoleIdx !== -1 ? row[singleRoleIdx] : ''),
            golfServices: parseGolfServices(singleServicesIdx !== -1 ? row[singleServicesIdx] : '')
          });
        }
      }
    }

    // Deduplicate parsed list by normalized name
    const uniqueParsed = [];
    const seenNames = new Set();
    for (const att of parsedAttendees) {
      const norm = normalizeString(att.name);
      if (norm && !seenNames.has(norm)) {
        seenNames.add(norm);
        uniqueParsed.push(att);
      }
    }

    if (uniqueParsed.length === 0) {
      fs.unlinkSync(filePath);
      return res.status(400).json({
        error:
          'No se encontraron asistentes en el archivo. Verifica que el formato del Excel sea correcto y que contenga columnas de nombre.'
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

    for (const att of uniqueParsed) {
      const normName = normalizeString(att.name);
      const existing = existingPlayers.find(
        (p) => normalizeString(p.name) === normName
      );

      if (existing) {
        existing.name = att.name;
        existing.role = att.role;
        existing.golfServices = att.golfServices;
        existing.isRegistered = true;
        existing.tempTouched = true;
      } else {
        existingPlayers.push({
          id: generateId('player'),
          name: att.name,
          role: att.role,
          golfServices: att.golfServices,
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
      message: `Importación completada. ${uniqueParsed.length} asistente(s) procesado(s).`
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
  rows.push(['Equipo', 'Integrante', 'Tipo', 'Servicios Golf', 'Estado']);

  teams.forEach((team, idx) => {
    const members = team.memberIds
      .map((id) => players.find((p) => p.id === id))
      .filter(Boolean);

    members.forEach((member) => {
      rows.push([
        `Equipo ${idx + 1}`,
        member.name,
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
    rows.push(['Jugadores sin equipo', '', '', '', '']);
    unassigned.forEach((p) => {
      rows.push(['', p.name, 'Jugador', p.golfServices || 'Ninguno', 'Activo']);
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

// ── Start server ────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`Backend running on port ${PORT}`);
});
