using BarcelonaPulse.Api.Features.Sources;
using BarcelonaPulse.Api.Features.Stations;
using BarcelonaPulse.Api.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using NpgsqlTypes;

namespace BarcelonaPulse.Api.Features.History;

/// <summary>
/// Las 24 horas de reloj de una estación en un tipo de día: en cuántos pasos de 5 minutos de los
/// días importados estuvo en cada estado. Cada lista tiene 24 elementos, de las 00 a las 23.
/// </summary>
/// <param name="Operating">Pasos operativa y con recuento de bicis: sobre estos se calculan las proporciones.</param>
/// <param name="Empty">De ellos, sin bicis.</param>
/// <param name="Few">De ellos, con pocas (de 1 a 3).</param>
/// <param name="Full">De ellos, con bicis y sin anclajes libres.</param>
/// <param name="Fill">
/// Ocupación media, en tanto por ciento: bicis entre bicis y anclajes libres. Nula en una hora sin
/// ningún paso con los dos recuentos: falta de dato no es cero.
/// </param>
public sealed record RhythmHours(
    IReadOnlyList<int> Operating,
    IReadOnlyList<int> Empty,
    IReadOnlyList<int> Few,
    IReadOnlyList<int> Full,
    IReadOnlyList<int?> Fill);

/// <summary>Una estación con sus atributos más recientes y su ritmo en laborable y en fin de semana o festivo.</summary>
public sealed record RhythmStation(
    long Id,
    string SourceStationId,
    string Name,
    string? Address,
    string? District,
    string? Neighbourhood,
    double Longitude,
    double Latitude,
    int? Capacity,
    double? Altitude,
    RhythmHours Weekday,
    RhythmHours Weekend);

/// <summary>El ritmo de toda la red: cómo estuvo cada estación a cada hora en los días importados.</summary>
/// <param name="Source">Fuente consultada, con su tipo.</param>
/// <param name="StepMinutes">Minutos entre los pasos que se cuentan.</param>
/// <param name="ToleranceMinutes">Antigüedad máxima de una observación para contar como dato.</param>
/// <param name="Weekdays">Días laborables contados: de lunes a viernes sin los festivos de Barcelona.</param>
/// <param name="WeekendDays">Sábados, domingos y festivos contados.</param>
/// <param name="Stations">Las estaciones con algún paso con dato, por nombre.</param>
public sealed record RhythmResponse(
    SourceRef Source,
    int StepMinutes,
    int ToleranceMinutes,
    IReadOnlyList<DateOnly> Weekdays,
    IReadOnlyList<DateOnly> WeekendDays,
    IReadOnlyList<RhythmStation> Stations);

/// <summary>
/// El ritmo de la red, sumado del resumen por estación y hora (ADR 0017). Es lo que pasó en los
/// días importados, no una previsión.
/// </summary>
public static class RhythmQuery
{
    private const string HoursSql = """
        SELECT h.station_id,
               d.weekend,
               extract(hour FROM h.hour AT TIME ZONE @zone)::int AS hour,
               sum(h.operating)::int, sum(h.empty)::int, sum(h.few)::int, sum(h."full")::int,
               sum(h.bikes)::bigint, sum(h.docks)::bigint
        FROM unnest(@days, @weekend) AS d(day, weekend)
        JOIN station_hours h ON (h.hour AT TIME ZONE @zone)::date = d.day
        JOIN stations s ON s.id = h.station_id
        WHERE s.source_id = @source
        GROUP BY 1, 2, 3
        """;

    private const string StationsSql = """
        SELECT DISTINCT ON (s.id) s.id, s.source_station_id, v.name, v.address, v.district, v.neighbourhood,
               ST_X(v.location), ST_Y(v.location), v.capacity, v.altitude
        FROM stations s
        JOIN station_versions v ON v.station_id = s.id
        WHERE s.source_id = @source
        ORDER BY s.id, v.valid_to DESC NULLS FIRST, v.first_seen_at DESC
        """;

