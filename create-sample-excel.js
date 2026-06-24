const XLSX = require('xlsx');
const path = require('path');

const data = [
  // Headers
  [
    "Tipo de Reserva", 
    "Nombre 1", "Apellidos 1", "Tipo de Inscripción 1", "Servicios Extra de Golf 1",
    "Nombre 2", "Apellidos 2", "Tipo de Inscripción 2", "Servicios Extra de Golf 2"
  ],
  // Row 1: Double room with 2 players
  [
    "Doble",
    "Juan", "Perez Gomez", "Jugador", "Buggy individual",
    "Diego", "Lopez Garcia", "Jugador", "Buggy compartido"
  ],
  // Row 2: Double room with 1 player, 1 companion
  [
    "Doble",
    "Carlos", "Sanz Martin", "Jugador", "Buggy",
    "Maria", "Sanz Fernandez", "Acompañante no jugador", ""
  ],
  // Row 3: Single room with player
  [
    "Individual",
    "Luis", "Fernandez Ruiz", "Jugador", "Buggy individual",
    "", "", "", ""
  ],
  // Row 4: Single room with companion (should be discarded from team builder autocomplete)
  [
    "Individual",
    "Ana", "Gutierrez Diaz", "Acompañante no jugador", "",
    "", "", "", ""
  ],
  // Row 5: Double room with 2 players
  [
    "Doble",
    "Roberto", "Alvarez Torres", "Jugador", "Coche de golf",
    "Sofia", "Jimenez Sanchez", "Jugador", "Coche de golf"
  ],
  // Row 6: Double room with 2 players
  [
    "Doble",
    "Manuel", "Diaz Fernandez", "Jugador", "",
    "Laura", "Marcos Gomez", "Jugador", "Buggy"
  ],
  // Row 7: Single room with player
  [
    "Individual",
    "Pablo", "Iglesias Moreno", "Jugador", "Buggy",
    "", "", "", ""
  ]
];

const ws = XLSX.utils.aoa_to_sheet(data);
const wb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wb, ws, "Asistentes");

const outputPath = path.join(__dirname, 'sample_asistentes.xlsx');
XLSX.writeFile(wb, outputPath);
console.log(`Sample Excel file created at: ${outputPath}`);

// Also create a second version with changes (bajas and updates) to test incremental upload
const dataChanges = [
  [
    "Tipo de Reserva", 
    "Nombre 1", "Apellidos 1", "Tipo de Inscripción 1", "Servicios Extra de Golf 1",
    "Nombre 2", "Apellidos 2", "Tipo de Inscripción 2", "Servicios Extra de Golf 2"
  ],
  // Juan Perez remains
  [
    "Doble",
    "Juan", "Perez Gomez", "Jugador", "Buggy individual",
    "Diego", "Lopez Garcia", "Jugador", "Buggy - CAMBIADO A DOBLE" // updated buggy status
  ],
  // Carlos Sanz remains, but Maria is removed (not in sheet)
  [
    "Individual",
    "Carlos", "Sanz Martin", "Jugador", "Buggy",
    "", "", "", ""
  ],
  // Luis Fernandez is completely removed (baja)
  // Ana Gutierrez remains
  [
    "Individual",
    "Ana", "Gutierrez Diaz", "Acompañante no jugador", "",
    "", "", "", ""
  ],
  // Roberto and Sofia remain
  [
    "Doble",
    "Roberto", "Alvarez Torres", "Jugador", "Coche de golf",
    "Sofia", "Jimenez Sanchez", "Jugador", "Coche de golf"
  ],
  // Manuel and Laura remain
  [
    "Doble",
    "Manuel", "Diaz Fernandez", "Jugador", "",
    "Laura", "Marcos Gomez", "Jugador", "Buggy"
  ],
  // Pablo Iglesias remains
  [
    "Individual",
    "Pablo", "Iglesias Moreno", "Jugador", "Buggy",
    "", "", "", ""
  ],
  // A new player joins
  [
    "Individual",
    "Miguel", "Cervantes Saavedra", "Jugador", "Buggy compartido",
    "", "", "", ""
  ]
];

const wsChanges = XLSX.utils.aoa_to_sheet(dataChanges);
const wbChanges = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wbChanges, wsChanges, "Asistentes");

const outputPathChanges = path.join(__dirname, 'sample_asistentes_modificado.xlsx');
XLSX.writeFile(wbChanges, outputPathChanges);
console.log(`Sample modified Excel file created at: ${outputPathChanges}`);
