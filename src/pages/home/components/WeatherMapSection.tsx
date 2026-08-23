export default function WeatherMapSection() {
  return (
    <section className="border-b border-background-200 bg-background-50" aria-label="Mapa del tiempo">
      <div className="mx-auto max-w-[1400px] px-4 py-5 md:px-6">
        <div className="overflow-hidden rounded-lg border border-background-200 bg-background-100">
          <iframe
            title="Mapa meteorológico de Archena y Murcia"
            src="https://embed.windy.com/embed2.html?lat=38.1167&lon=-1.3000&detailLat=38.1167&detailLon=-1.3000&width=650&height=360&zoom=8&level=surface&overlay=rain&product=ecmwf&menu=&message=true&marker=true&calendar=now&pressure=true&type=map&location=coordinates&detail=true&metricWind=km%2Fh&metricTemp=%C2%B0C&radarRange=-1"
            className="h-[260px] w-full md:h-[340px]"
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
          />
        </div>
      </div>
    </section>
  );
}
