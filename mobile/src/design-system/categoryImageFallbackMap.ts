/** Pure category-to-icon-name map so feed metadata can be validated without loading React Native. */
const CATEGORY_ICON_NAME_MAP: Record<string, string> = {
  image: 'Image',
  goa_news: 'Newspaper',
  local_news: 'MapPin',
  government: 'Landmark',
  government_notice: 'Landmark',
  govt_notice: 'Landmark',
  official_update: 'Landmark',
  infrastructure: 'Building2',
  roads: 'Route',
  road_damage: 'Construction',
  education: 'GraduationCap',
  health: 'HeartPulse',
  educational: 'BookOpen',
  tourism: 'Palmtree',
  food: 'Utensils',
  environment: 'Leaf',
  business: 'BriefcaseBusiness',
  agriculture: 'Sprout',
  sports: 'Trophy',
  events: 'CalendarDays',
  festivals: 'Sparkles',
  cultural: 'Drama',
  workshops: 'Wrench',
  music: 'Music2',
  community: 'Users',
  community_meetings: 'Users',
  religious_social: 'Church',
  water_supply: 'Droplet',
  electricity: 'Zap',
  garbage: 'Trash2',
  streetlight: 'Lamp',
  traffic: 'TrafficCone',
  public_safety: 'ShieldCheck',
  safety: 'AlertTriangle',
  global_emergency: 'AlertTriangle',
};

export function getCategoryFallbackIconName(category?: string | null): string {
  const key = category?.trim().toLowerCase().replace(/[\s-]+/g, '_') || 'image';
  return CATEGORY_ICON_NAME_MAP[key] ?? CATEGORY_ICON_NAME_MAP.image!;
}
