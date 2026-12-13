import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, List, Pause, Play, Sparkles, Square, Timer as TimerIcon, Volume2, X } from 'lucide-react';
import type { Recipe } from '@rezepte/shared';
import { searchWebImagesForDish } from '../utils/imageSearch';
import { buildRecipeImageSearchQuery, normalizeIngredientKey } from '../utils/ingredientHelper';
import { startNewTimer } from './TimerBar';

interface CookModeProps {
  recipe: Recipe;
  servings: number;
  recipePhotoUrl?: string;
  ingredientIcons?: Map<string, string>;
  onClose: () => void;
  onFinished: () => void;
}

const FLOAT_POSITIONS = [
  { top: '12%', left: '5%', size: 'w-16 h-16', duration: '20s', delay: '0s', dx: '120px', dy: '70px' },
  { top: '16%', right: '6%', size: 'w-20 h-20', duration: '24s', delay: '-5s', dx: '-130px', dy: '80px' },
  { top: '44%', left: '4%', size: 'w-14 h-14', duration: '22s', delay: '-9s', dx: '150px', dy: '-60px' },
  { top: '50%', right: '5%', size: 'w-16 h-16', duration: '26s', delay: '-3s', dx: '-140px', dy: '-70px' },
  { bottom: '20%', left: '8%', size: 'w-20 h-20', duration: '23s', delay: '-13s', dx: '110px', dy: '-90px' },
  { bottom: '22%', right: '10%', size: 'w-14 h-14', duration: '19s', delay: '-7s', dx: '-110px', dy: '-80px' },
  { top: '68%', left: '22%', size: 'w-14 h-14', duration: '25s', delay: '-15s', dx: '90px', dy: '-100px' },
  { top: '15%', left: '30%', size: 'w-14 h-14', duration: '21s', delay: '-10s', dx: '100px', dy: '95px' },
];

