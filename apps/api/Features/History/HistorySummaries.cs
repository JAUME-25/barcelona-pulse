using System.Diagnostics;
using BarcelonaPulse.Api.Features.Sources;
using BarcelonaPulse.Api.Features.Stations;
using BarcelonaPulse.Api.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Microsoft.EntityFrameworkCore.Storage;
using Npgsql;
using NpgsqlTypes;

namespace BarcelonaPulse.Api.Features.History;

/// <summary>
/// La red de una fuente en un paso de 5 minutos (ADR 0015): lo que la línea temporal devuelve en
/// un punto, sin las estaciones conocidas (esas se cuentan al pedirla, con las versiones de hoy).
/// Solo hay fila en los pasos con alguna estación con dato; los demás son ceros y nulos. Las
/// mantienen la ingesta y la purga en su transacción, con la misma regla que el mapa (ADR 0005)
/// y la precedencia de la leyenda (<c>availability.ts</c>).
/// </summary>
public sealed class TimelineSummary
{
    public required string SourceId { get; init; }
    public DateTimeOffset At { get; init; }
    public int StationsWithData { get; init; }
    public int StationsCounted { get; init; }
    public int StationsEmpty { get; init; }
    public int StationsFull { get; init; }
    public int? BikesAvailable { get; init; }
    public int? DocksAvailable { get; init; }
    public int StationsCountedEbikes { get; init; }
    public int? EbikesAvailable { get; init; }
}

internal sealed class TimelineSummaryConfiguration : IEntityTypeConfiguration<TimelineSummary>
{
    public void Configure(EntityTypeBuilder<TimelineSummary> b)
    {
        b.HasKey(x => new { x.SourceId, x.At });
        b.Property(x => x.SourceId).HasMaxLength(64);
        b.HasOne<DataSource>().WithMany().HasForeignKey(x => x.SourceId).OnDelete(DeleteBehavior.Restrict);
    }
}

/// <summary>
/// Una estación durante una hora (ADR 0017): en cuántos de sus doce pasos de 5 minutos estuvo en
/// cada estado y qué sumaron sus bicis y sus anclajes. Solo hay fila en las horas con algún paso con
/// dato. Las horas de Barcelona empiezan a la vez que las de UTC, así que agruparlas por hora local
/// y día de la semana es exacto.
/// </summary>
public sealed class StationHour
{
    public long StationId { get; init; }

    /// <summary>Inicio de la hora, en UTC.</summary>
    public DateTimeOffset Hour { get; init; }

    /// <summary>Pasos con la estación operativa y con recuento de bicis: vacía, pocas, con bicis o llena.</summary>
    public short Operating { get; init; }
    public short Empty { get; init; }
    public short Few { get; init; }
    public short Full { get; init; }
    public short OutOfService { get; init; }

    /// <summary>De los operativos, los que traen los dos recuentos: los que suman en Bikes y Docks.</summary>
    public short Counted { get; init; }
    public int Bikes { get; init; }
    public int Docks { get; init; }
}

internal sealed class StationHourConfiguration : IEntityTypeConfiguration<StationHour>
{
    public void Configure(EntityTypeBuilder<StationHour> b)
    {
        b.HasKey(x => new { x.StationId, x.Hour });
        b.HasOne<Station>().WithMany().HasForeignKey(x => x.StationId).OnDelete(DeleteBehavior.Cascade);
    }
}

/// <summary>
/// Lo que ha calculado un rebuild: el rango (de la primera observación a la última más la
/// tolerancia; nulo sin observaciones) y cuánto ha tardado.
/// </summary>
public sealed record HistoryRebuild(string SourceId, DateTimeOffset? From, DateTimeOffset? To, TimeSpan Elapsed);

/// <summary>
/// Mantiene los dos resúmenes del histórico, en una sola pasada por las observaciones: la red por
/// paso (<c>timeline_summaries</c>, ADR 0015) y cada estación por hora (<c>station_hours</c>,
/// ADR 0017). El paso es el más fino que sirve la API (5 min): los
/// demás (10, 15, 30 y 60) son subconjuntos exactos de la misma rejilla, alineada en UTC.
/// Cada observación cubre los pasos desde su instante hasta el siguiente reporte de su estación,
/// sin pasar de la tolerancia: es lo que calculaba <see cref="TimelineQuery"/> al pedir cada
/// rango (ADR 0009), ahora una vez, cuando entran o salen observaciones.
/// </summary>
public static class HistorySummaries
{
    public static readonly TimeSpan Step = TimeSpan.FromMinutes(5);

    /// <summary>Un día por consulta: sobre todo el histórico de golpe ordenaría millones de filas.</summary>
    private static readonly TimeSpan Chunk = TimeSpan.FromDays(1);

