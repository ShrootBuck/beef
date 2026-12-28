export function Mark({ size = 34 }: { size?: number }) {
  return (
    <svg viewBox="2 2 36 36" width={size} height={size} aria-hidden="true">
      <path
        fill="#ff684c"
        d="M5 15A10 10 0 0 1 15 5h13L16 25H5l3-3Q5 19 5 15Z"
      />
      <path
        fill="#ab9bff"
        d="M35 25a10 10 0 0 1-10 10H12l12-20h11l-3 3q3 3 3 7Z"
      />
    </svg>
  );
}

export function Apple() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="21"
      height="21"
      aria-hidden="true"
      fill="currentColor"
    >
      <path d="M17.04 12.52c-.03-2.72 2.22-4.04 2.32-4.1-1.27-1.86-3.24-2.11-3.94-2.14-1.66-.18-3.26.99-4.1.99-.86 0-2.16-.97-3.56-.94-1.82.03-3.52 1.08-4.45 2.71-1.93 3.35-.49 8.26 1.35 10.96.92 1.32 1.99 2.79 3.4 2.74 1.36-.06 1.89-.87 3.54-.87 1.64 0 2.11.87 3.54.84 1.47-.03 2.39-1.33 3.28-2.66 1.06-1.52 1.48-3.03 1.5-3.11-.03-.01-2.85-1.09-2.88-4.42zM14.33 4.51c.75-.92 1.26-2.18 1.12-3.45-1.09.05-2.45.75-3.23 1.65-.69.8-1.31 2.11-1.15 3.33 1.22.09 2.48-.62 3.26-1.53z" />
    </svg>
  );
}

// Two overlapping families of curves with different phase and curvature.
export function Waves() {
  return (
    <div className="waves" aria-hidden="true">
      {["ember", "iris"].map((color, i) => (
        <svg
          key={color}
          aria-hidden="true"
          className={color}
          viewBox="0 0 800 700"
          preserveAspectRatio="none"
        >
          <defs>
            <linearGradient id={color}>
              <stop stopColor={i ? "#5440ef" : "#d71132"} />
              <stop offset=".34" stopColor={i ? "#917bff" : "#ff5935"} />
              <stop offset=".53" stopColor={i ? "#e0cdff" : "#ffb280"} />
              <stop
                offset=".8"
                stopColor={i ? "#5b46e0" : "#ff3b37"}
                stopOpacity=".45"
              />
              <stop
                offset="1"
                stopOpacity="0"
                stopColor={i ? "#4837bf" : "#fe3e22"}
              />
            </linearGradient>
          </defs>
          <g fill="none" stroke={`url(#${color})`}>
            {Array.from({ length: 96 }, (_, j) => {
              const p = j / 95;
              const y = p * p;
              const path = `M-10 ${50 + 440 * p} C160 ${-30 + 750 * y} ${270 + 200 * p} ${710 - 580 * p} 810 ${450 + 150 * y}`;
              return (
                <path
                  key={path}
                  d={path}
                  strokeWidth={0.7 + p * 0.6}
                  opacity={0.12 + 0.5 * y}
                />
              );
            })}
          </g>
        </svg>
      ))}
    </div>
  );
}

export function Avatar({ name, position }: { name: string; position: number }) {
  return (
    <span aria-hidden="true" className={`avatar color${position % 5}`}>
      {Array.from(name)[0]}
    </span>
  );
}
