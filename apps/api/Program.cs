using System.IO.Compression;
using BarcelonaPulse.Api.Features.History;
using BarcelonaPulse.Api.Features.Ingestion;
using BarcelonaPulse.Api.Features.Ingestion.BicingArchive;
using BarcelonaPulse.Api.Features.Ingestion.BicingLive;
using BarcelonaPulse.Api.Features.Scenarios;
using BarcelonaPulse.Api.Features.Sources;
using BarcelonaPulse.Api.Features.Stations;
using BarcelonaPulse.Api.Features.Trips;
using BarcelonaPulse.Api.Infrastructure;
using Microsoft.AspNetCore.Diagnostics.HealthChecks;
using Microsoft.AspNetCore.ResponseCompression;

var builder = WebApplication.CreateBuilder(args);

if (!builder.Environment.IsDevelopment())
{
    builder.Logging.ClearProviders();
    builder.Logging.AddJsonConsole();
}

builder.Services.AddPulseDatabase();
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddScoped<StationIngestor>();
builder.Services.AddScoped<ObservationPurger>();
builder.Services.AddScoped<StudyAreaLoader>();
// Días enteros, ritmos y patrones ya calculados, hasta la siguiente ingesta o purga de su fuente
// (la versión de los datos va en la clave). El tamaño, en bytes: un día ocupa unos 160 KB.
builder.Services.AddMemoryCache(o => o.SizeLimit = 64 * 1024 * 1024);
builder.Services.AddScoped<CompressedJsonCache>();
// Las ingestas que se quedaron «en marcha» por un proceso que murió, cerradas como fallidas.
builder.Services.AddHostedService<IngestionJanitor>();
builder.Services.AddHttpClient<BicingArchiveDownloader>(http =>
{
    http.Timeout = TimeSpan.FromMinutes(5);
    http.DefaultRequestHeaders.UserAgent.ParseAdd("BarcelonaPulse/0.1 (+https://github.com/JAUME-25/barcelona-pulse)");
});
// El feed de tiempo real, apagado mientras no se pida (BicingLive:Enabled). Sin redirecciones: la de
// un token no válido lleva a una página HTML.
builder.Services.Configure<BicingLiveOptions>(builder.Configuration.GetSection(BicingLiveOptions.Section));
builder.Services.AddHttpClient<BicingLiveClient>(http =>
{
    http.Timeout = TimeSpan.FromSeconds(30);
    http.DefaultRequestHeaders.UserAgent.ParseAdd("BarcelonaPulse/0.1 (+https://github.com/JAUME-25/barcelona-pulse)");
}).ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler
{
    AllowAutoRedirect = false,
    // El servicio guarda el cliente mientras vive la API: así vuelve a resolver el nombre del portal.
    PooledConnectionLifetime = TimeSpan.FromMinutes(15),
});
builder.Services.AddHostedService<BicingLivePoller>();
builder.Services.AddProblemDetails();
// Las respuestas de estaciones pesan ~280 KB sin comprimir con datos reales. La API no usa
// cookies ni datos secretos, así que comprimir también en HTTPS no expone nada (BREACH).
builder.Services.AddResponseCompression(o =>
{
    o.EnableForHttps = true;
    o.MimeTypes = ResponseCompressionDefaults.MimeTypes.Concat(["application/problem+json"]);
});
// Con el nivel por defecto (el más rápido), Brotli comprimía peor que gzip (67 KB frente a 45 KB).
builder.Services.Configure<BrotliCompressionProviderOptions>(o => o.Level = CompressionLevel.Optimal);
builder.Services.Configure<GzipCompressionProviderOptions>(o => o.Level = CompressionLevel.Optimal);
builder.Services.ConfigureHttpJsonOptions(o => ServiceRegistration.ConfigureApiJson(o.SerializerOptions));
builder.Services.AddOpenApi(o => o.AddDocumentTransformer((document, _, _) =>
{
    document.Info.Title = "Barcelona Pulse API";
    document.Info.Version = "v1";
    document.Info.Description =
        "Estaciones de Bicing y su estado. Distingue datos observados de datos sintéticos de demostración.";
    return Task.CompletedTask;
}));
builder.Services.AddHealthChecks().AddDbContextCheck<PulseDbContext>("database", tags: ["ready"]);
builder.Services.AddPulseCors(builder.Configuration);
builder.Services.AddPulseForwardedHeaders(builder.Configuration);
builder.Services.AddPulseRateLimiting(builder.Configuration);

var app = builder.Build();

// Comandos de operación (migrate, ingest). No se exponen por HTTP.
if (CommandLine.IsCommand(args))
{
    return await CommandLine.RunAsync(app.Services, args);
}

// Primero: el resto (límite por IP incluido) ya ve la IP del cliente, no la del proxy.
app.UseForwardedHeaders();
// Antes del límite y del manejo de errores, para ver también los 429 y los 5xx.
app.UsePulseRequestLogging();
app.UseResponseCompression();
app.UseExceptionHandler();
app.UseStatusCodePages();
app.UseCors();
app.UseRateLimiter();

// El contrato, bajo /api: detrás de nginx solo pasa /api y /health/ready, y la página
// «Contrato de la API» de la web (/contrato.html) lo lee de aquí, no de una copia.
app.MapOpenApi("/api/openapi/{documentName}.json");
app.MapHealthChecks("/health/live", new HealthCheckOptions { Predicate = _ => false });
// Esta consulta la base de datos y nginx la deja pasar: con el mismo límite por IP que la API.
app.MapHealthChecks("/health/ready", new HealthCheckOptions { Predicate = c => c.Tags.Contains("ready") })
    .RequireRateLimiting(ServiceRegistration.ApiRateLimitPolicy);

var api = app.MapGroup("/api").RequireRateLimiting(ServiceRegistration.ApiRateLimitPolicy);
api.MapSourcesEndpoints();
api.MapIngestionsEndpoints();
api.MapStationsEndpoints();
api.MapTimelineEndpoints();
api.MapDaysEndpoints();
api.MapRhythmEndpoints();
api.MapNearbyEndpoints();
api.MapScenariosEndpoints();

await app.RunAsync();
return 0;
