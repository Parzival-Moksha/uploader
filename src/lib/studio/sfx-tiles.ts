// The ids are local file stems from public/studio-pack/sfx/library.json.
// Paths are line icons in a 24 x 24 view box, independent of installed emoji fonts.
export const SFX_TILES = [
  ['whoosh_fast', 'Whoosh', 'M2 8H16a3 3 0 1 0-3-3M5 12H20M2 16H13a3 3 0 1 1-3 3'],
  ['boing', 'Spring', 'M4 3H20M6 3L18 7L6 10L18 14L6 17L18 21M4 21H20'],
  ['heartbeat', 'Heart', 'M3 11Q-1 0 8 4L12 7L16 4Q25 0 21 11L12 21L5 14M2 12H8L10 9L13 15L15 12H20'],
  ['thunder', 'Thunder', 'M7 14H5a4 4 0 1 1 1-8Q12-2 17 6a4 4 0 1 1 1 8H16M12 9L9 16H13L11 22L17 13H13L15 9'],
  ['water_pour', 'Water', 'M12 2Q5 10 5 14a7 7 0 0 0 14 0Q19 10 12 2ZM9 14Q9 17 12 18'],
  ['shutter', 'Camera', 'M2 7H7L9 4H15L17 7H22V20H2ZM16 13a4 4 0 1 1-8 0a4 4 0 1 1 8 0M18 10H19'],
  ['chime_soft', 'Chime', 'M12 2V4M5 16L6 10a6 6 0 0 1 12 0L19 16L21 18H3ZM10 21Q12 23 14 21'],
  ['coins', 'Coins', 'M3 6a9 3 0 1 0 18 0a9 3 0 1 0-18 0M3 6V18a9 3 0 0 0 18 0V6M3 10a9 3 0 0 0 18 0M3 14a9 3 0 0 0 18 0'],
  ['campfire', 'Fire', 'M12 22Q1 20 7 8L10 11Q13 7 11 2Q18 5 17 12L19 10Q23 19 12 22ZM11 21Q8 18 13 14Q17 18 13 21'],
  ['buzzer', 'Buzzer', 'M4 17H20V21H4ZM6 14a6 6 0 0 1 12 0ZM12 2V5M2 6L5 8M22 6L19 8'],
  ['glass_shatter', 'Glass', 'M4 3H20L18 20H6ZM13 3L9 10L15 9L10 20M14 9L19 13'],
  ['owl', 'Owl', 'M3 3L9 6H15L21 3V13Q19 21 12 21Q5 21 3 13ZM10 11a2 2 0 1 1-4 0a2 2 0 1 1 4 0M18 11a2 2 0 1 1-4 0a2 2 0 1 1 4 0M11 15L12 17L13 15'],
  ['phone_ring', 'Phone', 'M6 3L10 8L7 11Q9 15 13 17L16 14L21 18L18 22Q5 19 2 6ZM14 3Q21 3 21 10M14 7Q17 7 17 10'],
  ['keyboard_down', 'Keys', 'M2 6H22V19H2ZM5 9H6M9 9H10M13 9H14M17 9H18M5 12H6M9 12H10M13 12H14M17 12H18M8 16H16'],
  ['electric_arc', 'Arc', 'M14 2L4 14H11L9 22L20 9H13Z'],
  ['paper_tear', 'Tear', 'M10 3H4V21H10L8 16L11 12L8 9ZM14 3H20V21H14L12 16L15 12L12 9Z'],
  ['footsteps', 'Steps', 'M5 13Q1 4 6 3Q11 3 9 13ZM5 16H9V20H6ZM15 15Q13 6 18 6Q23 7 19 15ZM15 18H19L18 22H15Z'],
  ['door_open', 'Door', 'M3 21H21M6 21V3H18V21M6 3L14 6V21M11 13V14'],
  ['laser_lock', 'Lock', 'M20 12a8 8 0 1 1-16 0a8 8 0 1 1 16 0M12 2V7M12 17V22M2 12H7M17 12H22M11 12H13'],
  ['ping', 'Ping', 'M14 12a2 2 0 1 1-4 0a2 2 0 1 1 4 0M7 7Q2 12 7 17M17 7Q22 12 17 17M4 4Q-3 12 4 20M20 4Q27 12 20 20'],
].map(([id, label, icon]) => ({ id, label, icon, url: `/studio-pack/sfx/library/${id}.mp3` }))

export const AMOUNTS = [['off', 'Off'], ['low', 'Light'], ['medium', 'Medium'], ['max', 'Heavy']] as const
