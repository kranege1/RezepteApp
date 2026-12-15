import { useEffect, useRef, useState } from 'react';
import { Bell, Check, ExternalLink, Music, Pause, Play, Plus, RotateCcw, Timer as TimerIcon, Volume2, X } from 'lucide-react';
import type { Timer } from '@rezepte/shared';
import { offlineDb } from '../db/offlineDb';

const PRESETS = [3, 4, 5, 6, 8, 10];
const TIMER_COLORS = ['#1F4235', '#2F5D50', '#6E473B', '#3E5C76', '#7A5C2E', '#4A4E69'];

export type AlarmSoundType = 'beep' | 'gong' | 'bell' | 'tts';

const SOUND_STORAGE_KEY = 'rezeptbuch_alarm_sound';
const IOS_SILENT_HINT_HIDDEN_KEY = 'rezeptbuch_ios_silent_hint_hidden';
const TIMER_STARTED_EVENT = 'rezeptbuch:timer-started';

function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return (
    /iPad|iPhone|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

let cachedBeepWavUrl: string | null = null;

function getBeepWavUrl(): string {
  if (cachedBeepWavUrl) return cachedBeepWavUrl;
  const sampleRate = 22050;
  const duration = 0.45;
  const numSamples = Math.floor(sampleRate * duration);
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const env = Math.min(1, t * 40) * Math.max(0, 1 - t / duration);
    const sample = Math.sin(2 * Math.PI * 880 * t) * 0.45 * env;
    view.setInt16(44 + i * 2, Math.round(sample * 32767), true);
  }
  const bytes = new Uint8Array(buffer);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  cachedBeepWavUrl = `data:audio/wav;base64,${btoa(bin)}`;
  return cachedBeepWavUrl;
}

function playHtmlWavAlarm() {
  try {
    const audio = new Audio(getBeepWavUrl());
    audio.volume = 1;
    void audio.play().catch(() => {});
  } catch {
    // ignore
  }
}

export function computeRemainingSeconds(t: Timer, nowMs = Date.now()): number {
  if (t.state === 'paused') return t.pausedRemainingSeconds ?? t.durationSeconds;
  if (t.state === 'finished' || t.state === 'dismissed') return 0;
  const elapsed = Math.floor((nowMs - Date.parse(t.startedAt)) / 1000);
  return Math.max(0, t.durationSeconds - elapsed);
}

function formatTime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

function formatDurationHuman(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0 && m > 0) return `${h} Std. ${m} Min.`;
  if (h > 0) return `${h} Std.`;
  if (m > 0 && s > 0) return `${m} Min. ${s} Sek.`;
  if (m > 0) return `${m} Min.`;
  return `${s} Sek.`;
}

function playAlarmSound(soundType?: AlarmSoundType, label?: string) {
  const chosen = soundType ?? ((localStorage.getItem(SOUND_STORAGE_KEY) as AlarmSoundType) || 'beep');
  try {
    if ('vibrate' in navigator) {
      navigator.vibrate([300, 120, 300, 120, 300]);
    }

    if (chosen === 'tts' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(`Timer abgelaufen: ${label || 'Eieruhr'}`);
      utter.lang = 'de-AT';
      window.speechSynthesis.speak(utter);
      return;
    }

    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    // HTML5 <audio> WAV-Fallback (wird unter iOS als Medienwiedergabe behandelt)
    playHtmlWavAlarm();

    if (chosen === 'gong') {
      [220, 330, 440].forEach((freq) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.2, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 1.2);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 1.2);
      });
      return;
    }

    if (chosen === 'bell') {
      [0, 0.22].forEach((offset) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.value = 1046.5;
        gain.gain.setValueAtTime(0.25, ctx.currentTime + offset);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + offset + 0.18);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + offset);
        osc.stop(ctx.currentTime + offset + 0.19);
      });
      return;
    }

    // Default 'beep'
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 880;
    gain.gain.value = 0.25;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.35);
  } catch {
    // ignore audio restrictions
  }
}

export async function startNewTimer(label: string, durationSeconds: number, recipeId?: string) {
  const existing = await offlineDb.timers.where('state').anyOf(['running', 'paused', 'finished']).count();
  if (existing >= 8) {
    alert('Maximal 8 parallele Timer möglich.');
    return;
  }
  const timer: Timer = {
    id: crypto.randomUUID(),
    label: label.trim() || `Timer ${Math.round(durationSeconds / 60)} Min.`,
    color: TIMER_COLORS[existing % TIMER_COLORS.length],
    durationSeconds,
    startedAt: new Date().toISOString(),
    state: 'running',
    recipeId,
  };
  await offlineDb.timers.put(timer);
  window.dispatchEvent(
    new CustomEvent(TIMER_STARTED_EVENT, {
      detail: { label: timer.label, durationSeconds },
    })
  );
}

