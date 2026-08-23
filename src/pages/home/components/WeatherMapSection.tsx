export default function WeatherMapSection() {
  return (
    <section className="border-b border-background-200 bg-background-50" aria-label="Mapa del tiempo en Murcia y Archena">
      <div className="mx-auto max-w-[1400px] px-4 py-5 md:px-6">
        <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
          <div className="flex min-h-[220px] flex-col justify-between rounded-lg border border-background-200 bg-white p-5">
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-[#087ea4]">El tiempo</p>
              <h2 className="mt-2 font-heading text-2xl font-bold leading-tight text-foreground-950">
                Archena y Región de Murcia
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-foreground-500">
                Radar meteorológico centrado en Archena, Valle de Ricote y el entorno de Murcia.
              </p>
            </div>
            <a
              href="https://www.windy.com/38.1167/-1.3000"
              target="_blank"
              rel="noopener noreferrer"
              className="mt-5 inline-flex w-fit items-center gap-2 rounded-md bg-[#087ea4] px-4 py-2 text-sm font-bold text-white transition hover:bg-foreground-950"
            >
              Abrir mapa completo
              <i className="ri-arrow-right-up-line" aria-hidden="true" />
            </a>
          </div>
          <div className="overflow-hidden rounded-lg border border-background-200 bg-background-100">
            <iframe
              title="Mapa meteorológico de Archena y Murcia"
              src="https://embed.windy.com/embed2.html?lat=38.1167&lon=-1.3000&detailLat=38.1167&detailLon=-1.3000&width=650&height=360&zoom=8&level=surface&overlay=rain&product=ecmwf&menu=&message=true&marker=true&calendar=now&pressure=true&type=map&location=coordinates&detail=true&metricWind=km%2Fh&metricTemp=%C2%B0C&radarRange=-1"
              className="h-[280px] w-full md:h-[360px]"
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
            />
          </div>
        </div>
      </div>
    </section>
  );
}
