using System.ComponentModel;
using BarcelonaPulse.Api.Features.Stations;
using BarcelonaPulse.Api.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace BarcelonaPulse.Api.Features.History;

public static class RhythmEndpoints
{
    public static RouteGroupBuilder MapRhythmEndpoints(this RouteGroupBuilder api)
    {
        api.MapGet("/sources/{id}/rhythm", GetRhythm)
            .WithTags("History")
            .WithName("GetRhythm")
            .WithSummary("El ritmo de la red: cómo estuvo cada estación a cada hora en los días importados")
            .WithDescription(
                "Por estación, tipo de día (laborable, o fin de semana y festivos) y hora de Barcelona: en cuántos " +
                "pasos de 5 minutos estuvo operativa, vacía, con pocas bicis o llena, y su ocupación media. " +
                "Es lo que pasó en los días importados, no una previsión. Lleva ETag, como los demás " +
                "recursos del histórico.")
            .Produces<RhythmResponse>()
            .Produces(StatusCodes.Status304NotModified)
            .ProducesProblem(StatusCodes.Status404NotFound)
            .ProducesProblem(StatusCodes.Status503ServiceUnavailable);
        return api;
    }

    private static async Task<IResult> GetRhythm(
        [Description("Identificador de la fuente.")] string id,
        HttpContext http, PulseDbContext db, CompressedJsonCache cache, CancellationToken ct)
    {
        var source = await db.DataSources.AsNoTracking().FirstOrDefaultAsync(s => s.Id == id, ct);
        if (source is null) return StationsEndpoints.SourceNotFound(id);

        var key = $"rhythm:{await DataVersion.ForAllAsync(db, source, ct)}";
        if (HttpValidators.ClientHas(http, key)) return HttpValidators.NotModified();

        try
        {
            var response = await cache.GetAsync(key, () => RhythmQuery.GetAsync(db, source, ct), ct);
            return response.ToResult(http);
        }
        catch (ComputationBusyException busy)
        {
            return busy.ToProblem(http);
        }
    }
}