export function TimerBar() {
  const [timers, setTimers] = useState<Timer[]>([]);
  const [now, setNow] = useState(Date.now());
  const [openDrawer, setOpenDrawer] = useState(false);

  // 1-90 Min Picker + Label
  const [customMinutes, setCustomMinutes] = useState(12);
  const [customLabel, setCustomLabel] = useState('');
  const [editingTimerId, setEditingTimerId] = useState<string | null>(null);
  const [editingTimerLabel, setEditingTimerLabel] = useState('');

  // Sound settings
  const [soundType, setSoundType] = useState<AlarmSoundType>(() => {
    const saved = localStorage.getItem(SOUND_STORAGE_KEY);
    return saved === 'gong' || saved === 'bell' || saved === 'tts' ? saved : 'beep';
  });
  const [showIosHelp, setShowIosHelp] = useState(false);
  const [iosSilentPopup, setIosSilentPopup] = useState<{ label: string; durationSeconds: number } | null>(null);
  const [dontShowIosHint, setDontShowIosHint] = useState(false);
  const repeatRemainingRef = useRef(0);
  const repeatTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const onStarted = (e: Event) => {
      if (!isIosDevice()) return;
      if (localStorage.getItem(IOS_SILENT_HINT_HIDDEN_KEY) === '1') return;
      const detail = (e as CustomEvent<{ label: string; durationSeconds: number }>).detail;
      setDontShowIosHint(false);
      setIosSilentPopup(detail ?? { label: 'Eieruhr', durationSeconds: 0 });
    };
    window.addEventListener(TIMER_STARTED_EVENT, onStarted);
    return () => window.removeEventListener(TIMER_STARTED_EVENT, onStarted);
  }, []);

  const triggerTenFoldAlarm = (label: string) => {
    if (repeatTimeoutRef.current) clearTimeout(repeatTimeoutRef.current);
    repeatRemainingRef.current = 10;

    const step = () => {
      if (repeatRemainingRef.current <= 0) return;
      repeatRemainingRef.current -= 1;
      playAlarmSound(undefined, label);
      if (repeatRemainingRef.current > 0) {
        repeatTimeoutRef.current = setTimeout(step, 1500);
      }
    };
    step();
  };

  useEffect(() => {
    const load = async () => {
      const all = await offlineDb.timers.where('state').anyOf(['running', 'paused', 'finished']).toArray();
      setTimers(all);
    };
    load();
    const interval = setInterval(async () => {
      const currentNow = Date.now();
      setNow(currentNow);
      const all = await offlineDb.timers.where('state').anyOf(['running', 'paused', 'finished']).toArray();
      let newlyFinishedLabel: string | undefined;
      for (const t of all) {
        if (t.state === 'running' && computeRemainingSeconds(t, currentNow) === 0) {
          await offlineDb.timers.update(t.id, { state: 'finished' });
          newlyFinishedLabel = t.label;
        }
      }
      if (newlyFinishedLabel) {
        triggerTenFoldAlarm(newlyFinishedLabel);
      }
      setTimers(all);
    }, 1000);
    return () => {
      clearInterval(interval);
      if (repeatTimeoutRef.current) clearTimeout(repeatTimeoutRef.current);
    };
  }, []);

  const togglePause = async (t: Timer) => {
    if (t.state === 'running') {
      const rem = computeRemainingSeconds(t);
      await offlineDb.timers.update(t.id, { state: 'paused', pausedRemainingSeconds: rem });
    } else if (t.state === 'paused') {
      const rem = t.pausedRemainingSeconds ?? t.durationSeconds;
      await offlineDb.timers.update(t.id, {
        state: 'running',
        durationSeconds: rem,
        startedAt: new Date().toISOString(),
        pausedRemainingSeconds: undefined,
      });
    }
  };

  const addMinutes = async (t: Timer, mins: number) => {
    if (t.state === 'paused') {
      await offlineDb.timers.update(t.id, {
        pausedRemainingSeconds: (t.pausedRemainingSeconds ?? t.durationSeconds) + mins * 60,
      });
    } else {
      await offlineDb.timers.update(t.id, { durationSeconds: t.durationSeconds + mins * 60, state: 'running' });
    }
  };

  const dismissTimer = async (id: string) => {
    repeatRemainingRef.current = 0;
    if (repeatTimeoutRef.current) {
      clearTimeout(repeatTimeoutRef.current);
      repeatTimeoutRef.current = null;
    }
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    await offlineDb.timers.update(id, { state: 'dismissed' });
  };

  const saveTimerLabel = async (id: string) => {
    if (editingTimerLabel.trim()) {
      await offlineDb.timers.update(id, { label: editingTimerLabel.trim() });
    }
    setEditingTimerId(null);
  };

  const handleSoundChange = (next: AlarmSoundType) => {
    setSoundType(next);
    localStorage.setItem(SOUND_STORAGE_KEY, next);
  };

  const handleStartCustom = async () => {
    const mins = Math.min(90, Math.max(1, Math.round(customMinutes)));
    const label = customLabel.trim() || `Eieruhr ${mins} Min.`;
    await startNewTimer(label, mins * 60);
    setCustomLabel('');
  };

  const openIosShortcutTimer = (minutes: number) => {
    window.location.href = `shortcuts://run-shortcut?name=RezeptTimer&input=text&text=${minutes}`;
  };

  const finishedTimers = timers.filter((t) => t.state === 'finished');

  return (
    <div className="no-print">
      {/* Großer Alarm-Banner über der gesamten App */}
      {finishedTimers.length > 0 && (
        <div className="fixed top-0 left-0 right-0 z-50 bg-amber-600 text-white shadow-2xl border-b-4 border-amber-800 px-4 py-4 animate-pulse">
          <div className="max-w-4xl mx-auto space-y-2.5">
            {finishedTimers.map((ft) => (
              <div key={ft.id} className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="p-2.5 rounded-xl bg-white/20 shrink-0">
                    <Bell className="w-7 h-7" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs uppercase tracking-wider font-bold text-amber-100">
                      Timer abgelaufen • Laufzeit: {formatDurationHuman(ft.durationSeconds)}
                    </p>
                    <p className="text-xl sm:text-2xl font-extrabold truncate">{ft.label}</p>
                  </div>
                </div>
                <button
                  onClick={() => dismissTimer(ft.id)}
                  className="px-5 py-3 rounded-xl bg-white text-amber-900 font-extrabold text-sm sm:text-base shadow-md hover:bg-amber-50 shrink-0"
                >
                  Alarm bestätigen
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Kompakte Timer-Leiste */}
      <div className="fixed bottom-16 left-0 right-0 z-30 px-3 pb-2 pointer-events-none">
        <div className="max-w-3xl mx-auto flex items-center justify-between gap-2 pointer-events-auto">
          <div className="flex gap-2 overflow-x-auto py-1">
            {timers.map((t) => {
              const rem = computeRemainingSeconds(t, now);
              const isDone = t.state === 'finished' || rem === 0;
              return (
                <button
                  key={t.id}
                  onClick={() => setOpenDrawer(true)}
                  className={`flex items-center gap-2 px-3 py-2 rounded-full text-sm font-semibold shadow-md border ${
                    isDone
                      ? 'bg-amber-600 text-white border-amber-700 animate-pulse'
                      : 'bg-white text-[#1A241E] border-[#D7E0DA]'
                  }`}
                >
                  <TimerIcon className="w-4 h-4" />
                  <span className="truncate max-w-[110px]">{t.label}</span>
                  <span className="font-mono">{isDone ? 'FERTIG!' : formatTime(rem)}</span>
                </button>
              );
            })}
          </div>
          <button
            onClick={() => setOpenDrawer((v) => !v)}
            className="ml-auto flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#1F4235] text-white text-sm font-medium shadow-md"
            aria-label="Eieruhr öffnen"
          >
            <TimerIcon className="w-4 h-4" />
            <span>Eieruhr</span>
          </button>
        </div>
      </div>

      {/* Eieruhr-Drawer */}
      {openDrawer && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full max-w-lg rounded-t-2xl sm:rounded-2xl p-5 max-h-[88vh] overflow-y-auto shadow-xl space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-[#1A241E]">Eieruhr & Laufende Timer</h2>
              <button
                onClick={() => setOpenDrawer(false)}
                className="p-2 rounded-lg hover:bg-gray-100"
                aria-label="Schließen"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* 1-90 Minuten Control + Aufgabe */}
            <div className="p-3.5 rounded-2xl bg-[#F7F8F6] border border-[#DCE4DF] space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-gray-600 uppercase tracking-wide">
                  Neuer Timer (1–90 Min.)
                </span>
                <span className="text-lg font-bold text-[#1F4235] font-mono">{customMinutes} Min.</span>
              </div>

              <input
                type="range"
                min={1}
                max={90}
                value={customMinutes}
                onChange={(e) => setCustomMinutes(Number(e.target.value))}
                className="w-full accent-[#1F4235] min-h-0"
                aria-label="Minuten wählen (1 bis 90)"
              />

              <div className="flex gap-2">
                <input
                  type="text"
                  value={customLabel}
                  onChange={(e) => setCustomLabel(e.target.value)}
                  placeholder="Was macht dieser Timer? (z. B. Nudeln, Teig)"
                  className="flex-1 px-3 py-2 rounded-xl border border-gray-300 text-sm bg-white"
                />
                <button
                  onClick={handleStartCustom}
                  className="px-4 py-2 rounded-xl bg-[#1F4235] text-white font-bold text-sm shrink-0"
                >
                  Starten
                </button>
              </div>

              <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 pt-1">
                {PRESETS.map((m) => (
                  <button
                    key={m}
                    onClick={() => startNewTimer(customLabel.trim() || `Eieruhr ${m} Min.`, m * 60)}
                    className="py-2 px-2 rounded-xl bg-[#EEF3F0] hover:bg-[#DCE7E0] text-[#1F4235] font-semibold text-xs min-h-0"
                  >
                    {m} Min
                  </button>
                ))}
              </div>
            </div>

            {/* Laufende Timer */}
            {timers.length === 0 ? (
              <p className="text-sm text-gray-500 text-center py-3">Aktuell laufen keine Timer.</p>
            ) : (
              <div className="space-y-3">
                {timers.map((t) => {
                  const rem = computeRemainingSeconds(t, now);
                  const isDone = t.state === 'finished' || rem === 0;
                  const remMins = Math.max(1, Math.ceil(rem / 60));
                  return (
                    <div
                      key={t.id}
                      className={`p-3.5 rounded-xl border ${
                        isDone ? 'bg-amber-50 border-amber-400' : 'bg-[#F7F8F6] border-[#E0E7E2]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-2">
                        {editingTimerId === t.id ? (
                          <div className="flex items-center gap-1.5 flex-1">
                            <input
                              type="text"
                              value={editingTimerLabel}
                              onChange={(e) => setEditingTimerLabel(e.target.value)}
                              className="flex-1 px-2.5 py-1 rounded-lg border border-gray-300 text-sm bg-white min-h-0"
                            />
                            <button
                              onClick={() => saveTimerLabel(t.id)}
                              className="p-1.5 rounded-lg bg-[#1F4235] text-white min-h-0"
                              aria-label="Name speichern"
                            >
                              <Check className="w-4 h-4" />
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() => {
                              setEditingTimerId(t.id);
                              setEditingTimerLabel(t.label);
                            }}
                            className="font-semibold text-[#1A241E] text-left hover:underline min-h-0"
                            title="Antippen, um Aufgabe umzubenennen"
                          >
                            {t.label} ✎
                          </button>
                        )}
                        <span className="font-mono text-xl font-bold text-[#1F4235]">
                          {isDone ? '00:00' : formatTime(rem)}
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {isDone ? (
                          <button
                            onClick={() => dismissTimer(t.id)}
                            className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-amber-600 text-white font-semibold text-sm"
                          >
                            <Bell className="w-4 h-4" /> Alarm bestätigen
                          </button>
                        ) : (
                          <>
                            <button
                              onClick={() => togglePause(t)}
                              className="flex items-center gap-1 px-3 py-2 rounded-lg bg-white border border-gray-200 text-sm font-medium min-h-0"
                            >
                              {t.state === 'paused' ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                              {t.state === 'paused' ? 'Weiter' : 'Pause'}
                            </button>
                            <button
                              onClick={() => addMinutes(t, 1)}
                              className="flex items-center gap-1 px-3 py-2 rounded-lg bg-white border border-gray-200 text-sm font-medium min-h-0"
                            >
                              <Plus className="w-3.5 h-3.5" /> 1m
                            </button>
                            <button
                              onClick={() => addMinutes(t, 5)}
                              className="flex items-center gap-1 px-3 py-2 rounded-lg bg-white border border-gray-200 text-sm font-medium min-h-0"
                            >
                              <Plus className="w-3.5 h-3.5" /> 5m
                            </button>
                            <button
                              onClick={() => openIosShortcutTimer(remMins)}
                              className="flex items-center gap-1 px-2.5 py-2 rounded-lg bg-white border border-gray-200 text-xs font-medium text-[#1F4235] min-h-0"
                              title="An nativen iOS-Geräte-Timer (Kurzbefehl 'RezeptTimer') übergeben"
                            >
                              <ExternalLink className="w-3.5 h-3.5" /> iOS-Uhr
                            </button>
                            <button
                              onClick={() => dismissTimer(t.id)}
                              className="ml-auto flex items-center gap-1 px-2.5 py-2 rounded-lg text-red-700 hover:bg-red-50 text-sm min-h-0"
                            >
                              <RotateCcw className="w-4 h-4" /> Stopp
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Alarm-Sound */}
            <div className="p-3.5 rounded-2xl bg-[#F7F8F6] border border-[#DCE4DF] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-gray-600 uppercase tracking-wide flex items-center gap-1.5">
                  <Music className="w-3.5 h-3.5" /> Alarm-Ton
                </span>
                <button
                  onClick={() => playAlarmSound(soundType, customLabel || 'Test-Timer')}
                  className="flex items-center gap-1 text-xs font-semibold text-[#1F4235] hover:underline min-h-0"
                >
                  <Volume2 className="w-3.5 h-3.5" /> Testen
                </button>
              </div>
              <select
                value={soundType}
                onChange={(e) => handleSoundChange(e.target.value as AlarmSoundType)}
                className="w-full px-3 py-2 rounded-xl border border-gray-300 text-sm bg-white min-h-0"
              >
                <option value="beep">Klassischer Piepton</option>
                <option value="gong">Sanfter Gong</option>
                <option value="bell">Küchenwecker-Glocke</option>
                <option value="tts">Sprachansage („Timer abgelaufen…“)</option>
              </select>
            </div>

            {/* iOS-Hinweis */}
            <div className="text-xs text-gray-500 space-y-1">
              <p>
                <strong>iPhone/iPad Geräte-Timer:</strong> Web-Apps dürfen die Apple-Uhr-App nicht direkt ohne
                Rückfrage starten. Über den Button <strong>„iOS-Uhr“</strong> kannst du die Restzeit an einen Apple
                Kurzbefehl namens <code>RezeptTimer</code> übergeben.{' '}
                <button
                  onClick={() => setShowIosHelp((v) => !v)}
                  className="underline text-[#1F4235] font-medium min-h-0"
                >
                  {showIosHelp ? 'Anleitung ausblenden' : 'Kurzanleitung'}
                </button>
              </p>
              {showIosHelp && (
                <p className="p-2.5 rounded-xl bg-[#EEF3F0] text-[#1F4235]">
                  In der Apple-App „Kurzbefehle“ einmalig einen Kurzbefehl namens <strong>RezeptTimer</strong>{' '}
                  anlegen mit der Aktion <em>„Timer starten für [Kurzbefehlseingabe] Minuten“</em>. Danach startet
                  jeder Tipp auf „iOS-Uhr“ den echten System-Timer inkl. Sperrbildschirm.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {iosSilentPopup && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setIosSilentPopup(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-sm w-full p-5 space-y-3.5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 text-amber-800">
                <Bell className="w-5 h-5 shrink-0 text-amber-600" />
                <h3 className="font-bold text-base">iPhone/iPad: Lautlos-Hinweis</h3>
              </div>
              <button
                type="button"
                onClick={() => setIosSilentPopup(null)}
                className="p-1 rounded-lg text-gray-400 hover:text-gray-700 min-h-0"
                aria-label="Schließen"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm text-gray-700 leading-relaxed">
              Die Eieruhr <strong>„{iosSilentPopup.label}“</strong> läuft. Der Browser kann nicht erkennen, ob dein
              Gerät auf <strong>Lautlos</strong> steht — bei aktivem Stummschalter oder gesperrtem Bildschirm spielt iOS
              ggf. keinen Ton ab.
            </p>
            <label className="flex items-center gap-2 text-xs text-gray-600 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={dontShowIosHint}
                onChange={(e) => setDontShowIosHint(e.target.checked)}
                className="rounded border-gray-300 text-[#1F4235] focus:ring-[#1F4235]"
              />
              Diesen Hinweis nicht mehr anzeigen
            </label>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => playAlarmSound(soundType, iosSilentPopup.label)}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-gray-300 text-xs font-semibold text-gray-700 hover:bg-gray-50 min-h-0"
              >
                <Volume2 className="w-3.5 h-3.5" /> Ton testen
              </button>
              <button
                type="button"
                onClick={() => {
                  if (dontShowIosHint) {
                    localStorage.setItem(IOS_SILENT_HINT_HIDDEN_KEY, '1');
                  }
                  setIosSilentPopup(null);
                }}
                className="px-4 py-2 rounded-xl bg-[#1F4235] text-white text-xs font-semibold hover:bg-[#2A5746] min-h-0"
              >
                OK, verstanden
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
