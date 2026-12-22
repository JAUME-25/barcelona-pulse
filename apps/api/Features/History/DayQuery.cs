using BarcelonaPulse.Api.Features.Sources;
using BarcelonaPulse.Api.Features.Stations;
using BarcelonaPulse.Api.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using NpgsqlTypes;

namespace BarcelonaPulse.Api.Features.History;

/// <summary>
/// Una estación durante el día: una entrada por versión de sus atributos vigente en algún paso, con
/// su estado en cada uno. Las series son un carácter por paso, así que miden lo mismo que
/// <c>steps</c> y el paso <c>i</c> es el carácter <c>i</c>.
/// </summary>
/// <param name="Id">Identificador interno de la estación (el mismo en todas sus versiones).</param>
/// <param name="SourceStationId">Identificador tal como lo publica la fuente.</param>
/// <param name="Name">Nombre publicado por la fuente.</param>
/// <param name="Address">Dirección, si la fuente la publica.</param>
/// <param name="District">Distrito, si la fuente lo publica.</param>
/// <param name="Neighbourhood">Barrio, si la fuente lo publica.</param>
/// <param name="Longitude">Longitud WGS84.</param>
/// <param name="Latitude">Latitud WGS84.</param>
/// <param name="Capacity">Capacidad publicada; nula si la fuente no la da.</param>
/// <param name="Altitude">Altitud en metros publicada por la fuente; nula si no la da.</param>
/// <param name="AssumedUntil">
/// Si es la primera versión conocida, cuándo se publicó: en los pasos anteriores sus atributos se
/// asumen (lo mismo que <c>metadataAssumed</c> en GET /api/stations). Nulo en las demás.
/// </param>
/// <param name="FirstSeenAt">Primera vez que la fuente publicó la estación, en lo importado (como en GET /api/stations).</param>
/// <param name="LastSeenAt">Última publicación de la estación en lo importado (como en GET /api/stations).</param>
/// <param name="States">
/// Estado en cada paso: <c>i</c> en servicio, <c>x</c> en servicio pero ni presta ni admite
/// devoluciones, <c>m</c> en mantenimiento, <c>c</c> cerrada, <c>p</c> prevista, <c>u</c> desconocido
/// según la fuente, <c>s</c> sin dato reciente (la última observación ha caducado), <c>n</c> ninguna
/// observación hasta ese paso y <c>-</c> esta versión no está vigente en ese paso.
/// </param>
/// <param name="Bikes">
/// Bicis disponibles en cada paso, un dígito en base 62 (0-9, A-Z, a-z: «0» es cero y «Z», 35);
/// «_» si no hay cifra. Falta de dato no es cero.
/// </param>
/// <param name="Ebikes">De ellas, las eléctricas, igual codificadas.</param>
/// <param name="Docks">Anclajes libres, igual codificados.</param>
public sealed record DayStation(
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
    DateTimeOffset? AssumedUntil,
    DateTimeOffset FirstSeenAt,
    DateTimeOffset LastSeenAt,
    string States,
    string Bikes,
    string Ebikes,
    string Docks);

/// <summary>Un día entero de una fuente, en hora de Barcelona, en pasos de 5 minutos.</summary>
/// <param name="Source">Fuente consultada, con su tipo.</param>
/// <param name="Day">El día, en el calendario de Barcelona.</param>
/// <param name="From">Primer paso: las 00:00 de Barcelona, en UTC.</param>
/// <param name="StepMinutes">Minutos entre pasos.</param>
/// <param name="Steps">Pasos del día: 288, o 276 y 300 en los de cambio de hora.</param>
/// <param name="Elapsed">Pasos que ya han pasado: todos, salvo que el día sea hoy.</param>
/// <param name="ToleranceMinutes">Antigüedad máxima de una observación para contar como dato.</param>
/// <param name="Truncated">Si había más estaciones que el máximo por respuesta.</param>
/// <param name="Stations">Las estaciones, por nombre, con su estado en cada paso.</param>
public sealed record DayResponse(
    SourceRef Source,
    DateOnly Day,
    DateTimeOffset From,
    int StepMinutes,
    int Steps,
    int Elapsed,
    int ToleranceMinutes,
    bool Truncated,
    IReadOnlyList<DayStation> Stations);

/// <summary>Las series del día, un carácter por paso (ADR 0016).</summary>
public static class DaySeries
{
    private const string Digits = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
    public const char Missing = '_';
    public const char NotInForce = '-';

    /// <summary>
    /// Un recuento como un dígito en base 62. La estación más grande de Bicing tiene 55 anclajes; si
    /// una fuente trajera más de 61 bicis en una estación, sigue por «À» (U+00C0): un carácter por
    /// paso y sin perder la cifra.
    /// </summary>
    public static char Encode(int? value) => value switch
    {
        null => Missing,
        < 0 => throw new ArgumentOutOfRangeException(nameof(value), "Un recuento no es negativo."),
        < 62 => Digits[value.Value],
        _ => (char)('\u00C0' + value.Value - 62),
    };

