import React, { useState, useEffect, useRef } from 'react';
import { 
  Users, 
  UserCheck, 
  Trash2, 
  Upload, 
  Download, 
  FileSpreadsheet, 
  AlertTriangle, 
  X, 
  Plus, 
  Minus, 
  Search, 
  Filter,
  CheckCircle2,
  Calendar,
  AlertCircle
} from 'lucide-react';

function App() {
  const [activeTab, setActiveTab] = useState('asistente'); // 'asistente' or 'admin'
  const [players, setPlayers] = useState([]); // eligible players for autocomplete
  const [allAttendees, setAllAttendees] = useState([]); // for admin directory
  const [teams, setTeams] = useState([]); // formed teams
  const [undoRequests, setUndoRequests] = useState([]); // pending undo requests

  // Notifications
  const [notification, setNotification] = useState(null);

  // Team Form State
  const [creator, setCreator] = useState({ id: '', name: '', search: '', show: false });
  const [companions, setCompanions] = useState([
    { id: '', name: '', search: '', show: false }
  ]);

  // Undo Modal State
  const [isUndoModalOpen, setIsUndoModalOpen] = useState(false);
  const [teamToUndo, setTeamToUndo] = useState(null);
  const [requesterName, setRequesterName] = useState('');
  const [undoReason, setUndoReason] = useState('');

  // Admin Search & Filter
  const [adminSearch, setAdminSearch] = useState('');
  const [adminFilter, setAdminFilter] = useState('todos'); // 'todos', 'jugadores', 'acompanantes', 'bajas'
  const [teamFilter, setTeamFilter] = useState(null); // teamId or null

  // File Upload State
  const [dragActive, setDragActive] = useState(false);
  const [flushDb, setFlushDb] = useState(false);
  const fileInputRef = useRef(null);

  // Admin auth & manual player form
  const [adminPassword, setAdminPassword] = useState('');
  const [isAdminAuthenticated, setIsAdminAuthenticated] = useState(false);
  const [adminPasswordError, setAdminPasswordError] = useState('');
  const [manualPlayerName, setManualPlayerName] = useState('');
  const [manualPlayerLicense, setManualPlayerLicense] = useState('');
  const [manualPlayerGolfServices, setManualPlayerGolfServices] = useState('Ninguno');
  const [isAddingManualPlayer, setIsAddingManualPlayer] = useState(false);

  // Fetch all initial data
  const fetchData = async () => {
    try {
      // Eligible players
      const playersRes = await fetch('/api/players');
      if (playersRes.ok) {
        const data = await playersRes.json();
        setPlayers(data);
      }

      // Teams
      const teamsRes = await fetch('/api/teams');
      if (teamsRes.ok) {
        const data = await teamsRes.json();
        setTeams(data);
      }

      // All attendees (admin)
      const allRes = await fetch('/api/all-attendees');
      if (allRes.ok) {
        const data = await allRes.json();
        setAllAttendees(data);
      }

      // Pending undo requests
      const reqRes = await fetch('/api/undo-requests');
      if (reqRes.ok) {
        const data = await reqRes.json();
        setUndoRequests(data);
      }
    } catch (error) {
      console.error("Error fetching data:", error);
      showNotification("error", "Error al conectar con el servidor.");
    }
  };

  useEffect(() => {
    fetchData();
  }, [activeTab]);

  const showNotification = (type, text) => {
    setNotification({ type, text });
    setTimeout(() => {
      setNotification(null);
    }, 5000);
  };

  // Helper to get already selected IDs in the form to prevent double-selection
  const getSelectedIdsInForm = () => {
    const ids = [];
    if (creator.id) ids.push(creator.id);
    companions.forEach(c => {
      if (c.id) ids.push(c.id);
    });
    return ids;
  };

  // Autocomplete filter logic
  const getFilteredSuggestions = (searchQuery) => {
    const selectedIds = getSelectedIdsInForm();
    if (!searchQuery) return players.filter(p => !selectedIds.includes(p.id));
    
    const query = searchQuery.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    return players.filter(p => 
      !selectedIds.includes(p.id) && 
      p.name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(query)
    );
  };

  // Handlers for Creator Autocomplete
  const handleCreatorChange = (e) => {
    setCreator({
      ...creator,
      search: e.target.value,
      id: '', // Reset ID if user is typing
      show: true
    });
  };

  const handleSelectCreator = (player) => {
    setCreator({
      id: player.id,
      name: player.name,
      search: player.name,
      show: false
    });
  };

  // Handlers for Companion Autocomplete
  const handleCompanionChange = (index, value) => {
    const updated = [...companions];
    updated[index] = {
      ...updated[index],
      search: value,
      id: '', // Reset ID if user is typing
      show: true
    };
    setCompanions(updated);
  };

  const handleSelectCompanion = (index, player) => {
    const updated = [...companions];
    updated[index] = {
      id: player.id,
      name: player.name,
      search: player.name,
      show: false
    };
    setCompanions(updated);
  };

  const addCompanionSlot = () => {
    if (companions.length >= 3) return; // Max 3 companions (total 4 players)
    setCompanions([
      ...companions,
      { id: '', name: '', search: '', show: false }
    ]);
  };

  const removeCompanionSlot = (index) => {
    if (companions.length === 1) {
      // Clear instead of remove if only 1 left
      const updated = [...companions];
      updated[0] = { id: '', name: '', search: '', show: false };
      setCompanions(updated);
    } else {
      setCompanions(companions.filter((_, i) => i !== index));
    }
  };

  // Submit team registration
  const handleCreateTeam = async (e) => {
    e.preventDefault();
    if (!creator.id) {
      showNotification("error", "Debes seleccionar un asistente principal válido.");
      return;
    }

    const memberIds = companions
      .map(c => c.id)
      .filter(id => id !== ''); // filter empty slots

    try {
      const response = await fetch('/api/teams', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          creatorId: creator.id,
          memberIds
        })
      });

      const result = await response.json();

      if (response.ok) {
        showNotification("success", result.message || "Equipo registrado con éxito.");
        // Reset Form
        setCreator({ id: '', name: '', search: '', show: false });
        setCompanions([{ id: '', name: '', search: '', show: false }]);
        // Refresh data
        fetchData();
      } else {
        showNotification("error", result.error || "Ocurrió un error.");
      }
    } catch (error) {
      showNotification("error", "Error de red al crear el equipo.");
    }
  };

  // Undo team requests
  const handleOpenUndoModal = (team) => {
    setTeamToUndo(team);
    setRequesterName('');
    setUndoReason('');
    setIsUndoModalOpen(true);
  };

  const handleCloseUndoModal = () => {
    setIsUndoModalOpen(false);
    setTeamToUndo(null);
  };

  const handleSubmitUndoRequest = async (e) => {
    e.preventDefault();
    if (!requesterName.trim() || !undoReason.trim()) {
      showNotification("error", "Por favor completa todos los campos.");
      return;
    }

    try {
      const response = await fetch('/api/undo-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          teamId: teamToUndo.id,
          requesterName,
          reason: undoReason
        })
      });

      const result = await response.json();
      if (response.ok) {
        showNotification("success", result.message);
        handleCloseUndoModal();
        fetchData();
      } else {
        showNotification("error", result.error || "Ocurrió un error.");
      }
    } catch (error) {
      showNotification("error", "Error de red al enviar solicitud.");
    }
  };

  // Admin Approve Team Dissolution
  const handleApproveDissolve = async (teamId) => {
    if (!confirm("¿Estás seguro de que deseas disolver este equipo? Esta acción liberará a los integrantes activos y eliminará de la base de datos a los que estén dados de baja.")) {
      return;
    }

    try {
      const response = await fetch(`/api/teams/${teamId}/dissolve`, {
        method: 'POST'
      });

      const result = await response.json();
      if (response.ok) {
        showNotification("success", result.message);
        fetchData();
      } else {
        showNotification("error", result.error || "Ocurrió un error.");
      }
    } catch (error) {
      showNotification("error", "Error al disolver el equipo.");
    }
  };

  // File Upload Drag and Drop
  const handleDrag = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  };

  const handleDrop = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      uploadFile(e.dataTransfer.files[0]);
    }
  };

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files[0]) {
      uploadFile(e.target.files[0]);
    }
  };

  const uploadFile = async (file) => {
    const fileExtension = file.name.split('.').pop().toLowerCase();
    if (fileExtension !== 'xlsx' && fileExtension !== 'xls' && fileExtension !== 'csv') {
      showNotification("error", "Solo se admiten archivos Excel (.xlsx, .xls) o CSV (.csv).");
      return;
    }

    const formData = new FormData();
    formData.append("file", file);
    formData.append("flush", flushDb ? "true" : "false");

    try {
      showNotification("warning", "Subiendo y procesando archivo... Por favor espera.");
      const response = await fetch('/api/upload', {
        method: 'POST',
        body: formData
      });

      const result = await response.json();
      setFlushDb(false); // Reset checkbox status
      if (response.ok) {
        showNotification("success", result.message);
        fetchData();
      } else {
        showNotification("error", result.error || "Error al subir el archivo.");
      }
    } catch (error) {
      setFlushDb(false);
      showNotification("error", "Error de red al subir archivo.");
    }
  };

  // Export Teams
  const handleExportTeams = () => {
    window.open('/api/export', '_blank');
  };

  // Admin password verification
  const handleAdminVerify = async (e) => {
    e.preventDefault();
    setAdminPasswordError('');
    try {
      const res = await fetch('/api/admin/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: adminPassword })
      });
      const data = await res.json();
      if (res.ok && data.valid) {
        setIsAdminAuthenticated(true);
        setAdminPasswordError('');
      } else {
        setAdminPasswordError(data.error || 'Contraseña incorrecta.');
      }
    } catch (err) {
      setAdminPasswordError('Error de red al verificar contraseña.');
    }
  };

  // Manual player add
  const handleManualPlayerSubmit = async (e) => {
    e.preventDefault();
    if (!manualPlayerName.trim()) return;
    setIsAddingManualPlayer(true);
    try {
      const res = await fetch('/api/players/manual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: manualPlayerName.trim(), golfServices: manualPlayerGolfServices, licenseNumber: manualPlayerLicense.trim() })
      });
      const data = await res.json();
      if (res.ok) {
        showNotification('success', 'Jugador añadido correctamente.');
        setManualPlayerName('');
        setManualPlayerLicense('');
        setManualPlayerGolfServices('Ninguno');
        fetchData();
      } else {
        showNotification('error', data.error || 'Error al añadir jugador.');
      }
    } catch (err) {
      showNotification('error', 'Error de red al añadir jugador.');
    } finally {
      setIsAddingManualPlayer(false);
    }
  };

  // Stats computation
  const totalAttendees = allAttendees.length;
  const totalPlayers = allAttendees.filter(a => a.role === 'jugador').length;
  const totalCompanions = allAttendees.filter(a => a.role === 'acompañante').length;
  const deRegisteredCount = allAttendees.filter(a => a.isRegistered === false).length;
  const playersAvailable = players.length;

  // Filtered Attendees for Admin Grid
  const filteredAttendees = allAttendees.filter(att => {
    const searchMatch = att.name.toLowerCase().includes(adminSearch.toLowerCase()) ||
      (att.golfServices && att.golfServices.toLowerCase().includes(adminSearch.toLowerCase())) ||
      (att.licenseNumber && att.licenseNumber.toLowerCase().includes(adminSearch.toLowerCase()));
    
    if (!searchMatch) return false;

    if (teamFilter) return att.teamId === teamFilter;

    if (adminFilter === 'jugadores') return att.role === 'jugador';
    if (adminFilter === 'acompanantes') return att.role === 'acompañante';
    if (adminFilter === 'bajas') return att.isRegistered === false;
    return true;
  });

  const activeTeamFilter = teamFilter ? teams.find(t => t.id === teamFilter) : null;
  const activeTeamIndex = activeTeamFilter ? teams.findIndex(t => t.id === teamFilter) : -1;

  const handleTeamBadgeClick = (teamId) => {
    setTeamFilter(prev => prev === teamId ? null : teamId);
    setAdminFilter('todos');
  };

  const clearTeamFilter = () => setTeamFilter(null);

  return (
    <div className="app-container">
      {/* Top Navbar */}
      <nav className="navbar">
        <div className="brand">
          <svg className="brand-icon" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="10" />
            <path d="M6 12c0-1.7 1.3-3 3-3s3 1.3 3 3-1.3 3-3 3-3-1.3-3-3z" />
            <path d="M9 9V3M12 3v3" />
            <path d="M3 22h18" />
            <path d="M12 22V12" />
          </svg>
          <span className="brand-title">MTDG Golf Scramble</span>
        </div>
        <div className="nav-tabs">
          <button 
            className={`nav-tab-btn ${activeTab === 'asistente' ? 'active' : ''}`}
            onClick={() => setActiveTab('asistente')}
          >
            <Users size={16} /> Portal del Asistente
          </button>
          <button
            className={`nav-tab-btn ${activeTab === 'admin' ? 'active' : ''}`}
            onClick={() => {
              setActiveTab('admin');
              setAdminPassword('');
              setAdminPasswordError('');
            }}
          >
            <UserCheck size={16} /> Panel de Admin
          </button>
        </div>
      </nav>

      {/* Global Notifications */}
      {notification && (
        <div className={`notification-toast ${notification.type}`} style={{
          position: 'fixed',
          top: '20px',
          right: '20px',
          background: notification.type === 'success' ? 'rgba(16, 185, 129, 0.95)' : notification.type === 'error' ? 'rgba(239, 68, 68, 0.95)' : 'rgba(245, 158, 11, 0.95)',
          color: '#fff',
          padding: '1rem 1.5rem',
          borderRadius: '8px',
          zIndex: 2000,
          boxShadow: '0 4px 15px rgba(0,0,0,0.3)',
          backdropFilter: 'blur(10px)',
          display: 'flex',
          alignItems: 'center',
          gap: '0.75rem',
          fontWeight: '500',
          animation: 'slideUp 0.3s ease-out',
          border: '1px solid rgba(255,255,255,0.1)'
        }}>
          {notification.type === 'success' && <CheckCircle2 size={18} />}
          {notification.type === 'error' && <AlertCircle size={18} />}
          {notification.type === 'warning' && <AlertTriangle size={18} />}
          <span>{notification.text}</span>
        </div>
      )}

      {/* Stats Counters Row */}
      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-info">
            <h3>Jugadores Inscritos</h3>
            <div className="stat-number">{totalPlayers}</div>
          </div>
          <div className="stat-icon">
            <UserCheck size={24} />
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-info">
            <h3>Disponibles para Equipo</h3>
            <div className="stat-number">{playersAvailable}</div>
          </div>
          <div className="stat-icon">
            <Users size={24} style={{ color: '#60a5fa' }} />
          </div>
        </div>
        <div className="stat-card alert-stat">
          <div className="stat-info">
            <h3>Dados de Baja</h3>
            <div className="stat-number" style={{ color: deRegisteredCount > 0 ? 'var(--danger)' : 'var(--text-main)' }}>
              {deRegisteredCount}
            </div>
          </div>
          <div className="stat-icon">
            <AlertTriangle size={24} />
          </div>
        </div>
      </div>

      {/* Tabs Content */}
      {activeTab === 'asistente' ? (
        <div className="main-grid two-cols">
          {/* Left Column: Form */}
          <div className="panel-card">
            <h2 className="panel-title">
              <Plus size={20} /> Formar un Equipo
            </h2>
            <form onSubmit={handleCreateTeam}>
              
              {/* Creator Field (Assistant) */}
              <div className="form-group">
                <label className="form-label">Asistente Principal (Creador)</label>
                <div className="input-container">
                  <input
                    type="text"
                    className="form-input"
                    placeholder="Escribe el nombre del asistente..."
                    value={creator.search}
                    onChange={handleCreatorChange}
                    onFocus={() => setCreator({ ...creator, show: true })}
                    onBlur={() => setTimeout(() => setCreator({ ...creator, show: false }), 200)}
                    required
                  />
                  {creator.show && (
                    <div className="autocomplete-list">
                      {getFilteredSuggestions(creator.search).length === 0 ? (
                        <div style={{ padding: '0.75rem 1rem', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                          No hay jugadores disponibles
                        </div>
                      ) : (
                        getFilteredSuggestions(creator.search).map(player => (
                          <div 
                            key={player.id} 
                            className="autocomplete-item"
                            onMouseDown={() => handleSelectCreator(player)}
                          >
                            <span className="autocomplete-item-name">{player.name}</span>
                            {player.golfServices && (
                              <span className="autocomplete-item-desc">{player.golfServices}</span>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Companions Fields (Up to 3 more players) */}
              {companions.map((comp, idx) => (
                <div className="form-group" key={idx}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                    <label className="form-label" style={{ marginBottom: 0 }}>Jugador Adicional {idx + 1}</label>
                    <button 
                      type="button" 
                      onClick={() => removeCompanionSlot(idx)}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: 'var(--text-muted)',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center'
                      }}
                      title="Eliminar este jugador"
                    >
                      <Minus size={14} />
                    </button>
                  </div>
                  <div className="input-container">
                    <input
                      type="text"
                      className="form-input"
                      placeholder="Buscar jugador..."
                      value={comp.search}
                      onChange={(e) => handleCompanionChange(idx, e.target.value)}
                      onFocus={() => {
                        const updated = companions.map((c, i) =>
                          i === idx ? { ...c, show: true } : c
                        );
                        setCompanions(updated);
                      }}
                      onBlur={() => {
                        setTimeout(() => {
                          const updated = companions.map((c, i) =>
                            i === idx ? { ...c, show: false } : c
                          );
                          setCompanions(updated);
                        }, 200);
                      }}
                    />
                    {comp.show && (
                      <div className="autocomplete-list">
                        {getFilteredSuggestions(comp.search).length === 0 ? (
                          <div style={{ padding: '0.75rem 1rem', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                            No hay jugadores disponibles
                          </div>
                        ) : (
                          getFilteredSuggestions(comp.search).map(player => (
                            <div 
                              key={player.id} 
                              className="autocomplete-item"
                              onMouseDown={() => handleSelectCompanion(idx, player)}
                            >
                              <span className="autocomplete-item-name">{player.name}</span>
                              {player.golfServices && (
                                <span className="autocomplete-item-desc">{player.golfServices}</span>
                              )}
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}

              {/* Add Companion Button */}
              {companions.length < 3 && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={addCompanionSlot}
                  style={{ marginBottom: '1.5rem', fontSize: '0.85rem', padding: '0.5rem 1rem' }}
                >
                  <Plus size={14} /> Añadir jugador adicional (Máx. 3)
                </button>
              )}

              <button type="submit" className="btn btn-primary" style={{ marginTop: '0.5rem' }}>
                Registrar Equipo
              </button>
            </form>
          </div>

          {/* Right Column: Teams formed */}
          <div className="panel-card">
            <h2 className="panel-title">
              <Users size={20} /> Equipos Formados ({teams.length})
            </h2>

            {teams.length === 0 ? (
              <div className="empty-state">
                <Users size={40} className="empty-state-icon" />
                <p style={{ fontWeight: '600' }}>No hay equipos registrados todavía</p>
                <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>Utiliza el formulario de la izquierda para registrar el primer equipo scramble.</p>
              </div>
            ) : (
              <div className="teams-grid">
                {teams.map((team, idx) => (
                  <div className="team-card" key={team.id}>
                    <div>
                      <div className="team-card-header">
                        <span className="team-number">Equipo {idx + 1}</span>
                        <span className="team-members-count">
                          {team.members.length} / 4 Integrantes
                        </span>
                      </div>
                      <div className="team-members-list">
                        {team.members.map((member) => (
                          <div 
                            key={member.id} 
                            className={`team-member-item ${!member.isRegistered ? 'baja' : ''}`}
                          >
                            <UserCheck size={16} style={{ marginTop: '2px', color: member.isRegistered ? 'var(--primary)' : 'var(--danger)' }} />
                            <div className="team-member-details">
                              <span className="team-member-name">
                                {member.name}
                                {member.name === team.creatorName && (
                                  <span className="team-member-role-badge" style={{ background: 'rgba(16, 185, 129, 0.15)', color: 'var(--primary)' }}>Creador</span>
                                )}
                                {!member.isRegistered && (
                                  <span className="baja-badge">Baja</span>
                                )}
                              </span>
                              {member.golfServices && (
                                <span className="team-member-services">
                                  {member.golfServices}
                                </span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                    
                    <button 
                      type="button" 
                      className="btn btn-danger"
                      onClick={() => handleOpenUndoModal(team)}
                      style={{ fontSize: '0.85rem', padding: '0.5rem 1rem' }}
                    >
                      <Trash2 size={14} /> Solicitar Deshacer
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Admin View */
        <div className="main-grid">
          
          {/* Top Actions: Import & Export */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1.5rem', marginBottom: '1rem' }}>
            
            {/* Upload Excel Card */}
            <div className="panel-card" style={{ padding: '1.5rem' }}>
              <h2 className="panel-title" style={{ marginBottom: '1rem', fontSize: '1.15rem' }}>
                <Upload size={18} /> Cargar Excel / CSV de Asistentes
              </h2>
              
              <div 
                className={`upload-zone ${dragActive ? 'active' : ''}`}
                onDragEnter={handleDrag}
                onDragOver={handleDrag}
                onDragLeave={handleDrag}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current.click()}
              >
                <input 
                  ref={fileInputRef}
                  type="file" 
                  style={{ display: 'none' }} 
                  onChange={handleFileChange}
                  accept=".xlsx,.xls,.csv"
                />
                <FileSpreadsheet className="upload-icon" size={36} />
                <div className="upload-text">
                  <span>Haz clic para buscar</span> o arrastra y suelta aquí
                </div>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  Soporta formatos Excel (.xlsx, .xls) o archivos CSV
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '1rem', justifyContent: 'center' }}>
                <input 
                  type="checkbox" 
                  id="flush-db-check"
                  checked={flushDb} 
                  onChange={(e) => setFlushDb(e.target.checked)}
                  style={{ width: 'auto', cursor: 'pointer' }}
                />
                <label htmlFor="flush-db-check" style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', cursor: 'pointer', userSelect: 'none' }}>
                  Limpiar base de datos y equipos (Flush DB)
                </label>
              </div>
            </div>

            {/* Manual Add Player Card */}
            <div className="panel-card" style={{ padding: '1.5rem' }}>
              <h2 className="panel-title" style={{ marginBottom: '1rem', fontSize: '1.15rem' }}>
                <Plus size={18} /> Añadir Jugador Manualmente
              </h2>
              <form onSubmit={handleManualPlayerSubmit}>
                <div className="form-group" style={{ marginBottom: '0.75rem' }}>
                  <label className="form-label">Nombre y Apellidos</label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="Ej. Juan Pérez..."
                    value={manualPlayerName}
                    onChange={(e) => setManualPlayerName(e.target.value)}
                    required
                  />
                </div>
                <div className="form-group" style={{ marginBottom: '0.75rem' }}>
                  <label className="form-label">Número de Licencia</label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="Ej. 12345..."
                    value={manualPlayerLicense}
                    onChange={(e) => setManualPlayerLicense(e.target.value)}
                  />
                </div>
                <div className="form-group" style={{ marginBottom: '0.75rem' }}>
                  <label className="form-label">Servicios Extra Golf</label>
                  <select
                    className="form-input"
                    value={manualPlayerGolfServices}
                    onChange={(e) => setManualPlayerGolfServices(e.target.value)}
                    style={{ cursor: 'pointer' }}
                  >
                    <option value="Ninguno">Ninguno</option>
                    <option value="Buggy">Buggy</option>
                    <option value="Buggy lista de espera">Buggy lista de espera</option>
                    <option value="Carro manual">Carro manual</option>
                    <option value="Carro eléctrico">Carro eléctrico</option>
                  </select>
                </div>
                <button
                  type="submit"
                  className="btn btn-primary"
                  style={{ width: '100%' }}
                  disabled={isAddingManualPlayer || !manualPlayerName.trim()}
                >
                  {isAddingManualPlayer ? 'Añadiendo...' : <><Plus size={16} /> Añadir Jugador</>}
                </button>
              </form>
            </div>

            {/* Export & Admin Stats Card */}
            <div className="panel-card" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
              <div>
                <h2 className="panel-title" style={{ marginBottom: '1rem', fontSize: '1.15rem' }}>
                  <FileSpreadsheet size={18} /> Exportar Equipos
                </h2>
                <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginBottom: '1rem', lineHeight: '1.4' }}>
                  Descarga un informe detallado en formato Excel con la estructura de todos los equipos formados y el listado de jugadores elegibles sin equipo al final.
                </p>
                <div style={{ background: 'rgba(255, 255, 255, 0.02)', padding: '0.75rem', borderRadius: '6px', border: '1px solid var(--border-color)', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  <strong>Título del Reporte:</strong> MTDG - Listado de equipos Scramble
                </div>
              </div>
              <button 
                onClick={handleExportTeams}
                className="btn btn-primary"
                style={{ width: '100%', marginTop: '1rem' }}
                disabled={teams.length === 0}
              >
                <Download size={16} /> Exportar Equipos a Excel
              </button>
            </div>
          </div>

          {/* Pending Dissolution Requests Panel */}
          {undoRequests.length > 0 && (
            <div className="panel-card" style={{ border: '1px solid rgba(239, 68, 68, 0.25)' }}>
              <h2 className="panel-title" style={{ color: 'var(--danger-hover)' }}>
                <AlertCircle size={20} style={{ color: 'var(--danger-hover)' }} /> Solicitudes de Deshacer Equipos ({undoRequests.length})
              </h2>
              
              <div className="requests-list">
                {undoRequests.map(req => (
                  <div className="request-item-card" key={req.id}>
                    <div className="request-item-header">
                      <div>
                        <span className="request-team-name">{req.teamName}</span>
                        <div className="request-requester">
                          Solicitante: <strong>{req.requesterName}</strong>
                        </div>
                      </div>
                      <span className="request-date">
                        {new Date(req.createdAt).toLocaleDateString()} {new Date(req.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <div className="request-reason-text">
                      <strong>Motivo especificado:</strong> {req.reason}
                    </div>
                    <div className="request-actions">
                      <button 
                        className="btn btn-danger"
                        onClick={() => handleApproveDissolve(req.teamId)}
                      >
                        Aprobar y Disolver Equipo
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Attendees Directory Database Grid */}
          <div className="panel-card">
            <h2 className="panel-title">
              <Users size={20} /> Base de Datos de Asistentes ({totalAttendees})
            </h2>

            {totalAttendees === 0 ? (
              <div className="empty-state">
                <Users size={40} className="empty-state-icon" />
                <p style={{ fontWeight: '600' }}>No hay registros en la base de datos</p>
                <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>Carga un archivo Excel arriba para rellenar la base de datos con asistentes.</p>
              </div>
            ) : (
              <>
                <div className="table-controls">
                  <div className="form-group search-box" style={{ marginBottom: 0, flexGrow: 1 }}>
                    <div style={{ position: 'relative' }}>
                      <Search size={16} style={{ position: 'absolute', left: '12px', top: '11px', color: 'var(--text-muted)' }} />
                      <input
                        type="text"
                        className="form-input"
                        placeholder="Buscar por nombre o servicios..."
                        style={{ paddingLeft: '2.5rem' }}
                        value={adminSearch}
                        onChange={(e) => setAdminSearch(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="filter-pills">
                    {activeTeamFilter ? (
                      <button
                        className="filter-pill active"
                        onClick={clearTeamFilter}
                        style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', background: 'rgba(96, 165, 250, 0.2)', borderColor: 'rgba(96, 165, 250, 0.5)', color: '#60a5fa' }}
                      >
                        <Filter size={12} />
                        Equipo {activeTeamIndex + 1} ({filteredAttendees.length})
                        <X size={12} />
                      </button>
                    ) : (
                      <>
                        <button 
                          className={`filter-pill ${adminFilter === 'todos' ? 'active' : ''}`}
                          onClick={() => setAdminFilter('todos')}
                        >
                          Todos ({totalAttendees})
                        </button>
                        <button 
                          className={`filter-pill ${adminFilter === 'jugadores' ? 'active' : ''}`}
                          onClick={() => setAdminFilter('jugadores')}
                        >
                          Jugadores ({totalPlayers})
                        </button>
                        <button 
                          className={`filter-pill ${adminFilter === 'acompanantes' ? 'active' : ''}`}
                          onClick={() => setAdminFilter('acompanantes')}
                        >
                          Acompañantes ({totalCompanions})
                        </button>
                        <button 
                          className={`filter-pill ${adminFilter === 'bajas' ? 'active' : ''}`}
                          onClick={() => setAdminFilter('bajas')}
                        >
                          De Baja ({deRegisteredCount})
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <div className="table-wrapper">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Nombre y Apellidos</th>
                        <th>Número Licencia</th>
                        <th>Tipo de Inscripción</th>
                        <th>Servicios Extra de Golf</th>
                        <th>Equipo Asignado</th>
                        <th>Estado de Asistencia</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredAttendees.length === 0 ? (
                        <tr>
                          <td colSpan="6" style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>
                            No se encontraron registros que coincidan con la búsqueda
                          </td>
                        </tr>
                      ) : (
                        filteredAttendees.map(att => {
                          const assignedTeamIndex = teams.findIndex(t => t.id === att.teamId);
                          return (
                            <tr key={att.id} style={{ opacity: att.isRegistered ? 1 : 0.5 }}>
                              <td style={{ fontWeight: '500', color: att.isRegistered ? '#ffffff' : 'var(--danger)' }}>
                                {att.name}
                              </td>
                              <td style={{ fontFamily: 'monospace', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
                                {att.licenseNumber || '-'}
                              </td>
                              <td>
                                <span className={`role-tag ${att.role}`}>
                                  {att.role === 'jugador' ? 'Jugador' : 'Acompañante'}
                                </span>
                              </td>
                              <td style={{ fontStyle: 'italic', color: 'var(--text-secondary)' }}>
                                {att.golfServices || 'Ninguno'}
                              </td>
                              <td>
                                {assignedTeamIndex !== -1 ? (
                                  <span
                                    className="team-badge"
                                    onClick={() => handleTeamBadgeClick(att.teamId)}
                                    title="Clic para filtrar por este equipo"
                                    style={{ cursor: 'pointer', outline: teamFilter === att.teamId ? '2px solid #60a5fa' : 'none', outlineOffset: '2px' }}
                                  >
                                    Equipo {assignedTeamIndex + 1}
                                  </span>
                                ) : (
                                  <span style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>Sin equipo</span>
                                )}
                              </td>
                              <td>
                                <span className={`status-badge ${att.isRegistered ? 'registered' : 'unregistered'}`}>
                                  {att.isRegistered ? 'Activo en Excel' : 'Dado de Baja'}
                                </span>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Admin password modal overlay */}
      {activeTab === 'admin' && !isAdminAuthenticated && (
        <div className="modal-overlay">
          <div className="modal-content">
            <div className="modal-header">
              <h3 className="modal-title">Acceso Admin</h3>
            </div>
            <form onSubmit={handleAdminVerify}>
              <div className="form-group">
                <label className="form-label">Contraseña</label>
                <input
                  type="password"
                  className="form-input"
                  placeholder="Ingresa la contraseña..."
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  required
                  autoFocus
                />
                {adminPasswordError && (
                  <p style={{ color: 'var(--danger)', fontSize: '0.85rem', marginTop: '0.5rem' }}>
                    {adminPasswordError}
                  </p>
                )}
              </div>
              <div className="modal-footer">
                <button type="submit" className="btn btn-primary">
                  Entrar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Undo Team Request Modal Popup */}
      {isUndoModalOpen && (
        <div className="modal-overlay">
          <div className="modal-content">
            <div className="modal-header">
              <h3 className="modal-title">Solicitar Deshacer Equipo</h3>
              <button className="modal-close-btn" onClick={handleCloseUndoModal}>
                <X size={20} />
              </button>
            </div>
            
            <form onSubmit={handleSubmitUndoRequest}>
              <div style={{ marginBottom: '1.25rem', background: 'rgba(255,255,255,0.02)', padding: '0.75rem 1rem', borderRadius: '6px', border: '1px solid var(--border-color)' }}>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Equipo a disolver:</span>
                <div style={{ fontWeight: '700', fontSize: '1.1rem', color: '#ffffff', marginTop: '0.25rem' }}>
                  Equipo de {teamToUndo?.creatorName}
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">Tu Nombre y Apellidos</label>
                <input
                  type="text"
                  className="form-input"
                  placeholder="Ej. Juan Pérez..."
                  value={requesterName}
                  onChange={(e) => setRequesterName(e.target.value)}
                  required
                />
              </div>

              <div className="form-group">
                <label className="form-label">Motivo de la Solicitud</label>
                <textarea
                  className="form-input"
                  placeholder="Explica detalladamente por qué se debe disolver este equipo..."
                  style={{ minHeight: '100px', resize: 'vertical' }}
                  value={undoReason}
                  onChange={(e) => setUndoReason(e.target.value)}
                  required
                />
              </div>

              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={handleCloseUndoModal}>
                  Cancelar
                </button>
                <button type="submit" className="btn btn-primary" style={{ background: 'var(--danger)', boxShadow: '0 4px 12px rgba(239, 68, 68, 0.25)' }}>
                  Enviar Solicitud
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
