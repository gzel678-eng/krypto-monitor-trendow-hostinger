import React, { useEffect, useRef, useState } from "react";
import { Check, Palette, Sun, Moon } from "lucide-react";
import { THEMES, ThemeId, getThemeDefinition } from "../utils/themes";

interface ThemeSelectorProps {
  currentTheme: ThemeId;
  onSelectTheme: (themeId: ThemeId) => void;
}

export const ThemeSelector: React.FC<ThemeSelectorProps> = ({
  currentTheme,
  onSelectTheme,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const activeTheme = getThemeDefinition(currentTheme);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border bg-slate-900 hover:bg-slate-800 border-slate-700/80 text-slate-200 transition cursor-pointer"
        title={`Szata graficzna: ${activeTheme.name}`}
        aria-expanded={open}
        aria-haspopup="listbox"
      >
        <Palette className="w-4 h-4 text-cyan-400" />
        <span className="hidden lg:inline text-xs font-medium max-w-[115px] truncate">
          {activeTheme.name}
        </span>
        <span className="flex items-center -space-x-1">
          <span
            className="w-2.5 h-2.5 rounded-full border border-slate-950"
            style={{ backgroundColor: activeTheme.swatches[2] }}
          />
          <span
            className="w-2.5 h-2.5 rounded-full border border-slate-950"
            style={{ backgroundColor: activeTheme.swatches[3] }}
          />
        </span>
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Wybór szaty graficznej"
          className="absolute right-0 mt-2 w-72 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl p-2 z-50 animate-fade-in"
        >
          <div className="px-2.5 py-1.5 mb-1 border-b border-slate-800 flex items-center justify-between">
            <span className="text-[11px] font-mono uppercase tracking-wider text-slate-400 font-semibold">
              Szata graficzna (Google / Gemini)
            </span>
            {activeTheme.isLight ? (
              <Sun className="w-3.5 h-3.5 text-amber-400" />
            ) : (
              <Moon className="w-3.5 h-3.5 text-cyan-400" />
            )}
          </div>

          <div className="space-y-1 max-h-80 overflow-y-auto custom-scrollbar">
            {THEMES.map((theme) => {
              const isSelected = theme.id === currentTheme;
              return (
                <button
                  key={theme.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    onSelectTheme(theme.id);
                    setOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-lg text-left transition cursor-pointer ${
                    isSelected
                      ? "bg-cyan-950/70 border border-cyan-500/40 text-slate-100"
                      : "hover:bg-slate-800/80 border border-transparent text-slate-300"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className="w-8 h-8 rounded-lg border border-slate-700/70 shrink-0 grid grid-cols-2 grid-rows-2 overflow-hidden shadow-sm"
                      aria-hidden="true"
                    >
                      <span style={{ backgroundColor: theme.swatches[0] }} />
                      <span style={{ backgroundColor: theme.swatches[1] }} />
                      <span style={{ backgroundColor: theme.swatches[2] }} />
                      <span style={{ backgroundColor: theme.swatches[3] }} />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate flex items-center gap-1.5">
                        {theme.name}
                        {theme.isLight && (
                          <span className="text-[9px] font-mono px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-400 border border-amber-500/30">
                            JASNY
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate">
                        {theme.subtitle}
                      </div>
                    </div>
                  </div>
                  {isSelected && <Check className="w-4 h-4 text-cyan-400 shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
