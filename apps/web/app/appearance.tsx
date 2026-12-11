"use client";

import { useSyncExternalStore } from "react";
import { Monitor, Moon, Sun } from "lucide-react";

export const themeStorageKey = "anchor-appearance-v1";
const themeChangeEvent = "anchor-appearance-change";
const choices = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
] as const;
type Theme = (typeof choices)[number]["value"];

function snapshot(): Theme {
  const choice = document.documentElement.dataset.theme;
  return choice === "light" || choice === "dark" ? choice : "system";
}
const serverSnapshot = (): Theme => "system";

function subscribe(update: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== themeStorageKey && event.key !== null) return;
    apply(event.newValue === "light" || event.newValue === "dark" ? event.newValue : "system");
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(themeChangeEvent, update);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(themeChangeEvent, update);
  };
}

function apply(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  window.dispatchEvent(new Event(themeChangeEvent));
}

export function ThemePicker({ compact = false }: { compact?: boolean }) {
  const theme = useSyncExternalStore(subscribe, snapshot, serverSnapshot);

  return (
    <div className={compact ? "theme-picker theme-picker-compact" : "theme-picker"} role="group" aria-label={compact ? "Quick appearance" : "Appearance options"}>
      {choices.map(({ value, label, icon: Icon }) => (
        <button key={value} type="button" aria-pressed={theme === value} aria-label={label}
          onClick={() => {
            apply(value);
            try { localStorage.setItem(themeStorageKey, value); } catch { /* The current page still uses the selected theme. */ }
          }}>
          <Icon size={15} aria-hidden="true" /><span>{label}</span>
        </button>
      ))}
    </div>
  );
}
