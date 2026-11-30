/** Neon Cyber theme ornaments: screen frame, "///" slashes, gamepad and the "Ayo Ramein Live-nya!" script. Sits under the game layers. */
export function CyberDecor() {
  const slashes = (color: string) => (
    <div className="flex gap-2" aria-hidden>
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className="block h-[34px] w-[12px] -skew-x-[30deg]" style={{ background: color, boxShadow: `0 0 12px ${color}` }} />
      ))}
    </div>
  );
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden>
      <div
        className="absolute inset-[18px] border-2"
        style={{
          borderColor: "rgb(63 40 232 / 0.5)",
          boxShadow: "0 0 18px rgb(113 17 176 / 0.6), inset 0 0 18px rgb(15 90 192 / 0.3)",
          clipPath: "polygon(60px 0, 100% 0, 100% calc(100% - 60px), calc(100% - 60px) 100%, 0 100%, 0 60px)",
        }}
      />
      <div className="absolute left-[40px] top-[150px]">{slashes("#a33ff9")}</div>
      <div className="absolute bottom-[40px] left-[60px]">{slashes("#2f5fe0")}</div>
      <div className="absolute bottom-[40px] right-[60px]">{slashes("#a33ff9")}</div>
      <div className="absolute bottom-[150px] left-[70px] flex w-[380px] flex-col items-start gap-3">
        <svg viewBox="0 0 120 80" className="h-[130px] w-[195px]" style={{ filter: "drop-shadow(0 0 8px #e040fb) drop-shadow(0 0 18px #a855f7)" }}>
          <path
            d="M30 14h60c14 0 22 10 25 26l4 20c2 12-10 18-18 9l-10-11H29L19 69c-8 9-20 3-18-9l4-20C8 24 16 14 30 14z"
            fill="none"
            stroke="#ff7ae6"
            strokeWidth="4"
            strokeLinejoin="round"
          />
          <path d="M30 32v16M22 40h16" stroke="#3f6bff" strokeWidth="4" strokeLinecap="round" />
          <circle cx="86" cy="34" r="4" fill="#3f6bff" />
          <circle cx="96" cy="44" r="4" fill="#ff7ae6" />
          <circle cx="76" cy="44" r="4" fill="#ff7ae6" />
          <circle cx="86" cy="54" r="4" fill="#3f6bff" />
        </svg>
        <div className="cy-script -rotate-12 text-[64px] leading-[0.95]">
          Ayo
          <br />
          Ramein
          <br />
          Live-nya!
        </div>
      </div>
    </div>
  );
}
