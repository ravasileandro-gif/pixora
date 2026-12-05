// Íconos propios (trazo de 1,6 px sobre grilla de 24).
const P: Record<string, string> = {
  move: 'M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3',
  marquee: 'M4 4h3M10 4h4M17 4h3v3M20 10v4M20 17v3h-3M14 20h-4M7 20H4v-3M4 14v-4M4 7V4',
  ellipse: 'M12 4.5c4.4 0 8 3.4 8 7.5s-3.6 7.5-8 7.5S4 16.1 4 12s3.6-7.5 8-7.5z',
  lasso: 'M6 15c-2-2-2-6 1-8.5S16 4 18.5 6.5 19 13 14 14.5c-3 .9-6 .5-8 .5zM6 15c-1 1.5 0 3.5 2 3.5s2.5 2 1.5 3',
  crop: 'M7 2v15h15M2 7h15v15',
  eyedropper: 'M14.5 4.5l5 5M16.5 2.5a2.1 2.1 0 0 1 3 0l2 2a2.1 2.1 0 0 1 0 3L18 11l-5-5zM13 7l-9 9v4h4l9-9',
  brush: 'M20 3c-4 2-8 6-10 10l1.5 1.5C15 12 18.5 8 21 4zM9 14c-2 0-4 1.5-4 4 0 1.2-.8 2-2 2 1.5 1.5 6 1.5 7.5-1.5.6-1.3.4-2.8-.5-3.5',
  pencil: 'M16 3.5l4.5 4.5L8 20.5H3.5V16zM13.5 6l4.5 4.5',
  eraser: 'M9 20h11M4.5 15.5l9-9a2 2 0 0 1 2.8 0l3.2 3.2a2 2 0 0 1 0 2.8L13 19.5H8.5z M9.5 10.5l5.5 5.5',
  bucket: 'M5 11l7-7 8 8-7 7a2 2 0 0 1-2.8 0L5 13.8a2 2 0 0 1 0-2.8zM5 12h15M21 17c0 1.5-1 2.5-2 2.5s-2-1-2-2.5 2-4 2-4 2 2.5 2 4z',
  hand: 'M8 12V5.5a1.5 1.5 0 0 1 3 0V11M11 10.5V4a1.5 1.5 0 0 1 3 0v6.5M14 10.5V5.5a1.5 1.5 0 0 1 3 0V12M17 9.5a1.5 1.5 0 0 1 3 0V14c0 4-2.5 7-6.5 7H12c-2.5 0-3.8-1-5.3-3L4 14a1.5 1.5 0 0 1 2.3-2L8 13.5',
  zoom: 'M10.5 3a7.5 7.5 0 1 1 0 15 7.5 7.5 0 0 1 0-15zM21 21l-5.2-5.2M7.5 10.5h6M10.5 7.5v6',
  eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6z',
  eyeOff: 'M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3 3.8M6.6 6.6C3.7 8.5 2 12 2 12s3.6 7 10 7c1.9 0 3.5-.6 4.9-1.4M9.9 9.9a3 3 0 0 0 4.2 4.2',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  plus: 'M12 5v14M5 12h14',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
  wand: 'M4 20L15 9M14 4v3M19 9h-3M17.5 5.5l-2 2M9 5l1 2M19 15l-2-1M16.5 11.5l1.5 1.5',
  quick: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 9v6M9 12h6',
  polygon: 'M5 18L4 7l8-3 8 6-4 9zM5 18l-1 3',
  gradient: 'M4 4h16v16H4zM8 4v16M12 4v16M16 4v16',
  text: 'M5 6V4h14v2M12 4v16M9 20h6',
  transform: 'M6 6h12v12H6zM4 4h4v4H4zM16 4h4v4h-4zM16 16h4v4h-4zM4 16h4v4H4z',
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  adjust: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 3v18',
  mask: 'M4 4h16v16H4zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  clip: 'M7 4v10l5 5M17 4v10',
  chevron: 'M9 6l6 6-6 6',
  stamp: 'M9 3h6v6l2 2v3H7v-3l2-2zM5 17h14v4H5z',
  heal: 'M8.5 3.5l12 12-5 5-12-12zM9 11l2 2M11 9l2 2M13 13l2 2',
  patch: 'M4 6h10v10H4zM10 10h10v10H10z',
  drop: 'M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z',
  triangle: 'M12 4l9 16H3z',
  finger: 'M9 21v-9a2 2 0 0 1 4 0V5a2 2 0 0 1 4 0v10c0 3-2 6-6 6',
  dodge: 'M12 4a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM12 14v7',
  burn: 'M7 13a5 5 0 0 0 10 0v-3H7zM12 4v6',
  sponge: 'M5 8h14v10H5zM8 11h.01M12 13h.01M16 11h.01M10 16h.01M15 16h.01',
  pen: 'M12 3l7 9-5 7h-4l-5-7zM12 3v8M12 11a1.5 1.5 0 1 0 0 3',
  rect: 'M4 6h16v12H4z',
  circle: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z',
  fx: 'M5 19l4-14M4 10h6M14 9l6 8M20 9l-6 8',
  swap: 'M7 4L4 7l3 3M4 7h11a5 5 0 0 1 5 5M17 20l3-3-3-3M20 17H9a5 5 0 0 1-5-5',
}

export function Icon({ name, size = 18 }: { name: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={P[name] ?? ''} />
    </svg>
  )
}
