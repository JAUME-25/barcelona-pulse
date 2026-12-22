using System.ComponentModel;
using BarcelonaPulse.Api.Features.Stations;
using BarcelonaPulse.Api.Infrastructure;
using Microsoft.EntityFrameworkCore;

namespace BarcelonaPulse.Api.Features.Trips;

public static class NearbyEndpoints
{
    public static RouteGroupBuilder MapNearbyEndpoints(this RouteGroupBuilder api)
    {
        api.MapGet("/sources/{id}/stations/{stationId}/nearby", GetNearby)
            .WithTags("Trips")
            .WithName("GetNearby")
            .WithSummary("Una estación y las que tiene al lado: si hubo bici y sitio, día por día")
            .WithDescription(
                "La estación pedida y las que estén a 400 m o menos en línea recta. De cada una, si cada 5 " +
                "minutos de cada día se podía coger una bici y si se podía dejar, un carácter por paso. Son " +
                "hechos de los días importados, no una previsión, y sirven para contar en cuántos días salió " +
                "bien un trayecto a cualquier hora. Los días van separados en laborables (de lunes a viernes " +
                "sin festivos de Barcelona) y el resto; como mucho, los 60 últimos. Lleva ETag, como los demás " +
                "recursos del histórico.")
            .Produces<NearbyResponse>()
            .Produces(StatusCodes.Status304NotModified)
            .ProducesValidationProblem()
            .ProducesProblem(StatusCodes.Status404NotFound)
            .ProducesProblem(StatusCodes.Status503ServiceUnavailable);
        return api;
    }

    private static async Task<IResult> GetNearby(
        [Description("Identificador de la fuente.")] string id,
        [Description("Identificador de la estación en la fuente.")] string stationId,
        HttpContext http, PulseDbContext db, CompressedJsonCache cache, TimeProvider clock, CancellationToken ct,
        [Description("Qué días contar: `workday` (por defecto) o `day_off`, los sábados, domingos y festivos.")] string? days = null)
    {
        var dayType = TripDays.Workday;
        if (days is not null && !SnakeCaseEnum<TripDays>.TryParse(days, out dayType))
        {
            return TypedResults.ValidationProblem(new Dictionary<string, string[]>
            {
                ["days"] = [$"Valores admitidos: {string.Join(", ", SnakeCaseEnum<TripDays>.Names)}."],
            });
        }

        var source = await db.DataSources.AsNoTracking().FirstOrDefaultAsync(s => s.Id == id, ct);
        if (source is null) return StationsEndpoints.SourceNotFound(id);
        // El identificador que va a la clave de la caché es el de la base de datos, no lo que llegue.
        var known = await db.Stations.AsNoTracking()
            .Where(s => s.SourceId == source.Id && s.SourceStationId == stationId)
            .Select(s => s.SourceStationId)
            .FirstOrDefaultAsync(ct);
        if (known is null)
        {
            return TypedResults.Problem(statusCode: StatusCodes.Status404NotFound,
                title: "Estación no encontrada", detail: "La fuente no tiene ninguna estación con ese identificador.");
        }

        // Mira todos los días importados: la versión de toda la fuente (ADR 0014).
        var version = await DataVersion.ForAllAsync(db, source, ct);
        var name = SnakeCaseEnum<TripDays>.Name(dayType);
        // Escapado: va en el ETag, y el identificador de una fuente podría llevar comillas.
        var key = $"nearby:{Uri.EscapeDataString(known)}:{name}:{version}";
        if (HttpValidators.ClientHas(http, key)) return HttpValidators.NotModified();

        try
        {
            var response = await cache.GetAsync(
                key,
                async () => await NearbyQuery.GetAsync(db, source, known, dayType, clock.GetUtcNow(), ct)
                    ?? throw new InvalidOperationException($"La estación {known} no tiene ninguna versión."),
                ct);
            return response.ToResult(http);
        }
        catch (ComputationBusyException busy)
        {
            return busy.ToProblem(http);
        }
    }
}
