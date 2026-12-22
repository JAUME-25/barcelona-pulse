using BarcelonaPulse.Api.Features.Sources;
using BarcelonaPulse.Api.Features.Stations;
using BarcelonaPulse.Api.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using NpgsqlTypes;

namespace BarcelonaPulse.Api.Features.Trips;

/// <summary>Los días en que se trabaja en Barcelona, o los demás (sábados, domingos y festivos).</summary>
public enum TripDays
{
    Workday,
    DayOff,
}

/// <summary>
/// Una estación al alcance y lo que pasó en ella cada día. Las dos listas tienen una serie por día
/// de <c>days</c>, y cada serie, un carácter por paso.
/// </summary>
/// <param name="Id">Identificador interno de la estación.</param>
/// <param name="SourceStationId">Identificador tal como lo publica la fuente.</param>
/// <param name="Name">Nombre publicado por la fuente.</param>
/// <param name="Address">Dirección, si la fuente la publica.</param>
/// <param name="District">Distrito, si la fuente lo publica.</param>
/// <param name="Neighbourhood">Barrio, si la fuente lo publica.</param>
/// <param name="Longitude">Longitud WGS84.</param>
/// <param name="Latitude">Latitud WGS84.</param>
/// <param name="Capacity">Capacidad publicada; nula si la fuente no la da.</param>
/// <param name="DistanceMeters">Metros en línea recta hasta la estación pedida.</param>
/// <param name="LastSeenAt">Última publicación de la estación en lo importado.</param>
/// <param name="Pickup">
/// Si se podía coger una bici: <c>0</c> ninguna, <c>1</c> las había pero ninguna eléctrica, <c>2</c>
/// alguna eléctrica, <c>3</c> las había sin que la fuente diga si eran eléctricas, <c>x</c> la estación
/// no prestaba y <c>_</c> sin dato. Falta de dato no es cero, y cerrada no es vacía.
/// </param>
/// <param name="Dropoff">
/// Si se podía dejar: <c>0</c> ningún anclaje libre, <c>1</c> alguno, <c>x</c> la estación no admitía
/// devoluciones y <c>_</c> sin dato.
/// </param>
public sealed record NearbyStation(
    long Id,
    string SourceStationId,
    string Name,
    string? Address,
    string? District,
    string? Neighbourhood,
    double Longitude,
    double Latitude,
    int? Capacity,
    int DistanceMeters,
    DateTimeOffset LastSeenAt,
    IReadOnlyList<string> Pickup,
    IReadOnlyList<string> Dropoff);

/// <summary>Una estación y las que tiene al lado, día por día: la materia prima de «Mi trayecto».</summary>
/// <param name="Source">Fuente consultada, con su tipo.</param>
/// <param name="SourceStationId">La estación pedida; es la primera de <c>stations</c>.</param>
/// <param name="RadiusMeters">Hasta dónde se mira, en línea recta.</param>
/// <param name="DayType">Qué días se cuentan.</param>
/// <param name="Days">Los días contados, en orden: los últimos que haya completos de ese tipo.</param>
/// <param name="StepMinutes">Minutos entre pasos.</param>
/// <param name="Steps">
/// Pasos de cada serie. El paso <c>i</c> es el reloj de Barcelona <c>i · stepMinutes</c> minutos después
/// de las 00:00; sigue dos horas más allá de la medianoche, para los trayectos que la cruzan.
/// </param>
/// <param name="ToleranceMinutes">Antigüedad máxima de una observación para contar como dato.</param>
/// <param name="Stations">La pedida y las que estén a menos del radio, de cerca a lejos.</param>
public sealed record NearbyResponse(
    SourceRef Source,
    string SourceStationId,
    int RadiusMeters,
    TripDays DayType,
    IReadOnlyList<DateOnly> Days,
    int StepMinutes,
    int Steps,
    int ToleranceMinutes,
    IReadOnlyList<NearbyStation> Stations);

/// <summary>
/// Qué pasó en una estación y en sus vecinas cada 5 minutos de cada día importado (ADR 0020). Da
/// hechos, no una recomendación: con ellos la web cuenta en cuántos días se pudo coger y dejar la
/// bici a cualquier hora sin volver a preguntar. Cada paso aplica la regla del mapa
/// (<see cref="StationStateRules"/>, ADR 0005).
/// </summary>
public static class NearbyQuery
{
    public const int RadiusMeters = 400;

    /// <summary>Días como mucho: doce semanas de laborables. Más atrás, la red ya era otra.</summary>
    public const int MaxDays = 60;

    private const int MaxStations = 16;
    private const int StepMinutes = 5;
    private const int StepsPerDay = 26 * 60 / StepMinutes;

    private static readonly TimeZoneInfo Zone = TimeZoneInfo.FindSystemTimeZoneById(LocalDay.TimeZoneId);

