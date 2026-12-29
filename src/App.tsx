import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Dices,
  History,
  Lock,
  Minus,
  Plus,
  RotateCcw,
  Unlock,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { DiceAudioEngine } from './audio/diceAudio';
import { HistoryDrawer } from './components/HistoryDrawer';
import { DiceScene } from './three/DiceScene';
import {
  CAMERA_PRESETS,
  type CameraPresetId,
  DICE_FINISHES,
  DICE_SIDES_OPTIONS,
  type DiceFinishId,
  type DiceSides,
  type RollRecord,
  TRAY_SURFACES,
  type TraySurfaceId,
} from './types/dice';

const STORAGE_KEY_HISTORY = 'dadu3d_history_v1';
const STORAGE_KEY_PREFS = 'dadu3d_prefs_v1';

interface StoredPrefs {
  sides: DiceSides;
  count: number;
  finishId: DiceFinishId;
  trayId: TraySurfaceId;
  soundEnabled: boolean;
  cameraLocked: boolean;
}

function loadPrefs(): StoredPrefs {
  const defaults: StoredPrefs = {
    sides: 6,
    count: 2,
    finishId: 'gading',
    trayId: 'felt',
    soundEnabled: true,
    cameraLocked: true,
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PREFS);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<StoredPrefs>;
    return {
      sides: DICE_SIDES_OPTIONS.includes(parsed.sides as DiceSides) ? (parsed.sides as DiceSides) : defaults.sides,
      count: typeof parsed.count === 'number' && parsed.count >= 1 && parsed.count <= 6 ? parsed.count : defaults.count,
      finishId: DICE_FINISHES.some((f) => f.id === parsed.finishId) ? (parsed.finishId as DiceFinishId) : defaults.finishId,
      trayId: TRAY_SURFACES.some((t) => t.id === parsed.trayId) ? (parsed.trayId as TraySurfaceId) : defaults.trayId,
      soundEnabled: typeof parsed.soundEnabled === 'boolean' ? parsed.soundEnabled : defaults.soundEnabled,
      cameraLocked: typeof parsed.cameraLocked === 'boolean' ? parsed.cameraLocked : defaults.cameraLocked,
    };
  } catch {
    return defaults;
  }
}

function loadHistory(): RollRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_HISTORY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 50) : [];
  } catch {
    return [];
  }
}