    public static char Encode(StationState state) => state.Freshness switch
    {
        Freshness.Stale => 's',
        Freshness.None => 'n',
        _ => state.Status switch
        {
            ObservationStatus.InService => state is { IsRenting: false, IsReturning: false } ? 'x' : 'i',
            ObservationStatus.Maintenance => 'm',
            ObservationStatus.Closed => 'c',
            ObservationStatus.Planned => 'p',
            _ => 'u',
        },
    };
}

/// <summary>
/// El estado de todas las estaciones de una fuente en cada paso de un día: todo lo que hace falta
/// para reproducirlo o moverse por él sin volver a la API (ADR 0016). Cada estado sale de
/// <see cref="StationStateRules"/>, la misma regla que GET /api/stations?at=… (ADR 0005).
/// </summary>
public static class DayQuery
{
    public static readonly TimeSpan Step = HistorySummaries.Step;

    private const string VersionsSql = """
        SELECT v.station_id, s.source_station_id, v.name, v.address, v.district, v.neighbourhood,
               ST_X(v.location), ST_Y(v.location), v.capacity, v.valid_from, v.valid_to, v.first_seen_at,
               v.altitude, s.first_seen_at, s.last_seen_at
        FROM station_versions v
        JOIN stations s ON s.id = v.station_id
        WHERE s.source_id = @source
          AND (v.valid_from IS NULL OR v.valid_from <= @to)
          AND (v.valid_to IS NULL OR v.valid_to > @from)
        ORDER BY v.name, v.station_id, v.first_seen_at
        LIMIT @limit
        """;

    // Por estación, la última observación ≤ @from (aunque sea vieja: decide si el estado es «sin dato
    // reciente» o «ninguno») y las de (@from, @to]. Las dos bajan por el índice
    // (station_id, observed_at); no se recorre el histórico.
    private const string ObservationsSql = """
        SELECT s.id, o.observed_at, o.status, o.bikes_available, o.ebikes_available, o.docks_available,
               o.is_renting, o.is_returning
        FROM stations s
        CROSS JOIN LATERAL (
            (SELECT * FROM station_observations so
             WHERE so.station_id = s.id AND so.observed_at <= @from
             ORDER BY so.observed_at DESC
             LIMIT 1)
            UNION ALL
            (SELECT * FROM station_observations so
             WHERE so.station_id = s.id AND so.observed_at > @from AND so.observed_at <= @to)
        ) o
        WHERE s.source_id = @source
        ORDER BY s.id, o.observed_at
        """;

    private sealed record VersionRow(DayStation Station, DateTimeOffset? ValidFrom, DateTimeOffset? ValidTo);

    public static async Task<DayResponse> GetAsync(
        PulseDbContext db, DataSource source, DateOnly day, DateTimeOffset now, CancellationToken ct)
    {
        var window = LocalDay.For(day);
        var steps = (int)(window.Length / Step);
        var last = window.EndUtc - Step;
        var elapsed = now >= last ? steps : now < window.StartUtc ? 0 : (int)((now - window.StartUtc) / Step) + 1;

        var connection = (NpgsqlConnection)db.Database.GetDbConnection();
        var opened = connection.State != System.Data.ConnectionState.Open;
        if (opened) await connection.OpenAsync(ct);
        try
        {
            var versions = await ReadVersionsAsync(connection, source.Id, window.StartUtc, last, ct);
            var truncated = versions.Count > StationQueries.MaxStations;
            if (truncated) versions.RemoveRange(StationQueries.MaxStations, versions.Count - StationQueries.MaxStations);
            var observations = await ReadObservationsAsync(connection, source.Id, window.StartUtc, last, ct);

            return new DayResponse(
                source.ToRef(), day, window.StartUtc, (int)Step.TotalMinutes, steps, elapsed,
                (int)source.StalenessTolerance.TotalMinutes, truncated,
                versions.ConvertAll(v => WithSeries(
                    v, observations.GetValueOrDefault(v.Station.Id) ?? [], window.StartUtc, steps, elapsed, source.StalenessTolerance)));
        }
        finally
        {
            if (opened) await connection.CloseAsync();
        }
    }

