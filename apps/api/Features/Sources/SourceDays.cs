using BarcelonaPulse.Api.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace BarcelonaPulse.Api.Features.Sources;

/// <summary>
/// Días (hora de Barcelona) que cubren las ingestas terminadas de una fuente: los que se pueden
/// reproducir (ADR 0011). Los usan <c>GET /api/sources</c> y el cálculo previo de la rejilla de
/// huecos.
/// </summary>
public static class SourceDays
{
    public static async Task<List<DateOnly>> GetAsync(PulseDbContext db, string sourceId, CancellationToken ct)
    {
        // Solo las ingestas terminadas y no quitadas: una fallida o purgada no deja nada que reproducir.
        // Agregado en SQL: con la ingesta en directo hay 288 al día y aquí solo hacen falta los días.
        // Las que cubren un paso van por su día; solo las más largas se despliegan en varios.
        return await db.Database.SqlQuery<DateOnly>($"""
            SELECT DISTINCT day::date AS "Value"
            FROM ingestion_runs r,
                 generate_series(
                     (r.covered_from AT TIME ZONE {LocalDay.TimeZoneId})::date,
                     ((r.covered_to - interval '1 microsecond') AT TIME ZONE {LocalDay.TimeZoneId})::date,
                     interval '1 day') AS day
            WHERE r.source_id = {sourceId} AND r.covered_from IS NOT NULL AND r.covered_to IS NOT NULL
              AND r.purged_at IS NULL AND r.status IN ('succeeded', 'succeeded_with_issues')
            ORDER BY 1
            """).ToListAsync(ct);
    }
}
