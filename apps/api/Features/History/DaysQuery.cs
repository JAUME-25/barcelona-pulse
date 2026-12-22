using BarcelonaPulse.Api.Features.Sources;
using BarcelonaPulse.Api.Features.Stations;
using BarcelonaPulse.Api.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using NpgsqlTypes;

namespace BarcelonaPulse.Api.Features.History;

/// <summary>La red durante una hora de un día: la media de sus pasos de 5 minutos con dato.</summary>
/// <param name="Hour">Hora de reloj de Barcelona, de 0 a 23 (en el cambio de octubre, las dos 02 juntas).</param>
/// <param name="WithData">Estaciones con dato.</param>
/// <param name="Empty">Estaciones sin bicis.</param>
/// <param name="Full">Estaciones sin anclajes libres.</param>
/// <param name="Bikes">Bicis ancladas; nula si ninguna estación publica los dos recuentos.</param>
public sealed record DayHour(int Hour, int WithData, int Empty, int Full, int? Bikes);

/// <summary>Un día importado y su forma. Una hora sin ningún paso con dato no sale: no es un cero.</summary>
public sealed record DayShape(DateOnly Day, IReadOnlyList<DayHour> Hours);

/// <summary>Los días importados de una fuente, en orden.</summary>
public sealed record DaysResponse(SourceRef Source, IReadOnlyList<DayShape> Days);

/// <summary>La forma de cada día importado, leída del resumen por paso (ADR 0015).</summary>
public static class DaysQuery
{
    private const string Sql = """
        SELECT (t.at AT TIME ZONE @zone)::date AS day,
               extract(hour FROM t.at AT TIME ZONE @zone)::int AS hour,
               round(avg(t.stations_with_data))::int,
               round(avg(t.stations_empty))::int,
               round(avg(t.stations_full))::int,
               round(avg(t.bikes_available))::int
        FROM timeline_summaries t
        WHERE t.source_id = @source AND (t.at AT TIME ZONE @zone)::date = ANY(@days)
        GROUP BY 1, 2
        ORDER BY 1, 2
        """;

    public static async Task<DaysResponse> GetAsync(PulseDbContext db, DataSource source, CancellationToken ct)
    {
        var days = await SourceDays.GetAsync(db, source.Id, ct);
        var hours = days.ToDictionary(d => d, _ => new List<DayHour>(24));

        var connection = (NpgsqlConnection)db.Database.GetDbConnection();
        var opened = connection.State != System.Data.ConnectionState.Open;
        if (opened) await connection.OpenAsync(ct);
        try
        {
            await using var command = new NpgsqlCommand(Sql, connection) { CommandTimeout = StationQueries.QueryTimeoutSeconds };
            command.Parameters.Add(new NpgsqlParameter("source", NpgsqlDbType.Varchar) { Value = source.Id });
            command.Parameters.Add(new NpgsqlParameter("zone", NpgsqlDbType.Text) { Value = LocalDay.TimeZoneId });
            command.Parameters.Add(new NpgsqlParameter("days", NpgsqlDbType.Array | NpgsqlDbType.Date) { Value = days.ToArray() });
            await using var reader = await command.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
            {
                hours[reader.GetFieldValue<DateOnly>(0)].Add(new DayHour(
                    reader.GetInt32(1), reader.GetInt32(2), reader.GetInt32(3), reader.GetInt32(4),
                    reader.IsDBNull(5) ? null : reader.GetInt32(5)));
            }
        }
        finally
        {
            if (opened) await connection.CloseAsync();
        }

        return new DaysResponse(source.ToRef(), days.ConvertAll(d => new DayShape(d, hours[d])));
    }
}
