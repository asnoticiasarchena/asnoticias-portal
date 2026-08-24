import { useEffect, useMemo, useState } from 'react';

type WeatherState = {
  temperature: number | null;
  wind: number | null;
  rain: number | null;
  code: number | null;
};

const towns = [
  { name: 'Cieza', x: 29, y: 16 },
  { name: 'Abarán', x: 39, y: 28 },
  { name: 'Blanca', x: 48, y: 39 },
  { name: 'Ojós', x: 55, y: 51 },
  { name: 'Ricote', x: 46, y: 54 },
  { name: 'Archena', x: 62, y: 64, main: true },
  { name: 'Ceutí', x: 70, y: 74 },
  { name: 'Molina', x: 80, y: 63 },
  { name: 'Murcia', x: 76, y: 86 },
];

function weatherLabel(code: number | null) {
  if (code == null) return 'Seguimiento local';
  if ([0, 1].includes(code)) return 'Cielo despejado';
  if ([2, 3].includes(code)) return 'Nubes y claros';
  if ([45, 48].includes(code)) return 'Bruma';
  if ([51, 53, 55, 56, 57].includes(code)) return 'Llovizna';
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return 'Lluvia';
  if ([95, 96, 99].includes(code)) return 'Tormentas';
  return 'Tiempo variable';
}

export default function WeatherMapSection() {
  const [weather, setWeather] = useState<WeatherState>({
    temperature: null,
    wind: null,
    rain: null,
    code: null,
  });

  useEffect(() => {
    let active = true;
    const loadWeather = async () => {
      try {
        const response = await fetch('https://api.open-meteo.com/v1/forecast?latitude=38.1167&longitude=-1.3000&current=temperature_2m,precipitation,weather_code,wind_speed_10m&timezone=Europe%2FMadrid', {
          headers: { Accept: 'application/json' },
        });
        const data = await response.json();
        if (!active) return;
        setWeather({
          temperature: Number.isFinite(data?.current?.temperature_2m) ? Math.round(data.current.temperature_2m) : null,
          wind: Number.isFinite(data?.current?.wind_speed_10m) ? Math.round(data.current.wind_speed_10m) : null,
          rain: Number.isFinite(data?.current?.precipitation) ? Number(data.current.precipitation) : null,
          code: Number.isFinite(data?.current?.weather_code) ? Number(data.current.weather_code) : null,
        });
      } catch {
        if (active) {
          setWeather({ temperature: null, wind: null, rain: null, code: null });
        }
      }
    };

    void loadWeather();
    return () => {
      active = false;
    };
  }, []);

  const status = useMemo(() => weatherLabel(weather.code), [weather.code]);

  return (
    <section className="border-b border-background-200 bg-[#f5f8f9]" aria-label="Tiempo en Archena y Valle del Segura">
      <div className="mx-auto max-w-[1400px] px-4 py-4 md:px-6 md:py-5">
        <div className="grid overflow-hidden rounded-lg border border-background-200 bg-white shadow-sm lg:grid-cols-[0.95fr_1.35fr]">
          <div className="flex min-h-[230px] flex-col justify-between border-b border-background-200 p-5 lg:border-b-0 lg:border-r md:p-6">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-[#087ea4]">
                <i className="ri-sun-cloudy-line text-lg" aria-hidden="true" />
                Tiempo local
              </div>
              <h2 className="mt-3 font-heading text-2xl font-bold leading-tight text-foreground-950 md:text-3xl">
                Archena y Valle del Segura
              </h2>
              <p className="mt-3 max-w-[460px] text-sm leading-relaxed text-foreground-600">
                Vista limpia del tiempo actual para seguir cambios rápidos sin el ruido de un mapa técnico.
              </p>
            </div>

            <div className="mt-6 grid grid-cols-3 gap-2">
              <div className="rounded-md bg-background-50 p-3">
                <span className="block text-[11px] font-semibold text-foreground-500">Ahora</span>
                <strong className="mt-1 block font-heading text-2xl text-foreground-950">
                  {weather.temperature == null ? '--' : `${weather.temperature}°`}
                </strong>
              </div>
              <div className="rounded-md bg-background-50 p-3">
                <span className="block text-[11px] font-semibold text-foreground-500">Viento</span>
                <strong className="mt-1 block font-heading text-2xl text-foreground-950">
                  {weather.wind == null ? '--' : `${weather.wind}`}
                </strong>
                <span className="text-[11px] text-foreground-500">km/h</span>
              </div>
              <div className="rounded-md bg-background-50 p-3">
                <span className="block text-[11px] font-semibold text-foreground-500">Lluvia</span>
                <strong className="mt-1 block font-heading text-2xl text-foreground-950">
                  {weather.rain == null ? '--' : weather.rain.toFixed(1)}
                </strong>
                <span className="text-[11px] text-foreground-500">mm</span>
              </div>
            </div>
          </div>

          <div className="relative min-h-[230px] overflow-hidden bg-[linear-gradient(135deg,#eef7fa_0%,#ffffff_48%,#edf7f1_100%)] p-5 md:p-6">
            <div className="absolute inset-0 opacity-70" aria-hidden="true">
              <div className="absolute left-[18%] top-[12%] h-[150px] w-[150px] rounded-full border border-[#087ea4]/15" />
              <div className="absolute bottom-[-70px] right-[12%] h-[210px] w-[210px] rounded-full border border-emerald-500/15" />
            </div>

            <div className="relative flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-foreground-500">Estado</p>
                <p className="mt-1 font-heading text-xl font-bold text-foreground-950">{status}</p>
              </div>
              <span className="rounded-full bg-[#087ea4] px-3 py-1 text-xs font-bold text-white">Actualizado</span>
            </div>

            <div className="relative mt-4 h-[150px] rounded-md border border-background-200/70 bg-white/60">
              <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full" role="img" aria-label="Mapa simplificado del Valle del Segura">
                <path d="M25 12 C33 25 38 34 49 42 C57 48 57 59 66 67 C73 74 75 82 78 92" fill="none" stroke="#087ea4" strokeWidth="3.2" strokeLinecap="round" opacity="0.32" />
                <path d="M21 17 C34 27 39 35 51 43 C60 50 61 59 69 68 C76 76 79 84 83 92" fill="none" stroke="#087ea4" strokeWidth="1.1" strokeLinecap="round" opacity="0.65" />
                {towns.map((town) => (
                  <g key={town.name}>
                    <circle cx={town.x} cy={town.y} r={town.main ? 3.8 : 2.5} fill={town.main ? '#087ea4' : '#111827'} />
                    <text x={town.x + 3.5} y={town.y + 1.6} fontSize={town.main ? '5.2' : '4.1'} fontWeight={town.main ? '700' : '600'} fill={town.main ? '#087ea4' : '#374151'}>
                      {town.name}
                    </text>
                  </g>
                ))}
              </svg>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
