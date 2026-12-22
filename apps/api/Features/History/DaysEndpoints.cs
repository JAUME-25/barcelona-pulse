using System.ComponentModel;
using BarcelonaPulse.Api.Features.Sources;
using BarcelonaPulse.Api.Features.Stations;
using BarcelonaPulse.Api.Infrastructure;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;

namespace BarcelonaPulse.Api.Features.History;

public static class DaysEndpoints
{
    public static RouteGroupBuilder MapDaysEndpoints(this RouteGroupBuilder api)
    {
        api.MapGet("/sources/{id}/days", ListDays)
            .WithTags("History")
            .WithName("ListDays")
            .WithSummary("Los días importados de una fuente, con su forma: la red hora a hora")
            .WithDescription(
                "Por cada día importado y cada hora de Barcelona, la media de sus pasos de 5 minutos: " +
                "estaciones vacías, llenas y con dato, y bicis ancladas. Sirve para elegir un día de un " +
                "vistazo. Lleva ETag, como los demás recursos del histórico.")
            .Produces(StatusCodes.Status304NotModified)
            .ProducesProblem(StatusCodes.Status404NotFound);
        api.MapGet("/sources/{id}/days/{day}", GetDay)
            .WithTags("History")
            .WithName("GetDay")
            .WithSummary("Un día entero: el estado de todas las estaciones cada 5 minutos")
            .WithDescription(
                "Cada paso aplica la misma regla que GET /api/stations?at=…. Las series de cada estación " +
                "son un carácter por paso, así que el día cabe en unos 160 KB con Brotli y moverse por él " +
                "no vuelve a llamar a la API. Solo los días importados (`days` en GET /api/sources). Lleva " +
                "ETag: con If-None-Match responde 304 mientras no entren ni salgan datos de la fuente.")
            .Produces<DayResponse>()
            .Produces(StatusCodes.Status304NotModified)
            .ProducesProblem(StatusCodes.Status404NotFound)
            .ProducesProblem(StatusCodes.Status503ServiceUnavailable);
        return api;
    }

    private static async Task<Results<Ok<DaysResponse>, StatusCodeHttpResult, ProblemHttpResult>> ListDays(
        [Description("Identificador de la fuente.")] string id,
        HttpContext http, PulseDbContext db, CancellationToken ct)
    {
        var source = await db.DataSources.AsNoTracking().FirstOrDefaultAsync(s => s.Id == id, ct);
        if (source is null) return StationsEndpoints.SourceNotFound(id);

        var version = await DataVersion.ForAllAsync(db, source, ct);
        if (HttpValidators.ClientHas(http, $"days:{version}")) return HttpValidators.NotModified();

        return TypedResults.Ok(await DaysQuery.GetAsync(db, source, ct));
    }

    private static async Task<IResult> GetDay(
        [Description("Identificador de la fuente.")] string id,
        [Description("El día, en el calendario de Barcelona (AAAA-MM-DD).")] DateOnly day,
        HttpContext http, PulseDbContext db, CompressedJsonCache cache, TimeProvider clock, CancellationToken ct)
    {
        var source = await db.DataSources.AsNoTracking().FirstOrDefaultAsync(s => s.Id == id, ct);
        if (source is null) return StationsEndpoints.SourceNotFound(id);

        if (!(await SourceDays.GetAsync(db, source.Id, ct)).Contains(day))
        {
            return TypedResults.Problem(statusCode: StatusCodes.Status404NotFound,
                title: "Día no importado", detail: $"La fuente '{id}' no tiene importado el {day:yyyy-MM-dd}.");
        }

        // La versión de toda la fuente, no la del día: lleva atributos de estación (la primera y la
        // última publicación) que cualquier día importado puede cambiar (ADR 0014). El día en curso
        // cambia además con cada paso.
        var now = clock.GetUtcNow();
        var version = await DataVersion.ForAllAsync(db, source, ct);
        var passing = LocalDay.For(day).Contains(now) ? $":{now.ToUnixTimeSeconds() / (long)DayQuery.Step.TotalSeconds}" : "";
        var key = $"day:{day:yyyy-MM-dd}{passing}:{version}";
        if (HttpValidators.ClientHas(http, key)) return HttpValidators.NotModified();

        try
        {
            var response = await cache.GetAsync(key, () => DayQuery.GetAsync(db, source, day, now, ct), ct);
            return response.ToResult(http);
        }
        catch (ComputationBusyException busy)
        {
            return busy.ToProblem(http);
        }
    }
}
