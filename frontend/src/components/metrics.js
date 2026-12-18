// One metric per chart (no dual axes). Colours are validated categorical slots,
// stepped separately for light and dark surfaces.
export const METRICS = {
  moisture: { label: 'Soil moisture', unit: '%', min: 0, max: 100, light: '#00b894', dark: '#00a888' },
  temperature: { label: 'Temperature', unit: '°C', light: '#f47230', dark: '#e76624' },
  humidity: { label: 'Humidity', unit: '%', min: 0, max: 100, light: '#257de0', dark: '#338ced' },
  waterLevel: { label: 'Water tank', unit: '%', min: 0, max: 100, light: '#6a4ce2', dark: '#9887ef' },
};
