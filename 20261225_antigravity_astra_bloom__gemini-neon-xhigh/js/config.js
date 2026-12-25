export const COLS = 6;
export const ROWS = 7;

export const ORB_KINDS = ['ruby', 'sapphire', 'emerald', 'amber', 'amethyst'];

export const ORB_META = {
  ruby: {
    id: 'ruby',
    name: '紅炎の実',
    en: 'Ruby',
    color: '#ff5268',
    glow: '#ff7b89',
    dark: '#7d172b',
    particle: ['#ff4d6d', '#ff9e7d', '#ffd166'],
  },
  sapphire: {
    id: 'sapphire',
    name: '蒼月の雫',
    en: 'Sapphire',
    color: '#38bdf8',
    glow: '#7dd3fc',
    dark: '#103b69',
    particle: ['#38bdf8', '#93c5fd', '#e0f2fe'],
  },
  emerald: {
    id: 'emerald',
    name: '翠葉の芽',
    en: 'Emerald',
    color: '#34d399',
    glow: '#6ee7b7',
    dark: '#0f4c3a',
    particle: ['#34d399', '#a7f3d0', '#fde68a'],
  },
  amber: {
    id: 'amber',
    name: '琥珀の星',
    en: 'Amber',
    color: '#fbbf24',
    glow: '#fde68a',
    dark: '#783f04',
    particle: ['#fbbf24', '#fef08a', '#fb923c'],
  },
  amethyst: {
    id: 'amethyst',
    name: '菫の蝶',
    en: 'Amethyst',
    color: '#c084fc',
    glow: '#e9d5ff',
    dark: '#4c1d70',
    particle: ['#c084fc', '#f0abfc', '#f5d0fe'],
  },
  sunburst: {
    id: 'sunburst',
    name: '太陽の結晶',
    en: 'Sunburst',
    color: '#ff922b',
    glow: '#ffd43b',
    dark: '#7c2d12',
    particle: ['#ff922b', '#ffd43b', '#fff3bf'],
  },
  prism: {
    id: 'prism',
    name: '虹のプリズム',
    en: 'Astral Prism',
    color: '#f0abfc',
    glow: '#ffffff',
    dark: '#312e81',
    particle: ['#ff6b8b', '#38bdf8', '#34d399', '#fbbf24', '#c084fc'],
  },
  key: {
    id: 'key',
    name: '星鍵の遺物',
    en: 'Moon Key',
    color: '#facc15',
    glow: '#fef08a',
    dark: '#713f12',
    particle: ['#facc15', '#38bdf8', '#fef9c3'],
  },
  bud: {
    id: 'bud',
    name: '封印の蕾',
    en: 'Star-Bud',
    color: '#99f6e4',
    glow: '#f5d0fe',
    dark: '#115e59',
    particle: ['#99f6e4', '#f5d0fe', '#fde68a'],
  },
  stone: {
    id: 'stone',
    name: '苔の石碑',
    en: 'Moss Stone',
    color: '#64748b',
    glow: '#94a3b8',
    dark: '#1e293b',
    particle: ['#64748b', '#4ade80'],
  },
};

export const ASSET_PATHS = {
  bg_atelier: 'assets/bg_atelier.webp',
  familiar_lumi: 'assets/familiar_lumi.webp',
  ruby: 'assets/orb_ruby.webp',
  sapphire: 'assets/orb_sapphire.webp',
  emerald: 'assets/orb_emerald.webp',
  amber: 'assets/orb_amber.webp',
  amethyst: 'assets/orb_amethyst.webp',
  sunburst: 'assets/special_sunburst.webp',
  prism: 'assets/special_prism.webp',
  key: 'assets/obj_key.webp',
  bud: 'assets/obj_bud.webp',
  stone: 'assets/obj_stone.webp',
};

export const OBJECTIVE_META = {
  ruby: { label: '紅炎の実', icon: 'assets/orb_ruby.webp' },
  sapphire: { label: '蒼月の雫', icon: 'assets/orb_sapphire.webp' },
  emerald: { label: '翠葉の芽', icon: 'assets/orb_emerald.webp' },
  amber: { label: '琥珀の星', icon: 'assets/orb_amber.webp' },
  amethyst: { label: '菫の蝶', icon: 'assets/orb_amethyst.webp' },
  frost: { label: '氷結解除', icon: null, glyph: '❄' },
  bud: { label: '蕾を開花', icon: 'assets/obj_bud.webp' },
  key: { label: '星鍵を祭壇へ', icon: 'assets/obj_key.webp' },
};

export const CHAIN_MIN = 3;
export const LOOP_MIN = 4;
export const SUNBURST_THRESHOLD = 6;
export const PRISM_THRESHOLD = 9;
export const LUMI_CHARGE_MAX = 28; // Orbs harvested to charge Lumi's Starlight Blessing
export const STORAGE_KEY = 'astra_bloom_save_v1';
