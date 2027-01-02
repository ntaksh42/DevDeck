import { useEffect, useState } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import {
  loadThemePreference,
  setThemePreference,
  THEME_CHANGED_EVENT,
  type ThemePreference,
} from "@/lib/theme";
import {
  loadUiScale,
  setUiScale,
  UI_SCALE_CHANGED_EVENT,
  UI_SCALE_LEVELS,
  type UiScale,
} from "@/lib/uiScale";
import {
  FRAME_COLORS,
  loadFrameColor,
  setFrameColor,
  type FrameColor,
} from "@/lib/frameColor";
import { loadUiFont, setUiFont, UI_FONTS, type UiFont } from "@/lib/uiFont";
import { SEGMENT_GROUP, segmentClass } from "@/components/segmentedFilter";
import { SettingsRow } from './SettingsRow';

const THEME_OPTIONS: { value: ThemePreference; label: string; icon: typeof Sun }[] = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
];

export function ThemeSettings() {
  const [preference, setPreference] = useState<ThemePreference>(loadThemePreference);

  // Reflect changes made elsewhere (e.g. OS scheme follow) without re-reading.
  useEffect(() => {
    function onThemeChanged() {
      setPreference(loadThemePreference());
    }
    window.addEventListener(THEME_CHANGED_EVENT, onThemeChanged);
    return () => window.removeEventListener(THEME_CHANGED_EVENT, onThemeChanged);
  }, []);

  const [scale, setScale] = useState<UiScale>(loadUiScale);

  // The zoom shortcuts change the scale outside this panel.
  useEffect(() => {
    function onScaleChanged() {
      setScale(loadUiScale());
    }
    window.addEventListener(UI_SCALE_CHANGED_EVENT, onScaleChanged);
    return () => window.removeEventListener(UI_SCALE_CHANGED_EVENT, onScaleChanged);
  }, []);

  const [frame, setFrame] = useState<FrameColor>(loadFrameColor);
  function selectFrame(next: FrameColor) {
    setFrame(next);
    setFrameColor(next);
  }

  const [font, setFont] = useState<UiFont>(loadUiFont);
  function selectFont(next: UiFont) {
    setFont(next);
    setUiFont(next);
  }

  function selectTheme(next: ThemePreference) {
    setPreference(next);
    setThemePreference(next);
  }

  function handleRadioKeyDown<T>(
    event: React.KeyboardEvent<HTMLDivElement>,
    values: readonly T[],
    current: T,
    onSelect: (next: T) => void,
  ) {
    const delta =
      event.key === "ArrowRight" || event.key === "ArrowDown"
        ? 1
        : event.key === "ArrowLeft" || event.key === "ArrowUp"
          ? -1
          : 0;
    if (!delta) return;
    event.preventDefault();
    const index = values.indexOf(current);
    const nextIndex = (index + delta + values.length) % values.length;
    onSelect(values[nextIndex]);
    const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]');
    buttons[nextIndex]?.focus();
  }

  return (
    <SettingsRow
      title="Appearance"
      description={<>Choose a theme, font, and the app zoom. System follows your operating system setting.</>}
    >
      <div>
        <div
          role="radiogroup"
          aria-label="Theme"
          onKeyDown={(e) => handleRadioKeyDown(e, THEME_OPTIONS.map((o) => o.value), preference, selectTheme)}
          className={`${SEGMENT_GROUP} w-fit`}
        >
          {THEME_OPTIONS.map(({ value, label, icon: Icon }) => {
            const selected = preference === value;
            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => selectTheme(value)}
                className={segmentClass(selected, "lg")}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {label}
              </button>
            );
          })}
        </div>

        <div
          role="radiogroup"
          aria-label="Navigation color"
          onKeyDown={(e) => handleRadioKeyDown(e, FRAME_COLORS.map((o) => o.value), frame, selectFrame)}
          className={`${SEGMENT_GROUP} mt-3 w-fit`}
        >
          {FRAME_COLORS.map(({ value, label, swatch }) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={frame === value}
              tabIndex={frame === value ? 0 : -1}
              onClick={() => selectFrame(value)}
              className={segmentClass(frame === value, "lg")}
            >
              <span
                aria-hidden="true"
                className={`h-3.5 w-3.5 rounded-sm border ${
                  frame === value ? "border-black/25 dark:border-slate-900/40" : "border-border"
                }`}
                style={{ backgroundColor: swatch }}
              />
              {label}
            </button>
          ))}
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          Navigation color: sidebar and header.
        </p>

        <div
          role="radiogroup"
          aria-label="Font"
          onKeyDown={(e) => handleRadioKeyDown(e, UI_FONTS.map((o) => o.value), font, selectFont)}
          className={`${SEGMENT_GROUP} mt-3 w-fit max-w-full flex-wrap`}
        >
          {UI_FONTS.map(({ value, label, family }) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={font === value}
              tabIndex={font === value ? 0 : -1}
              onClick={() => selectFont(value)}
              style={{ fontFamily: `${family}, system-ui, sans-serif` }}
              className={segmentClass(font === value, "lg")}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          Font: text across the app. Code and IDs keep the monospace font.
        </p>

        <div
          role="radiogroup"
          aria-label="UI scale"
          onKeyDown={(e) => handleRadioKeyDown(e, UI_SCALE_LEVELS, scale, setUiScale)}
          className={`${SEGMENT_GROUP} mt-3 w-fit`}
        >
          {UI_SCALE_LEVELS.map((level) => (
            <button
              key={level}
              type="button"
              role="radio"
              aria-checked={scale === level}
              tabIndex={scale === level ? 0 : -1}
              onClick={() => setUiScale(level)}
              className={segmentClass(scale === level, "lg")}
            >
              {level}%
            </button>
          ))}
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          Ctrl+= / Ctrl+- zoom, Ctrl+0 resets.
        </p>
      </div>
    </SettingsRow>
  );
}