    private const string DeleteSql = """
        WITH steps AS (
            DELETE FROM timeline_summaries
            WHERE source_id = @source AND at >= @from AND at <= @to
        )
        DELETE FROM station_hours h
        USING stations s
        WHERE s.id = h.station_id AND s.source_id = @source AND h.hour >= @from AND h.hour <= @to
        """;

    private const string InsertSql = $"""
        WITH obs AS (
            SELECT o.station_id, o.observed_at, o.bikes_available, o.ebikes_available, o.docks_available,
                   {AvailabilitySql.Category} AS category,
                   lead(o.observed_at) OVER (PARTITION BY o.station_id ORDER BY o.observed_at) AS next_at
            FROM station_observations o
            JOIN stations s ON s.id = o.station_id
            WHERE s.source_id = @source
              AND o.observed_at >= @from - @tolerance
              AND o.observed_at <= @to
        ),
        covered AS MATERIALIZED (
            SELECT obs.station_id, g.at, obs.category, obs.bikes_available, obs.ebikes_available, obs.docks_available,
                   obs.category NOT IN ('unknown', 'out_of_service') AS operating,
                   obs.category NOT IN ('unknown', 'out_of_service') AND obs.docks_available IS NOT NULL AS counted
            FROM obs,
            LATERAL generate_series(
                @from + ceil(extract(epoch FROM (greatest(obs.observed_at, @from) - @from)) / extract(epoch FROM @step)) * @step,
                least(obs.observed_at + @tolerance, coalesce(obs.next_at - interval '1 microsecond', 'infinity'), @to),
                @step) AS g(at)
        ),
        steps AS (
            INSERT INTO timeline_summaries (
                source_id, at, stations_with_data, stations_counted, stations_empty, stations_full,
                bikes_available, docks_available, stations_counted_ebikes, ebikes_available)
            SELECT @source, at,
                   count(*),
                   count(*) FILTER (WHERE counted),
                   count(*) FILTER (WHERE category = 'empty'),
                   count(*) FILTER (WHERE category = 'full'),
                   sum(bikes_available) FILTER (WHERE counted),
                   sum(docks_available) FILTER (WHERE counted),
                   -- Las eléctricas solo de quien publica el desglose: una fuente sin él no suma cero.
                   count(*) FILTER (WHERE counted AND ebikes_available IS NOT NULL),
                   sum(ebikes_available) FILTER (WHERE counted AND ebikes_available IS NOT NULL)
            FROM covered
            GROUP BY at
        )
        INSERT INTO station_hours (
            station_id, hour, operating, empty, few, "full", out_of_service, counted, bikes, docks)
        SELECT station_id, date_trunc('hour', at, 'UTC'),
               count(*) FILTER (WHERE operating),
               count(*) FILTER (WHERE category = 'empty'),
               count(*) FILTER (WHERE category = 'few'),
               count(*) FILTER (WHERE category = 'full'),
               count(*) FILTER (WHERE category = 'out_of_service'),
               count(*) FILTER (WHERE counted),
               coalesce(sum(bikes_available) FILTER (WHERE counted), 0),
               coalesce(sum(docks_available) FILTER (WHERE counted), 0)
        FROM covered
        GROUP BY station_id, date_trunc('hour', at, 'UTC')
        """;

    /// <summary>
    /// Vuelve a calcular los pasos que pueden cambiar cuando entran o salen observaciones entre
    /// <paramref name="from"/> y <paramref name="to"/>: hasta <paramref name="to"/> más la
    /// tolerancia, porque una observación decide el estado durante ese tiempo. Va dentro de la
    /// transacción en curso del contexto (la de la ingesta o la purga).
    /// </summary>
    public static async Task RefreshAsync(
        PulseDbContext db, string sourceId, TimeSpan tolerance, DateTimeOffset from, DateTimeOffset to, CancellationToken ct)
    {
        if (db.Database.CurrentTransaction is null)
        {
            throw new InvalidOperationException("Los resúmenes del histórico se actualizan dentro de la transacción de la ingesta o la purga.");
        }

        var (first, last) = Grid(from, to + tolerance);
        await ExecuteAsync(db, DeleteSql, sourceId, tolerance, first, last, ct);
        await InsertAsync(db, sourceId, tolerance, first, last, ct);
    }

