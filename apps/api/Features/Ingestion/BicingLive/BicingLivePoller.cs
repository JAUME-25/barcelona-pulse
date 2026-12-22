using BarcelonaPulse.Api.Features.Ingestion.BicingArchive;
using Microsoft.Extensions.Options;

namespace BarcelonaPulse.Api.Features.Ingestion.BicingLive;

/// <summary>
/// Pide el feed de tiempo real cada cinco minutos, el paso con que se publica, e ingiere cada
/// instantánea nueva por el mismo camino que el histórico (ADR 0018). Es considerado con el portal:
/// una instantánea ya vista no se ingiere, los atributos de las estaciones se piden cada hora, un
/// fallo pasajero alarga la espera y un rechazo (token no válido, IP bloqueada) lo para hasta que
/// alguien reinicie la API.
/// </summary>
public sealed class BicingLivePoller(
    BicingLiveClient client, IServiceScopeFactory scopes, IOptions<BicingLiveOptions> options, TimeProvider clock,
    ILogger<BicingLivePoller> logger) : BackgroundService
{
    public const string Trigger = "live";
    public static readonly TimeSpan Interval = BicingLiveAdapter.Step;
    public static readonly TimeSpan MaxWait = TimeSpan.FromHours(1);

    /// <summary>Los atributos (nombre, sitio, capacidad) casi no cambian: el documento más pesado, cada hora.</summary>
    public static readonly TimeSpan InfoLifetime = TimeSpan.FromHours(1);

    private byte[]? _info;
    private DateTimeOffset _infoFetchedAt;
    private DateTimeOffset? _lastSnapshot;
    private int _failures;

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (!options.Value.Enabled)
        {
            return;
        }

        if (string.IsNullOrWhiteSpace(options.Value.Token))
        {
            logger.LogError("La ingesta en directo está activada pero falta BicingLive__Token: no arranca");
            return;
        }

        try
        {
            while (await PollAsync(stoppingToken) is { } wait)
            {
                await Task.Delay(wait, clock, stoppingToken);
            }
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            // Parando la API.
        }
    }

    /// <summary>Una vuelta: pide, ingiere si hay algo nuevo y dice cuánto esperar. Nulo: no volver a pedir.</summary>
    public async Task<TimeSpan?> PollAsync(CancellationToken ct)
    {
        try
        {
            return await PollOnceAsync(ct);
        }
        catch (Exception ex) when (ex is not OperationCanceledException || !ct.IsCancellationRequested)
        {
            // Un documento con otra forma o un fallo de la base de datos: el ingestor ya ha dejado la
            // ejecución fallida. Nada de esto puede tumbar la API.
            logger.LogWarning(ex, "La instantánea en directo no ha entrado");
            return Backoff();
        }
    }

    private async Task<TimeSpan?> PollOnceAsync(CancellationToken ct)
    {
        var token = options.Value.Token!.Trim();
        var status = await client.GetAsync(options.Value.StatusUrl, token, ct);
        if (status is not LiveResponse.Document { Json: var statusJson })
        {
            return await FailedAsync(status, "estado", ct);
        }

        var snapshot = BicingLiveAdapter.SnapshotAt(statusJson);
        if (snapshot == _lastSnapshot)
        {
            _failures = 0;
            return Interval;
        }

        var fetchedNow = false;
        if (_info is null || clock.GetUtcNow() - _infoFetchedAt >= InfoLifetime)
        {
            if (await FetchInfoAsync(token, ct) is { } failure) return await FailedAsync(failure, "información", ct);
            fetchedNow = true;
        }

        var batch = Read(statusJson);
        if (!fetchedNow && HasUnknownStation(batch))
        {
            // Una estación que los atributos guardados no traen: recién dada de alta. Se piden otra vez
            // para no rechazar sus observaciones hasta la hora siguiente.
            if (await FetchInfoAsync(token, ct) is { } failure) return await FailedAsync(failure, "información", ct);
            batch = Read(statusJson);
        }

        await using var scope = scopes.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<StationIngestor>().IngestAsync(batch, Trigger, ct);
        _lastSnapshot = snapshot;
        _failures = 0;
        return Interval;
    }

    private IngestionBatch Read(byte[] statusJson) =>
        BicingLiveAdapter.Read(statusJson, _info!, "feed de tiempo real", BicingLiveAdapter.Fingerprint(statusJson, _info!));

    private static bool HasUnknownStation(IngestionBatch batch)
    {
        var known = batch.Stations.Select(s => s.SourceStationId).ToHashSet(StringComparer.Ordinal);
        return batch.Observations.Any(o => !known.Contains(o.SourceStationId));
    }

    /// <summary>Pide los atributos y los guarda; devuelve el fallo, si lo hay.</summary>
    private async Task<LiveResponse?> FetchInfoAsync(string token, CancellationToken ct)
    {
        var info = await client.GetAsync(options.Value.InfoUrl, token, ct);
        if (info is not LiveResponse.Document { Json: var json })
        {
            return info;
        }

        _info = json;
        _infoFetchedAt = clock.GetUtcNow();
        return null;
    }

    private async Task<TimeSpan?> FailedAsync(LiveResponse response, string what, CancellationToken ct)
    {
        switch (response)
        {
            case LiveResponse.Refused refused:
                logger.LogError("Ingesta en directo parada hasta reiniciar la API: {Reason} ({Document})", refused.Reason, what);
                await RecordAsync($"Parada: {refused.Reason} ({what}).", ct);
                return null;
            case LiveResponse.Throttled throttled:
                var wait = Max(throttled.RetryAfter ?? TimeSpan.Zero, Backoff());
                logger.LogWarning("El portal pide menos peticiones ({Document}): siguiente en {Wait}", what, wait);
                return wait;
            case LiveResponse.Unavailable unavailable:
                // Solo el primero de una racha queda en el registro: una noche caído no son cien filas.
                if (_failures == 0) await RecordAsync($"{unavailable.Reason} ({what}).", ct);
                var delay = Backoff();
                logger.LogWarning("El feed no responde: {Reason} ({Document}); siguiente en {Wait}", unavailable.Reason, what, delay);
                return delay;
            default:
                throw new InvalidOperationException($"Respuesta inesperada: {response.GetType().Name}.");
        }
    }

    private async Task RecordAsync(string error, CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<StationIngestor>().RecordFailureAsync(
            BicingArchiveAdapter.Source, BicingLiveAdapter.AdapterName, BicingLiveAdapter.AdapterVersion,
            "feed de tiempo real", Trigger, error, ct);
    }

    /// <summary>5, 10, 20, 40 y 60 minutos: cada fallo seguido dobla la espera, hasta una hora.</summary>
    private TimeSpan Backoff()
    {
        var wait = Interval * Math.Pow(2, Math.Min(_failures, 4));
        _failures++;
        return wait < MaxWait ? wait : MaxWait;
    }

    private static TimeSpan Max(TimeSpan a, TimeSpan b) => a > b ? a : b;
}
