/** Decorative: companies orbiting a central hub. Purely visual. */
export default function OrbitArt() {
  const nodes = (r: number, count: number, offset: number, size: number, fill: string) =>
    Array.from({ length: count }, (_, i) => {
      const a = offset + (i * 2 * Math.PI) / count;
      return <circle key={i} cx={180 + r * Math.cos(a)} cy={180 + r * Math.sin(a)} r={size} fill={fill} />;
    });
  return (
    <svg className="orbit" viewBox="0 0 360 360" aria-hidden="true">
      <defs>
        <radialGradient id="hub" cx="50%" cy="40%" r="70%"><stop offset="0" stopColor="#7cf0b8" /><stop offset="1" stopColor="#139a68" /></radialGradient>
        <radialGradient id="halo" cx="50%" cy="50%" r="50%"><stop offset="0" stopColor="#3ed39a" stopOpacity="0.5" /><stop offset="1" stopColor="#3ed39a" stopOpacity="0" /></radialGradient>
      </defs>
      <circle cx="180" cy="180" r="170" fill="url(#halo)" />
      <circle cx="180" cy="180" r="64" fill="none" stroke="#ffffff" strokeOpacity="0.16" />
      <circle cx="180" cy="180" r="112" fill="none" stroke="#ffffff" strokeOpacity="0.13" strokeDasharray="2 7" />
      <circle cx="180" cy="180" r="158" fill="none" stroke="#ffffff" strokeOpacity="0.1" />
      <g className="spin-c">{nodes(64, 3, 0.4, 4.5, '#e9cf8f')}</g>
      <g className="spin-b">{nodes(112, 5, 0.9, 5.5, '#7cf0b8')}{nodes(112, 2, 0.2, 9, 'none')}</g>
      <g className="spin-a">{nodes(158, 7, 0.1, 4, '#ffffff')}<circle cx={180 + 158 * Math.cos(2.3)} cy={180 + 158 * Math.sin(2.3)} r="9" fill="#e9cf8f" fillOpacity="0.95" /></g>
      <circle cx="180" cy="180" r="34" fill="url(#hub)" />
      <path d="M168 193 180 166l6 12-8 15z" fill="#fff" fillOpacity="0.95" />
      <path d="M180 166 198 193h-14l-4-8z" fill="#06402f" fillOpacity="0.55" />
    </svg>
  );
}