export function CookMode({ recipe, servings, recipePhotoUrl, ingredientIcons, onClose, onFinished }: CookModeProps) {
  const [stepIdx, setStepIdx] = useState(0);
  const [showIngredients, setShowIngredients] = useState(false);
  const [fontScale, setFontScale] = useState<'normal' | 'gross' | 'sehr-gross'>('gross');
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [ambientLevel, setAmbientLevel] = useState<0 | 1 | 2 | 3>(1);
  const [bgPhotos, setBgPhotos] = useState<string[]>(() => (recipePhotoUrl ? [recipePhotoUrl] : []));
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [speechState, setSpeechState] = useState<'idle' | 'speaking' | 'paused'>('idle');
  const touchStartX = useRef<number | null>(null);

  // Lade ruhige Rezeptbilder aus dem Netz für den Hintergrund (bis zu 12 verschiedene)
  useEffect(() => {
    let cancelled = false;
    if (!navigator.onLine) return;
    const searchQuery = buildRecipeImageSearchQuery(recipe);
    searchWebImagesForDish(searchQuery, { limit: 12 })
      .then((results) => {
        if (cancelled) return;
        const urls = results.map((r) => r.thumbUrl || r.fullUrl).filter(Boolean);
        const combined = Array.from(new Set([...(recipePhotoUrl ? [recipePhotoUrl] : []), ...urls]));
        if (combined.length > 0) setBgPhotos(combined);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [recipe.id, recipe.title, recipePhotoUrl]);

  // Sanfter Crossfade alle 8 Sekunden
  useEffect(() => {
    if (bgPhotos.length <= 1) return;
    const id = setInterval(() => {
      setActivePhotoIdx((i) => (i + 1) % bgPhotos.length);
    }, 8000);
    return () => clearInterval(id);
  }, [bgPhotos.length]);

  const floatingIngredients = useMemo(() => {
    if (!ingredientIcons) return [];
    const seen = new Set<string>();
    const list: Array<{ key: string; url: string }> = [];
    for (const ing of recipe.ingredients) {
      const k = normalizeIngredientKey(ing.name);
      const url = ingredientIcons.get(k);
      if (url && !seen.has(k)) {
        seen.add(k);
        list.push({ key: k, url });
        if (list.length >= FLOAT_POSITIONS.length) break;
      }
    }
    return list;
  }, [recipe.ingredients, ingredientIcons]);

  // Screen Wake Lock API (FR-601)
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    const requestLock = async () => {
      try {
        if ('wakeLock' in navigator) {
          lock = await navigator.wakeLock.request('screen');
          setWakeLockActive(true);
        }
      } catch {
        setWakeLockActive(false);
      }
    };
    requestLock();
    const onVis = () => {
      if (document.visibilityState === 'visible') requestLock();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      lock?.release().catch(() => {});
    };
  }, []);

  const steps = recipe.steps;
  const currentStep = steps[stepIdx];
  const baseServings = recipe.servings || 4;
  const factor = servings / baseServings;

  const fontSizeClass =
    fontScale === 'sehr-gross'
      ? 'text-[24pt] leading-snug'
      : fontScale === 'gross'
        ? 'text-[20pt] leading-snug'
        : 'text-[18pt] leading-normal';

  // Sprachausgabe beim Schrittwechsel oder Schließen sauber zurücksetzen
  useEffect(() => {
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    setSpeechState('idle');
    return () => {
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    };
  }, [stepIdx]);

  const toggleSpeakStep = () => {
    if (!currentStep || !('speechSynthesis' in window)) return;
    const synth = window.speechSynthesis;

    if (speechState === 'speaking') {
      synth.pause();
      setSpeechState('paused');
      return;
    }
    if (speechState === 'paused') {
      synth.resume();
      setSpeechState('speaking');
      return;
    }

    synth.cancel();
    const utter = new SpeechSynthesisUtterance(currentStep.text);
    utter.lang = 'de-AT';
    utter.onend = () => setSpeechState('idle');
    utter.onerror = () => setSpeechState('idle');
    setSpeechState('speaking');
    synth.speak(utter);
  };

  const stopSpeakStep = () => {
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    setSpeechState('idle');
  };

  return (
    <div
      className="fixed inset-0 z-40 bg-[#13261F] text-[#F7F8F6] flex flex-col overflow-hidden"
      onTouchStart={(e) => {
        touchStartX.current = e.touches[0].clientX;
      }}
      onTouchEnd={(e) => {
        if (touchStartX.current === null) return;
        const dx = e.changedTouches[0].clientX - touchStartX.current;
        if (dx < -50 && stepIdx < steps.length - 1) setStepIdx((i) => i + 1);
        if (dx > 50 && stepIdx > 0) setStepIdx((i) => i - 1);
        touchStartX.current = null;
      }}
    >
      {/* Ruhige Hintergrund-Komposition (Rezeptbilder + schwebende Zutaten) */}
      {ambientLevel > 0 && (
        <div className="absolute inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
          {bgPhotos.map((src, idx) => (
            <img
              key={src}
              src={src}
              alt=""
              className={`absolute inset-0 w-full h-full object-cover animate-cook-kenburns transition-opacity duration-[2200ms] ${
                ambientLevel === 1 ? 'blur-[1px]' : ambientLevel === 2 ? 'blur-[0.5px]' : ''
              } ${
                idx === activePhotoIdx
                  ? ambientLevel === 1
                    ? 'opacity-45'
                    : ambientLevel === 2
                      ? 'opacity-65'
                      : 'opacity-85'
                  : 'opacity-0'
              }`}
            />
          ))}
          <div
            className={`absolute inset-0 bg-gradient-to-b ${
              ambientLevel === 1
                ? 'from-[#13261F]/65 via-[#13261F]/40 to-[#10201A]/75'
                : ambientLevel === 2
                  ? 'from-[#13261F]/50 via-[#13261F]/25 to-[#10201A]/60'
                  : 'from-[#13261F]/35 via-[#13261F]/15 to-[#10201A]/45'
            }`}
          />

          {floatingIngredients.map((item, idx) => {
            const pos = FLOAT_POSITIONS[idx];
            return (
              <div
                key={item.key}
                style={{
                  top: pos.top,
                  bottom: pos.bottom,
                  left: pos.left,
                  right: pos.right,
                  animationDuration: pos.duration,
                  animationDelay: pos.delay,
                  ['--dx' as string]: pos.dx,
                  ['--dy' as string]: pos.dy,
                }}
                className={`absolute ${pos.size} rounded-full overflow-hidden border border-white/25 shadow-lg animate-cook-float`}
              >
                <img src={item.url} alt="" className="w-full h-full object-cover" />
              </div>
            );
          })}
        </div>
      )}

      {/* Kopfzeile */}
      <header className="relative z-10 flex items-center justify-between px-4 py-3 border-b border-white/15 bg-[#13261F]/60 backdrop-blur-xs">
        <div className="min-w-0">
          <p className="text-xs text-[#A7C4B5] uppercase tracking-wider">
            Schritt {stepIdx + 1} von {Math.max(1, steps.length)} {wakeLockActive ? '• Display bleibt an' : ''}
          </p>
          <h1 className="text-base font-bold truncate">{recipe.title}</h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setAmbientLevel((l) => ((l + 1) % 4) as 0 | 1 | 2 | 3)}
            className={`flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-bold ${
              ambientLevel > 0 ? 'bg-white/15 text-[#A7C4B5]' : 'bg-white/5 text-white/50'
            }`}
            title="Hintergrund-Durchsicht: Aus / Stufe 1 / Stufe 2 / Stufe 3"
            aria-label="Hintergrund-Durchsicht umschalten"
          >
            <Sparkles className="w-4 h-4" />
            <span>{ambientLevel === 0 ? 'Aus' : ambientLevel}</span>
          </button>
          <button
            onClick={() =>
              setFontScale((f) => (f === 'normal' ? 'gross' : f === 'gross' ? 'sehr-gross' : 'normal'))
            }
            className="px-3 py-2 rounded-xl bg-white/10 text-sm font-semibold"
          >
            Aa
          </button>
          <button
            onClick={onClose}
            className="p-2.5 rounded-xl bg-white/10 hover:bg-white/20"
            aria-label="Kochmodus verlassen"
          >
            <X className="w-6 h-6" />
          </button>
        </div>
      </header>

      {/* Schritt-Inhalt */}
      <main className="relative z-10 flex-1 min-h-0 overflow-y-auto px-5 py-6 flex flex-col max-w-2xl mx-auto w-full">
        {currentStep ? (
          <div className="space-y-6 my-auto pb-4">
            <p className={`${fontSizeClass} font-medium max-w-[45ch] drop-shadow-[0_2px_10px_rgba(0,0,0,0.95)]`}>
              {currentStep.text}
            </p>

            <div className="flex flex-wrap gap-3">
              {currentStep.durationSuggestionSeconds && (
                <button
                  onClick={() =>
                    startNewTimer(
                      `${recipe.title.slice(0, 18)} (S.${stepIdx + 1})`,
                      currentStep.durationSuggestionSeconds!,
                      recipe.id
                    )
                  }
                  className="flex items-center gap-2 px-5 py-3.5 rounded-2xl bg-amber-500 text-black font-bold text-base shadow-lg"
                >
                  <TimerIcon className="w-5 h-5" />
                  Timer starten: {Math.round(currentStep.durationSuggestionSeconds / 60)} Min.
                </button>
              )}
              <button
                onClick={toggleSpeakStep}
                className={`flex items-center gap-2 px-4 py-3.5 rounded-2xl font-medium text-base ${
                  speechState === 'speaking'
                    ? 'bg-[#3D8B6E] text-white'
                    : speechState === 'paused'
                      ? 'bg-amber-500 text-black font-semibold'
                      : 'bg-white/10 text-white'
                }`}
              >
                {speechState === 'speaking' ? (
                  <>
                    <Pause className="w-5 h-5" /> Pausieren
                  </>
                ) : speechState === 'paused' ? (
                  <>
                    <Play className="w-5 h-5" /> Weiterlesen
                  </>
                ) : (
                  <>
                    <Volume2 className="w-5 h-5" /> Vorlesen
                  </>
                )}
              </button>
              {speechState !== 'idle' && (
                <button
                  onClick={stopSpeakStep}
                  className="flex items-center gap-1.5 px-4 py-3.5 rounded-2xl bg-white/10 text-white font-medium text-base"
                  aria-label="Vorlesen stoppen"
                >
                  <Square className="w-4 h-4" /> Stopp
                </button>
              )}
            </div>
          </div>
        ) : (
          <p className="text-xl">Keine Zubereitungsschritte vorhanden.</p>
        )}
      </main>

      {/* Einblendbare Zutatenliste */}
      {showIngredients && (
        <div className="relative z-10 bg-[#1B352B]/95 backdrop-blur-sm border-t border-white/20 max-h-[42vh] overflow-y-auto px-5 py-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-bold text-base text-[#A7C4B5]">Zutaten ({servings} Portionen)</h2>
            <button onClick={() => setShowIngredients(false)} className="text-sm underline">
              Ausblenden
            </button>
          </div>
          <ul className="space-y-2 text-base">
            {recipe.ingredients.map((ing) => {
              const scaledQty =
                ing.quantity !== undefined ? Math.round(ing.quantity * factor * 100) / 100 : undefined;
              return (
                <li key={ing.id} className="flex gap-2">
                  <span className="font-semibold text-[#A7C4B5] min-w-[75px]">
                    {scaledQty !== undefined ? `${scaledQty} ${ing.unit ?? ''}` : ing.displayQuantity ?? ''}
                  </span>
                  <span>{ing.name}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Große Navigation unten */}
      <footer className="relative z-10 px-4 py-4 pb-20 border-t border-white/15 bg-[#10201A]/90 backdrop-blur-xs">
        <div className="max-w-2xl mx-auto flex items-center gap-3">
          <button
            onClick={() => setShowIngredients((s) => !s)}
            className="flex items-center gap-2 px-4 py-3.5 rounded-2xl bg-white/10 font-semibold text-base"
          >
            <List className="w-5 h-5" /> Zutaten
          </button>
          <button
            disabled={stepIdx === 0}
            onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
            className="flex-1 flex items-center justify-center gap-2 py-3.5 rounded-2xl bg-white/15 disabled:opacity-30 font-bold text-lg"
          >
            <ChevronLeft className="w-6 h-6" /> Zurück
          </button>
          {stepIdx < steps.length - 1 ? (
            <button
              onClick={() => setStepIdx((i) => Math.min(steps.length - 1, i + 1))}
              className="flex-1 flex items-center justify-center gap-2 py-3.5 rounded-2xl bg-[#3D8B6E] text-white font-bold text-lg"
            >
              Weiter <ChevronRight className="w-6 h-6" />
            </button>
          ) : (
            <button
              onClick={onFinished}
              className="flex-1 flex items-center justify-center gap-2 py-3.5 rounded-2xl bg-amber-500 text-black font-bold text-lg"
            >
              Fertig!
            </button>
          )}
        </div>
      </footer>
    </div>
  );
}
