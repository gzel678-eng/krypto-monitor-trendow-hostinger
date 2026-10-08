import React from "react";

interface AssetIconProps {
  symbol: string;
  name?: string;
  isIndex?: boolean;
  isSelected?: boolean;
  isGpw?: boolean;
  size?: "sm" | "md" | "lg";
  className?: string;
}

export const AssetIcon: React.FC<AssetIconProps> = ({
  symbol,
  name,
  isIndex,
  isSelected = false,
  isGpw = false,
  size = "md",
  className = "",
}) => {
  const cleanSymbol = symbol.trim();
  const len = cleanSymbol.length;

  // Detect if this is an index based on prop or symbol pattern
  const isIndexAsset =
    isIndex ||
    cleanSymbol.toLowerCase().includes("wig") ||
    cleanSymbol.toLowerCase().includes("ncindex") ||
    cleanSymbol.toLowerCase().includes("index");

  // Determine size classes
  let sizeClass = "w-9 h-9";
  if (size === "sm") sizeClass = "w-7 h-7";
  if (size === "lg") sizeClass = "w-11 h-11";

  // Determine font size dynamically according to symbol character length
  let fontSizeClass = "text-xs font-bold";
  if (size === "sm") {
    if (len <= 3) fontSizeClass = "text-[9.5px] font-bold";
    else if (len <= 5) fontSizeClass = "text-[7.5px] font-extrabold tracking-tighter";
    else fontSizeClass = "text-[6.5px] font-extrabold tracking-tighter";
  } else if (size === "md") {
    if (len <= 3) fontSizeClass = "text-xs font-bold";
    else if (len === 4) fontSizeClass = "text-[10px] font-extrabold tracking-tighter";
    else if (len === 5) fontSizeClass = "text-[8.5px] font-extrabold tracking-tighter";
    else if (len === 6) fontSizeClass = "text-[7.2px] font-extrabold tracking-tighter";
    else fontSizeClass = "text-[6.5px] font-extrabold tracking-tighter";
  } else {
    // lg
    if (len <= 4) fontSizeClass = "text-sm font-bold";
    else if (len <= 6) fontSizeClass = "text-xs font-extrabold tracking-tighter";
    else fontSizeClass = "text-[9.5px] font-extrabold tracking-tighter";
  }

  // Determine background and border styling
  let colorStyle = "bg-slate-800 border-slate-700 text-slate-400 group-hover:text-slate-200";
  if (isIndexAsset) {
    if (isSelected) {
      colorStyle = "bg-emerald-950/80 border-emerald-400 text-emerald-300 shadow-[0_0_10px_rgba(16,185,129,0.25)]";
    } else {
      colorStyle = "bg-slate-800/90 border-slate-700/80 text-emerald-400 group-hover:text-emerald-300 group-hover:border-emerald-500/50";
    }
  } else if (isGpw) {
    if (isSelected) {
      colorStyle = "bg-emerald-950/70 border-emerald-500 text-emerald-300 shadow-[0_0_8px_rgba(16,185,129,0.15)]";
    } else {
      colorStyle = "bg-slate-800 border-slate-700 text-slate-300 group-hover:text-emerald-300 group-hover:border-slate-600";
    }
  } else {
    // Crypto
    if (isSelected) {
      colorStyle = "bg-indigo-950/70 border-indigo-500 text-indigo-300 shadow-[0_0_8px_rgba(99,102,241,0.15)]";
    } else {
      colorStyle = "bg-slate-800 border-slate-700 text-slate-400 group-hover:text-slate-200 group-hover:border-slate-600";
    }
  }

  return (
    <div
      className={`${sizeClass} shrink-0 flex items-center justify-center rounded-lg border font-mono select-none overflow-hidden transition-all duration-200 px-0.5 ${colorStyle} ${className}`}
      title={name ? `${name} (${cleanSymbol})` : cleanSymbol}
    >
      <span className={`w-full text-center px-0.5 max-w-full block leading-none overflow-hidden ${fontSizeClass}`}>
        {cleanSymbol}
      </span>
    </div>
  );
};