    // La distancia, en metros sobre el elipsoide (ADR 0004). Con los atributos más recientes de cada
    // estación: son los que se encontrará quien vaya.
    private const string StationsSql = """
        WITH latest AS (
            SELECT DISTINCT ON (s.id) s.id, s.source_station_id, s.last_seen_at,
                   v.name, v.address, v.district, v.neighbourhood, v.location, v.capacity
            FROM stations s
            JOIN station_versions v ON v.station_id = s.id
            WHERE s.source_id = @source
            ORDER BY s.id, v.valid_to DESC NULLS FIRST, v.first_seen_at DESC
        )
        SELECT l.id, l.source_station_id, l.name, l.address, l.district, l.neighbourhood,
               ST_X(l.location), ST_Y(l.location), l.capacity,
               ST_Distance(l.location::geography, o.location::geography), l.last_seen_at
        FROM latest o
        JOIN latest l ON ST_DWithin(l.location::geography, o.location::geography, @radius)
        WHERE o.source_station_id = @station
        ORDER BY l.id <> o.id, 10, l.name
        LIMIT @limit
        """;

    // Cada tramo (un día de una estación) baja por el índice (station_id, observed_at).
    private const string ObservationsSql = """
        SELECT s.id, d.day::int, o.observed_at, o.status, o.bikes_available, o.ebikes_available,
               o.docks_available, o.is_renting, o.is_returning
        FROM unnest(@stations) AS s(id)
        CROSS JOIN unnest(@starts, @ends) WITH ORDINALITY AS d(starts, ends, day)
        CROSS JOIN LATERAL (
            SELECT so.observed_at, so.status, so.bikes_available, so.ebikes_available, so.docks_available,
                   so.is_renting, so.is_returning
            FROM station_observations so
            WHERE so.station_id = s.id AND so.observed_at BETWEEN d.starts AND d.ends
        ) o
        ORDER BY s.id, d.day, o.observed_at
        """;

    /// <summary>Lo que pasó alrededor de una estación, o nulo si la fuente no la ha publicado nunca.</summary>
    public static async Task<NearbyResponse?> GetAsync(
        PulseDbContext db, DataSource source, string sourceStationId, TripDays dayType, DateTimeOffset now, CancellationToken ct)
    {
        var days = (await SourceDays.GetAsync(db, source.Id, ct))
            .Where(d => BarcelonaCalendar.IsWorkday(d) == (dayType == TripDays.Workday))
            .Select(d => (Day: d, Instants: InstantsOf(d)))
            // Un día a medias no se cuenta: las horas que faltan no son un fallo.
            .Where(d => d.Instants[^1] <= now)
            .TakeLast(MaxDays)
            .ToList();

        var connection = (NpgsqlConnection)db.Database.GetDbConnection();
        var opened = connection.State != System.Data.ConnectionState.Open;
        if (opened) await connection.OpenAsync(ct);
        try
        {
            var stations = await ReadStationsAsync(connection, source.Id, sourceStationId, ct);
            if (stations.Count == 0) return null;

            var instants = days.ConvertAll(d => d.Instants);
            var observations = await ReadObservationsAsync(
                connection, [.. stations.Select(s => s.Id)], instants, source.StalenessTolerance, ct);
            return new NearbyResponse(
                source.ToRef(), sourceStationId, RadiusMeters, dayType, [.. days.Select(d => d.Day)],
                StepMinutes, StepsPerDay, (int)source.StalenessTolerance.TotalMinutes,
                stations.ConvertAll(s => WithSeries(s, observations, instants, source.StalenessTolerance)));
        }
        finally
        {
            if (opened) await connection.CloseAsync();
        }
    }

    /// <summary>
    /// El instante de cada paso del reloj de un día, en orden. La hora que se salta en marzo no existe
    /// y repite el instante del cambio; de la que se repite en octubre se mira la primera vez.
    /// </summary>
    internal static DateTimeOffset[] InstantsOf(DateOnly day)
    {
        var midnight = day.ToDateTime(TimeOnly.MinValue, DateTimeKind.Unspecified);
        var instants = new DateTimeOffset[StepsPerDay];
        for (var i = 0; i < instants.Length; i++)
        {
            var clock = midnight.AddMinutes(i * StepMinutes);
            if (Zone.IsInvalidTime(clock))
            {
                instants[i] = instants[i - 1];
                continue;
            }

            var offset = Zone.IsAmbiguousTime(clock) ? Zone.GetAmbiguousTimeOffsets(clock).Max() : Zone.GetUtcOffset(clock);
            instants[i] = new DateTimeOffset(clock, offset).ToUniversalTime();
        }

        return instants;
    }

    internal static char EncodePickup(StationState state)
    {
        if (state.Freshness != Freshness.Current || state.Status == ObservationStatus.Unknown) return '_';
        if (state.Status != ObservationStatus.InService || state.IsRenting == false) return 'x';
        return (state.BikesAvailable, state.EbikesAvailable) switch
        {
            (null, _) => '_',
            (0, _) => '0',
            (_, null) => '3',
            (_, 0) => '1',
            _ => '2',
        };
    }

    internal static char EncodeDropoff(StationState state)
    {
        if (state.Freshness != Freshness.Current || state.Status == ObservationStatus.Unknown) return '_';
        if (state.Status != ObservationStatus.InService || state.IsReturning == false) return 'x';
        return state.DocksAvailable switch
        {
            null => '_',
            0 => '0',
            _ => '1',
        };
    }

