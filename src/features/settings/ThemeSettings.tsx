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

  return (
    <SettingsRow
      title="Appearance"
      description={<>Choose a theme, font, and the app zoom. System follows your operating system setting.</>}
    >
      <div>
        <div
          role="radiogroup"
          aria-label="Theme"
          className="flex w-fit gap-1 rounded-md border border-border bg-muted p-0.5"
        >
          {THEME_OPTIONS.map(({ value, label, icon: Icon }) => {
            const selected = preference === value;
            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => selectTheme(value)}
                className={`inline-flex h-8 items-center gap-1.5 rounded px-3 text-sm font-medium ${
                  selected
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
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
          className="mt-3 flex w-fit gap-1 rounded-md border border-border bg-muted p-0.5"
        >
          {FRAME_COLORS.map(({ value, label, swatch }) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={frame === value}
              onClick={() => selectFrame(value)}
              className={`inline-flex h-8 items-center gap-1.5 rounded px-3 text-sm font-medium ${
                frame === value
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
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
          className="mt-3 flex w-fit flex-wrap gap-1 rounded-md border border-border bg-muted p-0.5"
        >
          {UI_FONTS.map(({ value, label, family }) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={font === value}
              onClick={() => selectFont(value)}
              style={{ fontFamily: `${family}, system-ui, sans-serif` }}
              className={`inline-flex h-8 items-center rounded px-3 text-sm font-medium ${
                font === value
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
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
          className="mt-3 flex w-fit gap-1 rounded-md border border-border bg-muted p-0.5"
        >
          {UI_SCALE_LEVELS.map((level) => (
            <button
              key={level}
              type="button"
              role="radio"
              aria-checked={scale === level}
              onClick={() => setUiScale(level)}
              className={`inline-flex h-8 items-center rounded px-3 text-sm font-medium ${
                scale === level
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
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
