/**
 * 用途：《花火职人：传统礼花弹手作室》真实烟火矿物配方、割物几何构型与名匠预设数据。
 * 关键业务规则：
 * 1. 所有星珠（星 / Hoshi）遵循真实焰色反应化学组分、波长/色温与燃烧物理参数（风阻衰减、重力下垂、引光拖尾、钛闪微爆）。
 * 2. 礼花弹剖面采用传统五寸割物玉（直径 150mm）三圈同心结构：外环「親星」、中环「中星」、内芯「芯星」。
 * 数据约束：所有速度与加速度均以每秒标准单位定义，由渲染循环按帧间隔 dt 归一化计算，兼容 60Hz/120Hz 屏幕。
 */

export const MINERALS = [
  {
    id: 'sr_crimson',
    name: '深绯红',
    chem: 'SrCO₃ · 652nm',
    sub: '碳酸锶 · 绯红牡丹',
    pelletColor: '#6d3532',
    coreFleck: '#ff5964',
    igniterColor: '#ffd9a0',
    primaryRgb: [255, 74, 84],
    secondaryRgb: [214, 28, 56],
    burnDuration: 2.35,
    drag: 1.95,
    gravityScale: 0.72,
    trailLength: 10,
    trailAlpha: 0.42,
    strobeRate: 0,
    crackle: false,
  },
  {
    id: 'cu_azure',
    name: '幽兰青',
    chem: 'Cu₂(OH)₂CO₃ · 455nm',
    sub: '碱式碳酸铜 · 高温幽蓝',
    pelletColor: '#2d4858',
    coreFleck: '#5ebbff',
    igniterColor: '#dceeff',
    primaryRgb: [92, 182, 255],
    secondaryRgb: [52, 108, 235],
    burnDuration: 2.45,
    drag: 1.92,
    gravityScale: 0.68,
    trailLength: 11,
    trailAlpha: 0.38,
    strobeRate: 0,
    crackle: false,
  },
  {
    id: 'kamuro_gold',
    name: '松炭锦冠',
    chem: 'C + KNO₃ · 1680K',
    sub: '桐松炭 · 垂柳长曳金波',
    pelletColor: '#3a3228',
    coreFleck: '#f3b963',
    igniterColor: '#ffe7b3',
    primaryRgb: [255, 198, 108],
    secondaryRgb: [218, 122, 38],
    burnDuration: 3.9,
    drag: 1.62,
    gravityScale: 1.28,
    trailLength: 26,
    trailAlpha: 0.78,
    strobeRate: 2.5,
    crackle: false,
  },
  {
    id: 'ba_emerald',
    name: '冷翠绿',
    chem: 'Ba(NO₃)₂ · 524nm',
    sub: '硝酸钡 · 翠玉寒光',
    pelletColor: '#324d3e',
    coreFleck: '#59f09f',
    igniterColor: '#e5fff0',
    primaryRgb: [92, 238, 162],
    secondaryRgb: [26, 176, 114],
    burnDuration: 2.3,
    drag: 1.96,
    gravityScale: 0.7,
    trailLength: 10,
    trailAlpha: 0.4,
    strobeRate: 0,
    crackle: false,
  },
  {
    id: 'na_amber',
    name: '琥珀金',
    chem: 'Na₂C₂O₄ · 589nm',
    sub: '草酸钠 · 暖金菊蕊',
    pelletColor: '#5c4827',
    coreFleck: '#ffd15c',
    igniterColor: '#fff2c6',
    primaryRgb: [255, 216, 98],
    secondaryRgb: [245, 152, 42],
    burnDuration: 2.5,
    drag: 1.88,
    gravityScale: 0.82,
    trailLength: 15,
    trailAlpha: 0.56,
    strobeRate: 0,
    crackle: false,
  },
  {
    id: 'ti_silver',
    name: '海绵钛闪',
    chem: 'Ti · 2800K',
    sub: '钛绵鳞片 · 银白爆闪',
    pelletColor: '#4c515c',
    coreFleck: '#f4f8ff',
    igniterColor: '#ffffff',
    primaryRgb: [242, 248, 255],
    secondaryRgb: [178, 208, 255],
    burnDuration: 2.65,
    drag: 1.85,
    gravityScale: 0.76,
    trailLength: 14,
    trailAlpha: 0.62,
    strobeRate: 17,
    crackle: true,
  },
];

