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

    // ── Find the header row ──────────────────────────────────────────────────
    // Look for a row that contains recognisable column headings
    let headerRowIndex = -1;
    for (let i = 0; i < Math.min(15, sheetData.length); i++) {
      const rowStr = sheetData[i].join(' ').toLowerCase();
      if (
        rowStr.includes('nombre') ||
        rowStr.includes('tipo de reserva') ||
        rowStr.includes('inscripci')
      ) {
        headerRowIndex = i;
        break;
      }
    }

    if (headerRowIndex === -1) {
      fs.unlinkSync(filePath);
      return res.status(400).json({
        error:
          'No se encontró la fila de cabeceras. Asegúrate de que el Excel tiene columnas como "Nombre 1", "Apellidos 1", "Tipo de Inscripción 1", etc.'
      });
    }

    // ── Map columns by header name ───────────────────────────────────────────
    const headers = sheetData[headerRowIndex].map((h) =>
      String(h).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim()
    );

    const col = (keywords) =>
      headers.findIndex((h) => keywords.some((kw) => h.includes(kw)));

    // Booking type: "Tipo de Reserva"
    const colReserva   = col(['tipo de reserva', 'reserva', 'tipo reserva']);

    // Passenger 1
    const colNombre1   = col(['nombre 1', 'nombre1']);
    const colApellido1 = col(['apellidos 1', 'apellido 1', 'apellidos1', 'apellido1']);
    const colTipo1     = col(['tipo de inscripcion 1', 'inscripcion 1', 'tipo inscripcion 1', 'tipo 1']);
    const colGolf1     = col(['servicios extra de golf 1', 'servicios golf 1', 'servicios 1', 'golf 1']);

    // Passenger 2
    const colNombre2   = col(['nombre 2', 'nombre2']);
    const colApellido2 = col(['apellidos 2', 'apellido 2', 'apellidos2', 'apellido2']);
    const colTipo2     = col(['tipo de inscripcion 2', 'inscripcion 2', 'tipo inscripcion 2', 'tipo 2']);
    const colGolf2     = col(['servicios extra de golf 2', 'servicios golf 2', 'servicios 2', 'golf 2']);

    if (colNombre1 === -1 || colApellido1 === -1) {
      fs.unlinkSync(filePath);
      return res.status(400).json({
        error:
          'No se encontraron las columnas "Nombre 1" y "Apellidos 1". Verifica que el formato del Excel es correcto.'
      });
    }

    // ── Helper: build full name from first + last name cells ─────────────────
    const fullName = (nombre, apellidos) => {
      const n = String(nombre || '').trim();
      const a = String(apellidos || '').trim();
      if (!n && !a) return '';
      if (!n) return a;
      if (!a) return n;
      return `${n} ${a}`;
    };

    // ── Parse rows ───────────────────────────────────────────────────────────
    const parsedPlayers = []; // only jugadores are stored

    for (let r = headerRowIndex + 1; r < sheetData.length; r++) {
      const row = sheetData[r];

      // Skip completely empty rows
      if (row.every((cell) => String(cell).trim() === '')) continue;

      const reservaType = colReserva !== -1
        ? String(row[colReserva] || '').toLowerCase().trim()
        : '';

      // ── Passenger 1 ──────────────────────────────────────────────────────
      const name1 = fullName(row[colNombre1], colApellido1 !== -1 ? row[colApellido1] : '');
      if (name1) {
        const role1 = parseRole(colTipo1 !== -1 ? row[colTipo1] : 'jugador');
        if (role1 === 'jugador') {
          parsedPlayers.push({
            name: name1,
            golfServices: parseGolfServices(colGolf1 !== -1 ? row[colGolf1] : '')
          });
        }
      }

      // ── Passenger 2 (only for "Doble" bookings or when name 2 is present) ─
      const isDouble =
        reservaType.includes('doble') ||
        reservaType.includes('double') ||
        (colNombre2 !== -1 && String(row[colNombre2] || '').trim() !== '');

      if (isDouble && colNombre2 !== -1) {
        const name2 = fullName(row[colNombre2], colApellido2 !== -1 ? row[colApellido2] : '');
        if (name2) {
          const role2 = parseRole(colTipo2 !== -1 ? row[colTipo2] : 'acompañante');
          if (role2 === 'jugador') {
            parsedPlayers.push({
              name: name2,
              golfServices: parseGolfServices(colGolf2 !== -1 ? row[colGolf2] : '')
            });
          }
        }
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
        existing.isRegistered = true;
        existing.tempTouched = true;
      } else {
        existingPlayers.push({
          id: generateId('player'),
          name: player.name,
          role: 'jugador',
          golfServices: player.golfServices,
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

// ── Redirect root to the frontend (port 5000 = external port 80) ────────────
app.get('*', (req, res) => {
  const proto = req.headers['x-forwarded-proto'] || 'https';
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '').replace(/:\d+$/, '');
  res.redirect(`${proto}://${host}${req.path === '/' ? '/' : req.path}`);
});

// ── Start server ────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`Backend running on port ${PORT}`);
});