    /// <summary>
    /// Recorre los pasos y las observaciones a la vez, las dos en orden: cada observación se mira una
    /// vez. Los pasos que aún no han pasado no se dan por caducados: no están vigentes.
    /// </summary>
    private static DayStation WithSeries(
        VersionRow version, List<StationObservation> observations, DateTimeOffset from, int steps, int elapsed, TimeSpan tolerance)
    {
        Span<char> states = stackalloc char[steps];
        Span<char> bikes = stackalloc char[steps];
        Span<char> ebikes = stackalloc char[steps];
        Span<char> docks = stackalloc char[steps];
        states.Fill(DaySeries.NotInForce);
        bikes.Fill(DaySeries.Missing);
        ebikes.Fill(DaySeries.Missing);
        docks.Fill(DaySeries.Missing);

        var next = 0;
        StationObservation? latest = null;
        for (var i = 0; i < elapsed; i++)
        {
            var at = from + (i * Step);
            while (next < observations.Count && observations[next].ObservedAt <= at) latest = observations[next++];
            if (version.ValidFrom > at || version.ValidTo <= at) continue;

            var state = StationStateRules.Evaluate(latest, at, tolerance);
            states[i] = DaySeries.Encode(state);
            bikes[i] = DaySeries.Encode(state.BikesAvailable);
            ebikes[i] = DaySeries.Encode(state.EbikesAvailable);
            docks[i] = DaySeries.Encode(state.DocksAvailable);
        }

        return version.Station with
        {
            States = new string(states),
            Bikes = new string(bikes),
            Ebikes = new string(ebikes),
            Docks = new string(docks),
        };
    }

    private static async Task<List<VersionRow>> ReadVersionsAsync(
        NpgsqlConnection connection, string sourceId, DateTimeOffset from, DateTimeOffset to, CancellationToken ct)
    {
        await using var command = Command(connection, VersionsSql, sourceId, from, to);
        command.Parameters.Add(new NpgsqlParameter("limit", NpgsqlDbType.Integer) { Value = StationQueries.MaxStations + 1 });

        var rows = new List<VersionRow>();
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
        {
            DateTimeOffset? validFrom = reader.IsDBNull(9) ? null : reader.GetFieldValue<DateTimeOffset>(9);
            rows.Add(new VersionRow(
                new DayStation(
                    Id: reader.GetInt64(0),
                    SourceStationId: reader.GetString(1),
                    Name: reader.GetString(2),
                    Address: reader.IsDBNull(3) ? null : reader.GetString(3),
                    District: reader.IsDBNull(4) ? null : reader.GetString(4),
                    Neighbourhood: reader.IsDBNull(5) ? null : reader.GetString(5),
                    Longitude: reader.GetDouble(6),
                    Latitude: reader.GetDouble(7),
                    Capacity: reader.IsDBNull(8) ? null : reader.GetInt32(8),
                    Altitude: reader.IsDBNull(12) ? null : reader.GetDouble(12),
                    AssumedUntil: validFrom is null ? reader.GetFieldValue<DateTimeOffset>(11) : null,
                    FirstSeenAt: reader.GetFieldValue<DateTimeOffset>(13),
                    LastSeenAt: reader.GetFieldValue<DateTimeOffset>(14),
                    States: string.Empty,
                    Bikes: string.Empty,
                    Ebikes: string.Empty,
                    Docks: string.Empty),
                ValidFrom: validFrom,
                ValidTo: reader.IsDBNull(10) ? null : reader.GetFieldValue<DateTimeOffset>(10)));
        }

        return rows;
    }

    private static async Task<Dictionary<long, List<StationObservation>>> ReadObservationsAsync(
        NpgsqlConnection connection, string sourceId, DateTimeOffset from, DateTimeOffset to, CancellationToken ct)
    {
        await using var command = Command(connection, ObservationsSql, sourceId, from, to);
        var byStation = new Dictionary<long, List<StationObservation>>();
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
        {
            var stationId = reader.GetInt64(0);
            if (!byStation.TryGetValue(stationId, out var list)) byStation[stationId] = list = new(300);
            list.Add(new StationObservation
            {
                StationId = stationId,
                ObservedAt = reader.GetFieldValue<DateTimeOffset>(1),
                Status = SnakeCaseEnum<ObservationStatus>.Parse(reader.GetString(2)),
                BikesAvailable = reader.IsDBNull(3) ? null : reader.GetInt32(3),
                EbikesAvailable = reader.IsDBNull(4) ? null : reader.GetInt32(4),
                DocksAvailable = reader.IsDBNull(5) ? null : reader.GetInt32(5),
                IsRenting = reader.IsDBNull(6) ? null : reader.GetBoolean(6),
                IsReturning = reader.IsDBNull(7) ? null : reader.GetBoolean(7),
            });
        }

        return byStation;
    }

    private static NpgsqlCommand Command(
        NpgsqlConnection connection, string sql, string sourceId, DateTimeOffset from, DateTimeOffset to)
    {
        var command = new NpgsqlCommand(sql, connection) { CommandTimeout = StationQueries.QueryTimeoutSeconds };
        command.Parameters.Add(new NpgsqlParameter("source", NpgsqlDbType.Varchar) { Value = sourceId });
        command.Parameters.Add(new NpgsqlParameter("from", NpgsqlDbType.TimestampTz) { Value = from.ToUniversalTime() });
        command.Parameters.Add(new NpgsqlParameter("to", NpgsqlDbType.TimestampTz) { Value = to.ToUniversalTime() });
        return command;
    }
}
