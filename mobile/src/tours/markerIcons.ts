// Shared 24-unit outline paths for native controls and the offline WebView.
export const roomIcons = ['door', 'stairs', 'lift', 'hallway'] as const;
export type RoomIcon = typeof roomIcons[number];
export const iconNames = {door:'Door', stairs:'Stairs', lift:'Lift', hallway:'Hallway', info:'Info', add:'Add room'};
export const iconPaths = {
  door: 'M4 21V3h15v18l-10-3V6l10-3 M12 12h.4',
  stairs: 'M2 21h5v-4h5v-4h5V9h5 M2 14L19 2 M4 13v7 M17 4v5',
  lift: 'M3 8h18v13H3z M12 8v13 M6 5l2.5-3L11 5 M13 2l2.5 3L18 2',
  hallway: 'M3 3l6 5h6l6-5 M3 21l6-5V8 M21 21l-6-5V8 M9 16h6 M3 17V8l3 2v5z M21 17V8l-3 2v5z',
  info: 'M12 5v.5 M10 10h2v9 M9 19h6',
  add: 'M5 12h14 M12 5v14',
};
