const MUNICIPALITIES = ['archena','ricote','villanueva del rio segura','ojos','ulea','blanca','abaran','cieza','molina de segura','ceuti','alguazas','lorqui','las torres de cotillas'];

export function municipalWeatherSuspensionKey(value) {
  const text = String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  if (!/suspend|suspension|cancel|cierr|cierre/.test(text) || !/lluvia|tormenta|meteorologic/.test(text)) return '';
  const places = MUNICIPALITIES.filter(place => new RegExp(`\\b${place}\\b`).test(text));
  if (places.length !== 1) return '';
  const date = text.match(/\b(\d{1,2})\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\b/);
  const alert = text.match(/(?:aviso|alerta)\s+(amarill[oa]|naranja|roja?|rojo)\b/);
  if (!date || !alert) return '';
  return `${places[0]}:${Number(date[1])}:${date[2]}:${alert[1].replace(/a$/,'o')}`;
}

export function sameMunicipalWeatherSuspension(left, right) {
  const key = municipalWeatherSuspensionKey(left);
  return Boolean(key && key === municipalWeatherSuspensionKey(right));
}
