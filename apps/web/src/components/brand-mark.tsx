export function BrandMark({
  name,
  tone = "light",
  size = "md",
}: {
  name: string;
  tone?: "light" | "dark";
  size?: "sm" | "md";
}) {
  const textColor = tone === "dark" ? "text-canvas" : "text-charcoal";
  const ringStroke = tone === "dark" ? "#d9b68c" : "#7c5b34";
  const steamStroke = tone === "dark" ? "#faf8f4" : "#1f1d1a";
  const iconPx = size === "sm" ? 28 : 32;
  const iconSize = size === "sm" ? "h-7 w-7" : "h-8 w-8";
  const textSize = size === "sm" ? "text-xl" : "text-2xl";

  return (
    <span className="inline-flex items-center gap-2.5">
      <svg
        viewBox="0 0 32 32"
        width={iconPx}
        height={iconPx}
        fill="none"
        className={`${iconSize} shrink-0`}
        aria-hidden="true"
      >
        <circle cx="16" cy="16" r="14" stroke={ringStroke} strokeWidth="1.5" />
        <path
          d="M10.5 20.5h11M12.5 17c0-1.6 1.5-2.1 1.5-3.8 0-.9-.5-1.5-1-2M17.5 17c0-1.6 1.5-2.1 1.5-3.8 0-.9-.5-1.5-1-2"
          stroke={steamStroke}
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
      <span className={`type-display ${textSize} font-normal tracking-[-0.03em] ${textColor}`}>
        {name}
      </span>
    </span>
  );
}