    private sealed class Accumulator
    {
        public int[] Operating { get; } = new int[24];
        public int[] Empty { get; } = new int[24];
        public int[] Few { get; } = new int[24];
        public int[] Full { get; } = new int[24];
        public int?[] Fill { get; } = new int?[24];

        public RhythmHours ToHours() => new(Operating, Empty, Few, Full, Fill);
    }

    public static async Task<RhythmResponse> GetAsync(PulseDbContext db, DataSource source, CancellationToken ct)
    {
        var days = await SourceDays.GetAsync(db, source.Id, ct);
        var byStation = new Dictionary<long, (Accumulator Weekday, Accumulator Weekend)>();
        var stations = new List<RhythmStation>();

        var connection = (NpgsqlConnection)db.Database.GetDbConnection();
        var opened = connection.State != System.Data.ConnectionState.Open;
        if (opened) await connection.OpenAsync(ct);
        try
        {
            await using (var command = new NpgsqlCommand(HoursSql, connection) { CommandTimeout = 30 })
            {
                command.Parameters.Add(new NpgsqlParameter("source", NpgsqlDbType.Varchar) { Value = source.Id });
                command.Parameters.Add(new NpgsqlParameter("zone", NpgsqlDbType.Text) { Value = LocalDay.TimeZoneId });
                command.Parameters.Add(new NpgsqlParameter("days", NpgsqlDbType.Array | NpgsqlDbType.Date) { Value = days.ToArray() });
                command.Parameters.Add(new NpgsqlParameter("weekend", NpgsqlDbType.Array | NpgsqlDbType.Boolean)
                {
                    Value = days.Select(d => !BarcelonaCalendar.IsWorkday(d)).ToArray(),
                });
                await using var reader = await command.ExecuteReaderAsync(ct);
                while (await reader.ReadAsync(ct))
                {
                    var id = reader.GetInt64(0);
                    if (!byStation.TryGetValue(id, out var pair)) byStation[id] = pair = (new Accumulator(), new Accumulator());
                    var target = reader.GetBoolean(1) ? pair.Weekend : pair.Weekday;
                    var hour = reader.GetInt32(2);
                    target.Operating[hour] = reader.GetInt32(3);
                    target.Empty[hour] = reader.GetInt32(4);
                    target.Few[hour] = reader.GetInt32(5);
                    target.Full[hour] = reader.GetInt32(6);
                    var bikes = reader.GetInt64(7);
                    var places = bikes + reader.GetInt64(8);
                    target.Fill[hour] = places == 0 ? null : (int)Math.Round(100.0 * bikes / places);
                }
            }

            await using (var command = new NpgsqlCommand(StationsSql, connection) { CommandTimeout = StationQueries.QueryTimeoutSeconds })
            {
                command.Parameters.Add(new NpgsqlParameter("source", NpgsqlDbType.Varchar) { Value = source.Id });
                await using var reader = await command.ExecuteReaderAsync(ct);
                while (await reader.ReadAsync(ct))
                {
                    if (!byStation.TryGetValue(reader.GetInt64(0), out var pair)) continue;
                    stations.Add(new RhythmStation(
                        reader.GetInt64(0), reader.GetString(1), reader.GetString(2),
                        reader.IsDBNull(3) ? null : reader.GetString(3),
                        reader.IsDBNull(4) ? null : reader.GetString(4),
                        reader.IsDBNull(5) ? null : reader.GetString(5),
                        reader.GetDouble(6), reader.GetDouble(7),
                        reader.IsDBNull(8) ? null : reader.GetInt32(8),
                        reader.IsDBNull(9) ? null : reader.GetDouble(9),
                        pair.Weekday.ToHours(), pair.Weekend.ToHours()));
                }
            }
        }
        finally
        {
            if (opened) await connection.CloseAsync();
        }

        stations.Sort((a, b) => string.CompareOrdinal(a.Name, b.Name));
        return new RhythmResponse(
            source.ToRef(), (int)HistorySummaries.Step.TotalMinutes, (int)source.StalenessTolerance.TotalMinutes,
            [.. days.Where(BarcelonaCalendar.IsWorkday)], [.. days.Where(d => !BarcelonaCalendar.IsWorkday(d))], stations);
    }
}