    /// <summary>
    /// Lo calcula entero para una fuente, de su primera observación a la última más la tolerancia,
    /// en una transacción y con el mismo cerrojo que la ingesta. Para la primera vez (migración)
    /// y para cuando cambie la regla.
    /// </summary>
    public static async Task<HistoryRebuild> RebuildAsync(PulseDbContext db, DataSource source, CancellationToken ct)
    {
        var started = Stopwatch.GetTimestamp();
        await using var tx = await db.Database.BeginTransactionAsync(ct);
        await db.Database.ExecuteSqlAsync($"SELECT pg_advisory_xact_lock(hashtext({source.Id}))", ct);
        await db.TimelineSummaries.Where(s => s.SourceId == source.Id).ExecuteDeleteAsync(ct);
        await db.StationHours.Where(h => db.Stations.Any(s => s.Id == h.StationId && s.SourceId == source.Id)).ExecuteDeleteAsync(ct);

        (DateTimeOffset From, DateTimeOffset To)? range = null;
        var earliest = await StationQueries.EarliestObservationAsync(db, source.Id, ct);
        var latest = await StationQueries.LatestObservationAsync(db, source.Id, ct);
        if (earliest is { } first && latest is { } last)
        {
            // Desde la primera observación aunque quede lejos de los días importados (el histórico
            // repite un dato de 2025): los tramos vacíos no cuestan nada.
            range = Grid(first, last + source.StalenessTolerance);
            await InsertAsync(db, source.Id, source.StalenessTolerance, range.Value.From, range.Value.To, ct);
        }

        await tx.CommitAsync(ct);
        return new HistoryRebuild(source.Id, range?.From, range?.To, Stopwatch.GetElapsedTime(started));
    }

    /// <summary>
    /// Las fuentes con observaciones a las que les falta alguno de los dos resúmenes: la primera
    /// vez tras su migración. Lo hace <c>migrate</c>, para que la API arranque con la línea temporal entera.
    /// </summary>
    public static async Task<List<HistoryRebuild>> RebuildMissingAsync(PulseDbContext db, CancellationToken ct)
    {
        var results = new List<HistoryRebuild>();
        foreach (var source in await db.DataSources.AsNoTracking().OrderBy(s => s.Id).ToListAsync(ct))
        {
            var complete = await db.TimelineSummaries.AnyAsync(s => s.SourceId == source.Id, ct)
                && await db.StationHours.AnyAsync(h => db.Stations.Any(s => s.Id == h.StationId && s.SourceId == source.Id), ct);
            if (complete || !await db.StationObservations.AnyAsync(o => db.Stations.Any(s => s.Id == o.StationId && s.SourceId == source.Id), ct))
            {
                continue;
            }

            results.Add(await RebuildAsync(db, source, ct));
        }

        return results;
    }

    /// <summary>
    /// Las horas enteras que tocan [<paramref name="from"/>, <paramref name="to"/>], del primer paso
    /// de la primera al último de la última: una estación por hora se calcula con la hora entera.
    /// </summary>
    private static (DateTimeOffset From, DateTimeOffset To) Grid(DateTimeOffset from, DateTimeOffset to)
    {
        var hour = TimeSpan.FromHours(1);
        var (first, last, _) = TimelineGrid.Align(from, to, hour);
        return (first, last + hour - Step);
    }

    private static async Task InsertAsync(
        PulseDbContext db, string sourceId, TimeSpan tolerance, DateTimeOffset from, DateTimeOffset to, CancellationToken ct)
    {
        // Sin JIT: con la estimación del generate_series compilaba siempre y la compilación
        // costaba más que la consulta (ADR 0009). SET LOCAL dura hasta el final de la transacción.
        await using (var settings = new NpgsqlCommand("SET LOCAL jit = off", Connection(db), Transaction(db)))
        {
            await settings.ExecuteNonQueryAsync(ct);
        }

        for (var start = from; start <= to; start += Chunk)
        {
            var end = start + Chunk - Step;
            if (end > to) end = to;
            await ExecuteAsync(db, InsertSql, sourceId, tolerance, start, end, ct);
        }
    }

    private static async Task ExecuteAsync(
        PulseDbContext db, string sql, string sourceId, TimeSpan tolerance, DateTimeOffset from, DateTimeOffset to,
        CancellationToken ct)
    {
        await using var command = new NpgsqlCommand(sql, Connection(db), Transaction(db));
        command.CommandTimeout = 120;
        command.Parameters.Add(new NpgsqlParameter("source", NpgsqlDbType.Varchar) { Value = sourceId });
        command.Parameters.Add(new NpgsqlParameter("from", NpgsqlDbType.TimestampTz) { Value = from.ToUniversalTime() });
        command.Parameters.Add(new NpgsqlParameter("to", NpgsqlDbType.TimestampTz) { Value = to.ToUniversalTime() });
        command.Parameters.Add(new NpgsqlParameter("step", NpgsqlDbType.Interval) { Value = Step });
        command.Parameters.Add(new NpgsqlParameter("tolerance", NpgsqlDbType.Interval) { Value = tolerance });
        await command.ExecuteNonQueryAsync(ct);
    }

    private static NpgsqlConnection Connection(PulseDbContext db) => (NpgsqlConnection)db.Database.GetDbConnection();

    private static NpgsqlTransaction? Transaction(PulseDbContext db) =>
        (NpgsqlTransaction?)db.Database.CurrentTransaction?.GetDbTransaction();
}