    private static NearbyStation WithSeries(
        NearbyStation station, Dictionary<(long Station, int Day), List<StationObservation>> observations,
        List<DateTimeOffset[]> days, TimeSpan tolerance)
    {
        var pickup = new string[days.Count];
        var dropoff = new string[days.Count];
        Span<char> bikes = stackalloc char[StepsPerDay];
        Span<char> docks = stackalloc char[StepsPerDay];
        for (var d = 0; d < days.Count; d++)
        {
            var seen = observations.GetValueOrDefault((station.Id, d)) ?? [];
            var next = 0;
            StationObservation? latest = null;
            for (var i = 0; i < StepsPerDay; i++)
            {
                var at = days[d][i];
                while (next < seen.Count && seen[next].ObservedAt <= at) latest = seen[next++];
                var state = StationStateRules.Evaluate(latest, at, tolerance);
                bikes[i] = EncodePickup(state);
                docks[i] = EncodeDropoff(state);
            }

            pickup[d] = new string(bikes);
            dropoff[d] = new string(docks);
        }

        return station with { Pickup = pickup, Dropoff = dropoff };
    }

    private static async Task<List<NearbyStation>> ReadStationsAsync(
        NpgsqlConnection connection, string sourceId, string sourceStationId, CancellationToken ct)
    {
        await using var command = new NpgsqlCommand(StationsSql, connection) { CommandTimeout = StationQueries.QueryTimeoutSeconds };
        command.Parameters.Add(new("source", NpgsqlDbType.Varchar) { Value = sourceId });
        command.Parameters.Add(new("station", NpgsqlDbType.Varchar) { Value = sourceStationId });
        command.Parameters.Add(new("radius", NpgsqlDbType.Double) { Value = (double)RadiusMeters });
        command.Parameters.Add(new("limit", NpgsqlDbType.Integer) { Value = MaxStations });

        var stations = new List<NearbyStation>();
        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
        {
            stations.Add(new NearbyStation(
                Id: reader.GetInt64(0),
                SourceStationId: reader.GetString(1),
                Name: reader.GetString(2),
                Address: reader.IsDBNull(3) ? null : reader.GetString(3),
                District: reader.IsDBNull(4) ? null : reader.GetString(4),
                Neighbourhood: reader.IsDBNull(5) ? null : reader.GetString(5),
                Longitude: reader.GetDouble(6),
                Latitude: reader.GetDouble(7),
                Capacity: reader.IsDBNull(8) ? null : reader.GetInt32(8),
                DistanceMeters: (int)Math.Round(reader.GetDouble(9)),
                LastSeenAt: reader.GetFieldValue<DateTimeOffset>(10),
                Pickup: [],
                Dropoff: []));
        }

        return stations;
    }

    private static async Task<Dictionary<(long Station, int Day), List<StationObservation>>> ReadObservationsAsync(
        NpgsqlConnection connection, long[] stations, List<DateTimeOffset[]> days, TimeSpan tolerance, CancellationToken ct)
    {
        var byDay = new Dictionary<(long Station, int Day), List<StationObservation>>();
        if (days.Count == 0) return byDay;

        await using var command = new NpgsqlCommand(ObservationsSql, connection) { CommandTimeout = StationQueries.QueryTimeoutSeconds };
        command.Parameters.Add(new("stations", NpgsqlDbType.Array | NpgsqlDbType.Bigint) { Value = stations });
        // Desde la tolerancia de antes: la última observación de la víspera decide las 00:00.
        command.Parameters.Add(new("starts", NpgsqlDbType.Array | NpgsqlDbType.TimestampTz)
        {
            Value = days.Select(d => d[0] - tolerance).ToArray(),
        });
        command.Parameters.Add(new("ends", NpgsqlDbType.Array | NpgsqlDbType.TimestampTz)
        {
            Value = days.Select(d => d[^1]).ToArray(),
        });

        await using var reader = await command.ExecuteReaderAsync(ct);
        while (await reader.ReadAsync(ct))
        {
            var key = (Station: reader.GetInt64(0), Day: reader.GetInt32(1) - 1);
            if (!byDay.TryGetValue(key, out var list)) byDay[key] = list = new(StepsPerDay);
            list.Add(new StationObservation
            {
                StationId = key.Station,
                ObservedAt = reader.GetFieldValue<DateTimeOffset>(2),
                Status = SnakeCaseEnum<ObservationStatus>.Parse(reader.GetString(3)),
                BikesAvailable = reader.IsDBNull(4) ? null : reader.GetInt32(4),
                EbikesAvailable = reader.IsDBNull(5) ? null : reader.GetInt32(5),
                DocksAvailable = reader.IsDBNull(6) ? null : reader.GetInt32(6),
                IsRenting = reader.IsDBNull(7) ? null : reader.GetBoolean(7),
                IsReturning = reader.IsDBNull(8) ? null : reader.GetBoolean(8),
            });
        }

        return byDay;
    }
}