export const MINERAL_MAP = Object.fromEntries(MINERALS.map((m) => [m.id, m]));

/**
 * 三圈同心槽位定义（相对于礼花弹内腔半径 R 的比例）
 * 真实五寸玉外层约 24 颗亲星、中层 16 颗中星、内芯 8 颗芯星。
 */
export const RINGS = [
  {
    key: 'outer',
    label: '外环 · 親星',
    shortLabel: '外环',
    desc: '决定主伞冠外廓（24颗）',
    radiusRatio: 0.79,
    slotCount: 24,
    pelletRadiusRatio: 0.068,
    burstSpeedScale: 1.0,
  },
  {
    key: 'middle',
    label: '中环 · 中星',
    shortLabel: '中环',
    desc: '决定八重芯或土星环带（16颗）',
    radiusRatio: 0.54,
    slotCount: 16,
    pelletRadiusRatio: 0.061,
    burstSpeedScale: 0.66,
  },
  {
    key: 'inner',
    label: '内芯 · 芯星',
    shortLabel: '内芯',
    desc: '决定花蕊中心亮点（8颗）',
    radiusRatio: 0.31,
    slotCount: 8,
    pelletRadiusRatio: 0.055,
    burstSpeedScale: 0.35,
  },
];

/**
 * 四种传统割物开花几何结构（玉込め型）
 */
export const SHELL_PATTERNS = [
  {
    id: 'yaeshin_kiku',
    name: '八重芯菊',
    jpTag: '三重同心 · 引光変色',
    desc: '标准球面三层同心绽放，先曳炭火引光再显矿物本色',
  },
  {
    id: 'kamuro_willow',
    name: '錦冠垂柳',
    jpTag: '长燃松炭 · 金波垂江',
    desc: '延长燃烧时间与重力垂落弧度，星尾低垂至江面之上',
  },
  {
    id: 'dosei_ring',
    name: '土星環芯',
    jpTag: '倾角赤道环 · 立体球芯',
    desc: '中环化作 3D 倾斜赤道光环，外环与内芯构成双层球体',
  },
  {
    id: 'senrin_bouquet',
    name: '千輪小花',
    jpTag: '忍び割 · 九朵迟发小玉',
    desc: '母壳暗裂后，九枚迟发小割玉在夜空错落二次齐绽',
  },
];

/**
 * 四组名匠经典配方预设，供初次体验或一键品鉴细节
 */
export const MASTER_PRESETS = [
  {
    id: 'sumida_azure_willow',
    title: '隅田川 · 幽蓝锦冠',
    seal: '松炭 × 铜蓝',
    patternId: 'kamuro_willow',
    coatShift: true,
    rings: {
      outer: 'kamuro_gold',
      middle: 'cu_azure',
      inner: 'ti_silver',
    },
  },
  {
    id: 'liuyang_crimson_chrys',
    title: '浏阳古法 · 绯红八重芯',
    seal: '锶绯 × 琥珀',
    patternId: 'yaeshin_kiku',
    coatShift: true,
    rings: {
      outer: 'sr_crimson',
      middle: 'na_amber',
      inner: 'ti_silver',
    },
  },
  {
    id: 'jade_saturn',
    title: '寒江星环 · 翠玉银闪',
    seal: '钡绿 × 钛闪',
    patternId: 'dosei_ring',
    coatShift: false,
    rings: {
      outer: 'cu_azure',
      middle: 'ba_emerald',
      inner: 'ti_silver',
    },
  },
  {
    id: 'midnight_senrin',
    title: '零点祈愿 · 千轮繁花',
    seal: '多色小割玉',
    patternId: 'senrin_bouquet',
    coatShift: false,
    rings: {
      outer: 'sr_crimson',
      middle: 'cu_azure',
      inner: 'na_amber',
    },
  },
];
