namespace BarcelonaPulse.Api.Features.Stations;

/// <summary>
/// La categoría de una estación en SQL, en un solo sitio: la misma precedencia que la leyenda de la
/// web (<c>apps/web/src/features/stations/availability.ts</c>). Sin dato fiable, desconocida; si no
/// opera, fuera de servicio aunque sus recuentos sean cero (cerrada no es vacía); después, bicis y
/// anclajes. Si cambia allí, cambia aquí y hay que recalcular los resúmenes (<c>summarize</c>).
/// </summary>
internal static class AvailabilitySql
{
    /// <summary>«Pocas bicis»: hasta 3, como <c>FEW_BIKES_MAX</c> en la web.</summary>
    public const int FewBikesMax = 3;

    /// <summary>
    /// Para una fila con las columnas de <c>station_observations</c> dentro de la tolerancia. Que la
    /// observación exista y no haya caducado lo decide quien la usa.
    /// </summary>
    public const string Category = """
        CASE
            WHEN status = 'unknown' THEN 'unknown'
            WHEN status <> 'in_service' OR (is_renting IS FALSE AND is_returning IS FALSE) THEN 'out_of_service'
            WHEN bikes_available IS NULL THEN 'unknown'
            WHEN bikes_available = 0 THEN 'empty'
            WHEN docks_available = 0 THEN 'full'
            WHEN bikes_available <= 3 THEN 'few'
            ELSE 'available'
        END
        """;
}
