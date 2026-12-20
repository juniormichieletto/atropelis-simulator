import { useEffect, useState } from 'react';
import './App.css';
import { isBetaEnv } from './config/appEnv';
import { NameEntryView } from './components/NameEntryView/NameEntryView';
import { MenuView } from './components/MenuView/MenuView';
import { ScoreboardView } from './components/ScoreboardView/ScoreboardView';
import { GameCanvas } from './components/Game/GameCanvas';
import { MultiplayerLobbyView } from './components/MultiplayerView/MultiplayerLobbyView';
import { LocalStorageService } from './services/LocalStorageService';
import { MultiplayerService } from './services/MultiplayerService';

type View = 'NAME_ENTRY' | 'MENU' | 'GAME' | 'SCOREBOARD' | 'MULTIPLAYER_LOBBY' | 'MULTIPLAYER_GAME';

function App() {
  const betaMode = isBetaEnv();

  useEffect(() => {
    if (betaMode) {
      document.title = '[BETA] Atropelis Simulator';
    }
  }, [betaMode]);

  const [initialRoom, setInitialRoom] = useState<string>(() => {
    const queryParams = new URLSearchParams(window.location.search);
    return queryParams.get('room') || queryParams.get('sala') || '';
  });

  const clearRoomQueryParam = () => {
    setInitialRoom('');
    if (window.location.search) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  };

  const [currentView, setCurrentView] = useState<View>(() => {
    const hasName = Boolean(LocalStorageService.getName());
    if (!hasName) return 'NAME_ENTRY';
    if (initialRoom) return 'MULTIPLAYER_LOBBY';
    return 'MENU';
  });

  const [userName, setUserName] = useState<string>(() => LocalStorageService.getName() || '');
  const [activeMpService, setActiveMpService] = useState<MultiplayerService | null>(null);
  const [soloRaceKey, setSoloRaceKey] = useState(0);
  const [mpRaceKey, setMpRaceKey] = useState(0);

  const handleNameSubmitted = (name: string) => {
    setUserName(name);
    if (initialRoom) {
      setCurrentView('MULTIPLAYER_LOBBY');
      if (window.location.search) {
        window.history.replaceState({}, '', window.location.pathname);
      }
    } else {
      setCurrentView('MENU');
    }
  };

  const handleStartGame = () => {
    setSoloRaceKey(0);
    setCurrentView('GAME');
  };

  const handleSoloRematch = () => {
    setSoloRaceKey((prev) => prev + 1);
  };

  const handleStartMultiplayer = () => {
    setCurrentView('MULTIPLAYER_LOBBY');
  };

  const handleShowScoreboard = () => {
    setCurrentView('SCOREBOARD');
  };

  const handleChangeName = () => {
    setCurrentView('NAME_ENTRY');
  };

  const handleBackToMenu = () => {
    if (activeMpService) {
      activeMpService.leave();
      setActiveMpService(null);
    }
    clearRoomQueryParam();
    setCurrentView('MENU');
  };

  const handleStartMultiplayerGame = (service: MultiplayerService) => {
    clearRoomQueryParam();
    setActiveMpService(service);
    setMpRaceKey(0);
    setCurrentView('MULTIPLAYER_GAME');
  };

  const handleMultiplayerRematch = () => {
    setMpRaceKey((prev) => prev + 1);
  };

  return (
    <div className="app-container">
      <div className="crt-overlay"></div>
      {betaMode && (
        <div className="beta-env-badge" role="status" aria-label="Ambiente de Testes Beta">
          BETA
        </div>
      )}
      {currentView === 'NAME_ENTRY' && (
        <NameEntryView onNameSubmitted={handleNameSubmitted} />
      )}
      {currentView === 'MENU' && (
        <MenuView 
          userName={userName} 
          onStartGame={handleStartGame}
          onStartMultiplayer={handleStartMultiplayer}
          onShowScoreboard={handleShowScoreboard}
          onChangeName={handleChangeName}
        />
      )}
      {currentView === 'MULTIPLAYER_LOBBY' && (
        <MultiplayerLobbyView
          userName={userName}
          initialRoomCode={initialRoom}
          onStartMultiplayerGame={handleStartMultiplayerGame}
          onBackToMenu={handleBackToMenu}
        />
      )}
      {currentView === 'SCOREBOARD' && (
        <ScoreboardView onBack={handleBackToMenu} />
      )}
      {currentView === 'GAME' && (
        <GameCanvas
          key={soloRaceKey}
          skipControlsOverlay={soloRaceKey > 0}
          onGameOver={() => {
            setCurrentView('MENU');
          }}
          onBackToMenu={handleBackToMenu}
          onRematch={handleSoloRematch}
        />
      )}
      {currentView === 'MULTIPLAYER_GAME' && (
        <GameCanvas
          key={mpRaceKey}
          multiplayerService={activeMpService || undefined}
          onGameOver={() => {
            handleBackToMenu();
          }}
          onBackToMenu={handleBackToMenu}
          onRematch={handleMultiplayerRematch}
        />
      )}
    </div>
  );
}

export default App;
