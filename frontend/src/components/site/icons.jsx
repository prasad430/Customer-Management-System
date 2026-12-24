// The line icons of the public pages. Decorative: each is hidden from screen readers.
export const svg = (children) => (
  <svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{children}</svg>
)

export const ICONS = {
  home: svg(<><path d="M3 11.5 12 4l9 7.5" /><path d="M5.5 10v9.5h13V10" /><path d="M10 19.5v-5h4v5" /></>),
  car: svg(<><path d="M5 16.5v2M19 16.5v2" /><path d="M3.5 16.5v-4l2-5h13l2 5v4z" /><path d="M3.5 12.5h17" /><circle cx="7.5" cy="14.5" r=".6" /><circle cx="16.5" cy="14.5" r=".6" /></>),
  map: svg(<><path d="M3.5 6.5 9 4.5l6 2 5.5-2v13L15 19.5l-6-2-5.5 2z" /><path d="M9 4.5v13M15 6.5v13" /></>),
  support: svg(<><path d="M4.5 14v-2a7.5 7.5 0 0 1 15 0v2" /><rect x="3.5" y="13" width="4" height="6" rx="1.5" /><rect x="16.5" y="13" width="4" height="6" rx="1.5" /><path d="M18.5 19c0 1.5-1.5 2.5-4 2.5" /></>),
  target: svg(<><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.5" /><circle cx="12" cy="12" r="1" /><path d="m12 12 7-7M16.5 3.5v3.5H20" /></>),
  eye: svg(<><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" /><circle cx="12" cy="12" r="3" /></>),
  calendar: svg(<><rect x="3.5" y="5" width="17" height="15" rx="2.5" /><path d="M3.5 10h17M8 3v4M16 3v4" /><path d="M8.5 14h2M13.5 14h2" /></>),
  chat: svg(<><path d="M4 5.5h16v10H12l-4.5 3.5v-3.5H4z" /><path d="M8 9.5h8M8 12.5h5" /></>),
  plane: <svg viewBox="0 0 24 24" width="1em" height="1em" fill="currentColor" aria-hidden="true" focusable="false"><path d="M21 3 2.5 10.2l6.3 2.3 2.3 6.3z" /><path d="m8.8 12.5 6.4-5" stroke="#4a3fb8" strokeWidth="1" fill="none" /></svg>,
  pin: svg(<><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" /><circle cx="12" cy="10" r="2.4" /></>),
  briefcase: svg(<><rect x="3.5" y="7.5" width="17" height="12" rx="2.5" /><path d="M9 7.5v-2a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 5.5v2M3.5 12.5h17" /></>),
  arrow: svg(<path d="M5 12h14M13 6l6 6-6 6" />),
  shield: svg(<><path d="M12 3 4.5 6v5.5c0 4.5 3 8 7.5 9.5 4.5-1.5 7.5-5 7.5-9.5V6z" /><path d="m8.8 12 2.4 2.4 4.2-4.6" /></>),
  bed: svg(<><path d="M3.5 18.5v-11M3.5 15h17v3.5M20.5 15v-3a2.5 2.5 0 0 0-2.5-2.5h-7.5V15" /><circle cx="7" cy="11.7" r="1.7" /></>),
  utensils: svg(<><path d="M7 3.5v7.2M4.5 3.5v5.2a2.5 2.5 0 0 0 5 0V3.5M7 10.7v9.8" /><path d="M17.5 20.5V3.5c-2.5 1.5-3.5 4.2-3.5 7.2h3.5" /></>),
  star: svg(<path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.800L12 16.900l-5.200 2.700 1-5.800-4.300-4.100 5.900-.9z" />),
  globe: svg(<><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.5 2.4 3.6 5.2 3.6 8.5s-1.1 6.1-3.6 8.5c-2.5-2.4-3.6-5.2-3.6-8.5s1.1-6.1 3.6-8.5z" /></>),
  user: svg(<><circle cx="12" cy="8" r="3.6" /><path d="M4.5 20c.6-4 3.6-6 7.5-6s6.9 2 7.5 6" /></>),
  diamond: svg(<><path d="M6.5 4.5h11l3.5 5-9 10.5-9-10.5z" /><path d="M3 9.5h18M9.5 4.5 8 9.5l4 10.5 4-10.5-1.5-5" /></>),
  seat: svg(<><path d="M8.5 4c-1.1 0-1.9.9-1.7 2l1.2 8h7.3l2.2 5.5" /><path d="M8 14H5.5M10.5 14.5l-1 5" /></>),
  snow: svg(<path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9M9.5 4.8 12 6.5l2.5-1.7M9.5 19.2 12 17.5l2.5 1.7" />),
  fuel: svg(<><rect x="5" y="4" width="9" height="16" rx="1.5" /><path d="M8 8h3M14 9h2.5a1.5 1.5 0 0 1 1.5 1.5V16a1.5 1.5 0 0 0 3 0V9l-2.5-2.5" /></>),
  landmark: svg(<><path d="M3.5 9 12 4l8.5 5z" /><path d="M5.5 9.5v8M9.2 9.5v8M14.8 9.5v8M18.5 9.5v8" /><path d="M3.5 20h17M4.5 17.5h15" /></>),
  sparkle: svg(<path d="m12 4 1.8 5.2L19 11l-5.2 1.8L12 18l-1.8-5.2L5 11l5.2-1.8z" />),
}
