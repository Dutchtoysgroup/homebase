/** De kap van het huisje volgt het pijltje in het Homebase-logo. Ook in het donker alleen effen vlakken. */
export function DayLandscape({ hour }: { hour: number }) {
  const night = hour < 6 || hour >= 18;
  return (
    <svg viewBox="0 0 360 112" fill="none" aria-hidden className="mw-landscape">
      {night ? (
        <g fill="var(--sky)">
          <path d="M253 9a19 19 0 1 0 22 24 20 20 0 0 1-22-24Z" />
          <path d="m285 19 1.7 5.3L292 26l-5.3 1.7L285 33l-1.7-5.3L278 26l5.3-1.7zM220 8l1.2 3.8L225 13l-3.8 1.2L220 18l-1.2-3.8L215 13l3.8-1.2z" />
        </g>
      ) : (
        <circle cx="256" cy="31" r="20" fill="var(--sky)" />
      )}
      <path d="M47 98q65-76 147-34c68-10 87-42 150 34Z" fill="var(--far)" />
      <path d="M14 101q68-53 164-12 98-50 178 12Z" fill="var(--hill)" />
      <path d="M86 89q76-32 174 1l41 11H47Z" fill="var(--field)" />
      <g stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M95 35q6-1 9 5 2-7 9-7m8-11q4-1 6 3 2-4 6-5" />
        <path d="M12 101h339M38 85q55-33 115-2m83 9q38-27 90-7" />
        <path d="M165 76V51l22-19h29l23 20h-7v25Z" fill="var(--paper)" />
        <path d="m159 53 28-24h30l27 24h-30l-27-23-27 23Z" fill="currentColor" />
        <path d="M208 49v27m-30 0V58h12v17m26-15h8v8h-8z" />
        <path d="M75 99q112-51 224 1" fill="var(--field)" />
        <path d="M175 76c34 7-51 11-27 24h47c-31-10 32-17-2-24" fill="var(--paper)" stroke="none" />
        <path d="M128 81V51m-12 20 12-29 12 29Zm140 10V63m-9 10 9-21 9 21Z" fill="currentColor" />
        <path d="M105 86V70m-8 9 8-20 8 20Zm182 3V65m-8 9 8-20 8 20Z" fill="var(--field)" />
        <path d="m46 100-4-7m5 7 3-10m261 10-2-6m3 6 5-9" />
      </g>
    </svg>
  );
}