export default function App() {
  const initialPrefsRef = useRef<StoredPrefs>(loadPrefs());
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<DiceScene | null>(null);
  const audioRef = useRef<DiceAudioEngine | null>(null);

  const [sides, setSides] = useState<DiceSides>(initialPrefsRef.current.sides);
  const [count, setCount] = useState<number>(initialPrefsRef.current.count);
  const [finishId, setFinishId] = useState<DiceFinishId>(initialPrefsRef.current.finishId);
  const [trayId, setTrayId] = useState<TraySurfaceId>(initialPrefsRef.current.trayId);
  const [cameraPreset, setCameraPreset] = useState<CameraPresetId>('isometric');
  const [cameraLocked, setCameraLocked] = useState<boolean>(initialPrefsRef.current.cameraLocked);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(initialPrefsRef.current.soundEnabled);

  const [isRolling, setIsRolling] = useState(false);
  const [values, setValues] = useState<number[]>(() =>
    Array.from({ length: initialPrefsRef.current.count }, () => initialPrefsRef.current.sides),
  );
  const [total, setTotal] = useState<number>(
    () => initialPrefsRef.current.count * initialPrefsRef.current.sides,
  );
  const [resultKey, setResultKey] = useState(0);

  const [controlsOpen, setControlsOpen] = useState(true);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState<RollRecord[]>(() => loadHistory());
  const [contextLost, setContextLost] = useState(false);

  // Mirror current settings into refs so WebGL callbacks always read fresh values
  const settingsRef = useRef({ sides, count, finishId });
  settingsRef.current = { sides, count, finishId };

  // Save preferences
  useEffect(() => {
    try {
      const payload: StoredPrefs = { sides, count, finishId, trayId, soundEnabled, cameraLocked };
      localStorage.setItem(STORAGE_KEY_PREFS, JSON.stringify(payload));
    } catch {
      // ignore storage quota errors
    }
  }, [sides, count, finishId, trayId, soundEnabled, cameraLocked]);

  // Save history
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_HISTORY, JSON.stringify(history));
    } catch {
      // ignore storage quota errors
    }
  }, [history]);

  // Mount Three.js + Cannon-es engine once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const audio = new DiceAudioEngine();
    audio.setEnabled(initialPrefsRef.current.soundEnabled);
    audioRef.current = audio;

    const scene = new DiceScene(
      container,
      {
        sides: initialPrefsRef.current.sides,
        count: initialPrefsRef.current.count,
        finishId: initialPrefsRef.current.finishId,
        trayId: initialPrefsRef.current.trayId,
        cameraLocked: initialPrefsRef.current.cameraLocked,
      },
      audio,
      {
        onRollStart: () => {
          setIsRolling(true);
        },
        onRollComplete: (nextValues, nextTotal) => {
          setIsRolling(false);
          setValues(nextValues);
          setTotal(nextTotal);
          setResultKey((k) => k + 1);
          const s = settingsRef.current;
          const record: RollRecord = {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            timestamp: Date.now(),
            sides: s.sides,
            count: s.count,
            values: nextValues,
            total: nextTotal,
            finish: s.finishId,
          };
          setHistory((prev) => [record, ...prev].slice(0, 50));
        },
        onContextLost: (lost) => {
          setContextLost(lost);
        },
      },
    );
    sceneRef.current = scene;

    // Sync initial displayed values directly from actual resting 3D dice orientation
    const initialVals = scene.getCurrentValues();
    setValues(initialVals);
    setTotal(initialVals.reduce((a, b) => a + b, 0));

    return () => {
      scene.dispose();
      audio.dispose();
      sceneRef.current = null;
      audioRef.current = null;
    };
  }, []);

  // Push config changes to 3D scene
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    scene.setConfig(sides, count, finishId);
    const cur = scene.getCurrentValues();
    setValues(cur);
    setTotal(cur.reduce((a, b) => a + b, 0));
  }, [sides, count, finishId]);

  useEffect(() => {
    sceneRef.current?.setTraySurface(trayId);
  }, [trayId]);

  useEffect(() => {
    sceneRef.current?.setCameraLocked(cameraLocked);
  }, [cameraLocked]);

  useEffect(() => {
    audioRef.current?.setEnabled(soundEnabled);
  }, [soundEnabled]);

  const handleRoll = useCallback(() => {
    sceneRef.current?.roll();
  }, []);

  const handleCameraPreset = useCallback((preset: CameraPresetId) => {
    setCameraPreset(preset);
    sceneRef.current?.setCameraPreset(preset);
  }, []);

  const handleToggleSound = useCallback(() => {
    audioRef.current?.unlock();
    setSoundEnabled((prev) => !prev);
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      if (e.code === 'Space') {
        e.preventDefault();
        handleRoll();
      } else if (e.key === 'm' || e.key === 'M') {
        handleToggleSound();
      } else if (e.key === 'h' || e.key === 'H') {
        setControlsOpen((prev) => !prev);
      } else if (e.key === 'r' || e.key === 'R') {
        handleCameraPreset('isometric');
      } else if (e.key >= '1' && e.key <= '6') {
        setCount(Number(e.key));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleRoll, handleToggleSound, handleCameraPreset]);

  const isMaxRoll = !isRolling && values.length > 0 && values.every((v) => v === sides);

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#14171A] text-[#F4F1EA]">
      {/* Isolated Full-Viewport WebGL Mount */}
      <div
        ref={mountRef}
        aria-label="Arena dadu 3 dimensi interaktif"
        className={`absolute inset-0 w-full h-full ${
          cameraLocked ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'
        }`}
      />

      {/* WebGL Context Lost Fallback */}
      {contextLost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#14171A]/95 p-6 text-center">
          <div className="max-w-sm">
            <p className="font-display text-lg font-semibold text-[#F4F1EA]">
              Tampilan 3D terputus sementara
            </p>
            <p className="text-sm text-[#A39E93] mt-2">
              Konteks grafis perangkat sedang dimuat ulang. Mohon tunggu sebentar atau segarkan halaman.
            </p>
          </div>
        </div>
      )}

      {/* Minimal Top-Left Brand Header (Unboxed, zero clutter) */}
      <header className="pointer-events-none fixed top-5 left-5 sm:top-6 sm:left-7 z-20 flex flex-col gap-0.5">
        <h1 className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-[#F4F1EA] leading-none">
          Dadu 3D
        </h1>
        <p className="text-xs text-[#B8B2A6]/85 hidden sm:block">
          Klik meja atau tekan Spasi untuk melempar
        </p>
      </header>

      {/* Minimal Top-Right Result Readout & Quick Utilities */}
      <div className="fixed top-5 right-5 sm:top-6 sm:right-7 z-20 flex items-start gap-4">
        <div
          aria-live="polite"
          className="pointer-events-none text-right pr-1"
        >
          <div
            key={resultKey}
            className={`font-mono text-3xl sm:text-4xl font-semibold leading-none tabular-nums ${
              isRolling
                ? 'text-[#A39E93]'
                : isMaxRoll
                  ? 'text-[#E3B962] animate-result-pop'
                  : 'text-[#F4F1EA] animate-result-pop'
            }`}
          >
            {isRolling ? '—' : total}
          </div>
          <div className="text-xs font-mono text-[#B8B2A6] tabular-nums mt-1 whitespace-nowrap">
            {isRolling
              ? 'Mengocok...'
              : `${count}D${sides}${count > 1 ? ` · ${values.join(' · ')}` : ''}`}
          </div>
        </div>

        <div className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#16191D]/88 p-1">
          <button
            type="button"
            onClick={handleToggleSound}
            aria-label={soundEnabled ? 'Matikan suara' : 'Aktifkan suara'}
            title={soundEnabled ? 'Suara Aktif (M)' : 'Bisu (M)'}
            className="h-9 w-9 flex items-center justify-center rounded-md text-[#D6D0C4] hover:text-[#F4F1EA] hover:bg-white/8 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C89D4C]"
          >
            {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4 text-[#8E897F]" />}
          </button>

          <button
            type="button"
            onClick={() => setCameraLocked((prev) => !prev)}
            aria-label={cameraLocked ? 'Buka kunci putar kamera' : 'Kunci arah kamera'}
            title={cameraLocked ? 'Kamera Terkunci (klik untuk putar 360°)' : 'Kamera Bebas (klik untuk kunci)'}
            className={`h-9 w-9 flex items-center justify-center rounded-md transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C89D4C] ${
              cameraLocked
                ? 'text-[#C89D4C] hover:bg-white/8'
                : 'text-[#D6D0C4] hover:text-[#F4F1EA] hover:bg-white/8'
            }`}
          >
            {cameraLocked ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => handleCameraPreset('isometric')}
            aria-label="Reset kamera"
            title="Reset Kamera (R)"
            className="h-9 w-9 flex items-center justify-center rounded-md text-[#D6D0C4] hover:text-[#F4F1EA] hover:bg-white/8 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C89D4C]"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setHistoryOpen((prev) => !prev)}
            aria-label="Buka riwayat lemparan"
            title="Riwayat Lemparan"
            className={`h-9 px-2.5 flex items-center gap-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C89D4C] ${
              historyOpen
                ? 'bg-[#C89D4C] text-[#14171A]'
                : 'text-[#D6D0C4] hover:text-[#F4F1EA] hover:bg-white/8'
            }`}
          >
            <History className="w-4 h-4" />
            {history.length > 0 && (
              <span className="font-mono tabular-nums">{history.length}</span>
            )}
          </button>
        </div>
      </div>

      {/* Unified Collapsible Bottom Control Dock */}
      <div className="fixed bottom-4 sm:bottom-5 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center max-w-[96vw]">
        <button
          type="button"
          onClick={() => setControlsOpen((prev) => !prev)}
          aria-expanded={controlsOpen}
          className="h-7 px-3.5 rounded-t-lg border border-b-0 border-white/10 bg-[#16191D]/88 text-[11px] font-medium text-[#C8C2B6] hover:text-[#F4F1EA] transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C89D4C]"
        >
          {controlsOpen ? (
            <>
              <ChevronDown className="w-3.5 h-3.5" />
              <span>Sembunyikan</span>
            </>
          ) : (
            <>
              <ChevronUp className="w-3.5 h-3.5" />
              <span>Tampilkan Kontrol</span>
            </>
          )}
        </button>

        <section
          aria-label="Kontrol Simulator Dadu"
          className={`rounded-xl border border-white/10 bg-[#16191D]/90 shadow-2xl px-3 py-2.5 sm:px-4 sm:py-3 transition-transform duration-200 ease-out ${
            controlsOpen ? 'translate-y-0 opacity-100' : 'translate-y-24 opacity-0 pointer-events-none hidden'
          }`}
        >
          <div className="flex flex-wrap lg:flex-nowrap items-center justify-center gap-2.5 sm:gap-3.5">
            {/* Primary Action: Lempar */}
            <button
              type="button"
              onClick={handleRoll}
              className="h-10 px-5 rounded-lg bg-[#C89D4C] hover:bg-[#D6AD5C] active:scale-[0.98] text-[#14171A] font-display text-sm font-semibold flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4F1EA]"
            >
              <Dices className="w-4 h-4" />
              <span>{isRolling ? 'Lempar Ulang' : 'Lempar'}</span>
            </button>

            <div className="hidden sm:block h-7 w-px bg-white/10 shrink-0" aria-hidden="true" />

            {/* Jumlah Dadu Stepper */}
            <div className="flex items-center gap-1 rounded-lg bg-white/5 p-1 shrink-0" role="group" aria-label="Jumlah dadu">
              <button
                type="button"
                onClick={() => setCount((c) => Math.max(1, c - 1))}
                disabled={count <= 1}
                aria-label="Kurangi dadu"
                className="h-8 w-8 flex items-center justify-center rounded-md text-[#D6D0C4] hover:bg-white/10 hover:text-[#F4F1EA] disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <span className="w-6 text-center font-mono text-sm font-semibold tabular-nums text-[#F4F1EA]">
                {count}
              </span>
              <button
                type="button"
                onClick={() => setCount((c) => Math.min(6, c + 1))}
                disabled={count >= 6}
                aria-label="Tambah dadu"
                className="h-8 w-8 flex items-center justify-center rounded-md text-[#D6D0C4] hover:bg-white/10 hover:text-[#F4F1EA] disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Jenis Dadu Selector */}
            <div className="flex items-center gap-0.5 rounded-lg bg-white/5 p-1 shrink-0" role="group" aria-label="Jenis dadu">
              {DICE_SIDES_OPTIONS.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setSides(opt)}
                  className={`h-8 px-2.5 rounded-md font-mono text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C89D4C] ${
                    sides === opt
                      ? 'bg-[#F4F1EA] text-[#14171A]'
                      : 'text-[#C8C2B6] hover:text-[#F4F1EA] hover:bg-white/8'
                  }`}
                >
                  D{opt}
                </button>
              ))}
            </div>

            <div className="hidden xl:block h-7 w-px bg-white/10 shrink-0" aria-hidden="true" />

            {/* Material Dadu Swatches */}
            <div className="flex items-center gap-1.5 shrink-0" role="group" aria-label="Material dadu">
              {DICE_FINISHES.map((finish) => {
                const active = finishId === finish.id;
                return (
                  <button
                    key={finish.id}
                    type="button"
                    onClick={() => setFinishId(finish.id)}
                    aria-label={`Material ${finish.label}`}
                    title={finish.label}
                    className={`h-7 w-7 rounded-full transition-transform cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C89D4C] ${
                      active
                        ? 'ring-2 ring-[#C89D4C] ring-offset-2 ring-offset-[#16191D] scale-105'
                        : 'opacity-80 hover:opacity-100 hover:scale-105'
                    }`}
                    style={{ backgroundColor: finish.swatch }}
                  />
                );
              })}
            </div>

            <div className="hidden sm:block h-7 w-px bg-white/10 shrink-0" aria-hidden="true" />

            {/* Permukaan Meja Selector */}
            <div className="flex items-center gap-0.5 rounded-lg bg-white/5 p-1 shrink-0" role="group" aria-label="Permukaan meja">
              {TRAY_SURFACES.map((surf) => (
                <button
                  key={surf.id}
                  type="button"
                  onClick={() => setTrayId(surf.id)}
                  className={`h-8 px-2.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C89D4C] ${
                    trayId === surf.id
                      ? 'bg-[#2C333B] text-[#F4F1EA]'
                      : 'text-[#B8B2A6] hover:text-[#F4F1EA] hover:bg-white/8'
                  }`}
                >
                  {surf.label}
                </button>
              ))}
            </div>

            {/* Sudut Kamera */}
            <div className="hidden md:flex items-center gap-0.5 rounded-lg bg-white/5 p-1 shrink-0" role="group" aria-label="Sudut kamera">
              {CAMERA_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleCameraPreset(preset.id)}
                  className={`h-8 px-2.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C89D4C] ${
                    cameraPreset === preset.id
                      ? 'bg-[#2C333B] text-[#F4F1EA]'
                      : 'text-[#B8B2A6] hover:text-[#F4F1EA] hover:bg-white/8'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* History Slide-Over Drawer */}
      <HistoryDrawer
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        records={history}
        onClear={() => setHistory([])}
      />
    </main>
  );
}
