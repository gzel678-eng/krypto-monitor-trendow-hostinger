export type ThemeId =
  | "gemini-dark"
  | "gemini-nebula"
  | "google-slate"
  | "gemini-emerald"
  | "google-light"
  | "classic-slate";

export interface ThemeDefinition {
  id: ThemeId;
  name: string;
  subtitle: string;
  isLight: boolean;
  swatches: [string, string, string, string];
  chart: {
    background: string;
    textColor: string;
    gridColor: string;
    separatorColor: string;
    separatorHoverColor: string;
  };
}

export const THEME_STORAGE_KEY = "kryptotrends_theme";
export const THEME_CHANGE_EVENT = "kryptotrends-theme-change";
export const DEFAULT_THEME_ID: ThemeId = "gemini-dark";

export const THEMES: ThemeDefinition[] = [
  {
    id: "gemini-dark",
    name: "Gemini Midnight",
    subtitle: "Ciemny błękit i fiolet Gemini",
    isLight: false,
    swatches: ["#0E1117", "#1B1F2A", "#8AB4F8", "#C58AF9"],
    chart: {
      background: "#090B10",
      textColor: "#9AA0A6",
      gridColor: "rgba(138, 180, 248, 0.08)",
      separatorColor: "rgba(60, 64, 67, 0.7)",
      separatorHoverColor: "rgba(138, 180, 248, 0.55)",
    },
  },
  {
    id: "gemini-nebula",
    name: "Gemini Nebula",
    subtitle: "Głęboki odcień fioletu AI",
    isLight: false,
    swatches: ["#0D0A1A", "#1B1633", "#C084FC", "#60A5FA"],
    chart: {
      background: "#080612",
      textColor: "#A5A3C2",
      gridColor: "rgba(192, 132, 252, 0.09)",
      separatorColor: "rgba(76, 61, 128, 0.65)",
      separatorHoverColor: "rgba(192, 132, 252, 0.55)",
    },
  },
  {
    id: "google-slate",
    name: "Google Material Dark",
    subtitle: "Neutralny grafit i akcenty Google",
    isLight: false,
    swatches: ["#121316", "#1E1F24", "#4285F4", "#34A853"],
    chart: {
      background: "#0D0E10",
      textColor: "#9AA0A6",
      gridColor: "rgba(255, 255, 255, 0.06)",
      separatorColor: "rgba(60, 64, 67, 0.7)",
      separatorHoverColor: "rgba(66, 133, 244, 0.55)",
    },
  },
  {
    id: "gemini-emerald",
    name: "Google Finance Teal",
    subtitle: "Ciemny szmaragd i zieleń rynkowa",
    isLight: false,
    swatches: ["#081412", "#112420", "#34A853", "#2DD4BF"],
    chart: {
      background: "#050E0C",
      textColor: "#8FA8A3",
      gridColor: "rgba(45, 212, 191, 0.08)",
      separatorColor: "rgba(31, 61, 54, 0.75)",
      separatorHoverColor: "rgba(52, 168, 83, 0.55)",
    },
  },
  {
    id: "google-light",
    name: "Google Daylight",
    subtitle: "Jasny motyw Google Workspace",
    isLight: true,
    swatches: ["#F8F9FA", "#FFFFFF", "#1A73E8", "#1E8E3E"],
    chart: {
      background: "#FFFFFF",
      textColor: "#5F6368",
      gridColor: "rgba(60, 64, 67, 0.1)",
      separatorColor: "rgba(218, 220, 224, 0.9)",
      separatorHoverColor: "rgba(26, 115, 232, 0.55)",
    },
  },
  {
    id: "classic-slate",
    name: "Krypto Classic",
    subtitle: "Oryginalny granatowy motyw",
    isLight: false,
    swatches: ["#0F172A", "#1E293B", "#38BDF8", "#10B981"],
    chart: {
      background: "#020617",
      textColor: "#94A3B8",
      gridColor: "rgba(30, 41, 59, 0.2)",
      separatorColor: "rgba(30, 41, 59, 0.7)",
      separatorHoverColor: "rgba(56, 189, 248, 0.5)",
    },
  },
];

export function isValidThemeId(value: string | null | undefined): value is ThemeId {
  return THEMES.some((theme) => theme.id === value);
}

export function getStoredThemeId(): ThemeId {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    if (isValidThemeId(stored)) {
      return stored;
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
  return DEFAULT_THEME_ID;
}

export function getThemeDefinition(id?: ThemeId): ThemeDefinition {
  const targetId = id ?? getStoredThemeId();
  return THEMES.find((theme) => theme.id === targetId) ?? THEMES[0];
}

export function applyTheme(id: ThemeId): ThemeDefinition {
  const theme = getThemeDefinition(id);
  if (typeof document !== "undefined") {
    document.documentElement.dataset.theme = theme.id;
    document.documentElement.style.colorScheme = theme.isLight ? "light" : "dark";
  }
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme.id);
  } catch {
    // Ignore storage errors
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent<ThemeDefinition>(THEME_CHANGE_EVENT, { detail: theme }));
  }
  return theme;
}
