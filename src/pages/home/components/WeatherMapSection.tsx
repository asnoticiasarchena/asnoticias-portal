export default function WeatherMapSection() {
  return (
    <section className="border-b border-background-200 bg-[#f7fafb]" aria-label="Mapa del tiempo">
      <div className="mx-auto max-w-[1400px] px-4 py-4 md:px-6 md:py-5">
        <div className="overflow-hidden rounded-lg border border-background-200 bg-background-50 shadow-sm">
          <iframe
            title="Mapa meteorológico de Archena y Murcia"
            src="https://embed.windy.com/embed2.html?lat=38.1167&lon=-1.3000&detailLat=38.1167&detailLon=-1.3000&width=650&height=260&zoom=8&level=surface&overlay=rain&product=ecmwf&menu=false&message=false&marker=false&calendar=false&pressure=false&type=map&location=coordinates&detail=false&metricWind=km%2Fh&metricTemp=%C2%B0C&radarRange=-1&lang=es"
            className="block h-[210px] w-full md:h-[260px]"
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
          />
        </div>
      </div>
    </section>
  );
}
