using System.Collections.Concurrent;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using BarcelonaPulse.Api.Features.Ingestion;
using BarcelonaPulse.Api.Features.Ingestion.BicingLive;
using BarcelonaPulse.Api.Features.Sources;
using BarcelonaPulse.Api.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace BarcelonaPulse.Api.Tests.Integration;

/// <summary>
/// La ingesta en directo contra un portal simulado (el de verdad bloquea la IP del servidor y pide un
/// token personal): qué pide, qué guarda y, sobre todo, cuándo deja de pedir.
/// </summary>
public sealed class BicingLivePollerTests(PostgisDatabase database) : IClassFixture<PostgisDatabase>, IAsyncLifetime
{
    private const string Token = "token-de-mentira";
    private static readonly DateTimeOffset Noon = new(2026, 11, 3, 11, 0, 0, TimeSpan.Zero);

    private readonly Portal _portal = new();
    private readonly MovingClock _clock = new(Noon);
    private readonly LogRecorder _logs = new();

    /// <summary>La base es de toda la clase: cada prueba empieza sin observaciones ni ejecuciones.</summary>
    public async ValueTask InitializeAsync()
    {
        if (!database.Available) return;
        await using var db = database.CreateContext();
        await db.Database.ExecuteSqlRawAsync("TRUNCATE data_sources CASCADE", TestContext.Current.CancellationToken);
    }

    public ValueTask DisposeAsync() => ValueTask.CompletedTask;

    [Fact]
    public async Task Each_new_snapshot_goes_in_once_and_the_token_travels_without_a_scheme()
    {
        database.RequireAvailable();
        await using var services = Services();
        using var poller = Poller(services);
        _portal.Status = Status(Noon, ("1", 5), ("2", 0));
        _portal.Info = Info(Noon, "1", "2");

        Assert.Equal(BicingLivePoller.Interval, await PollAsync(poller));
        // Cinco minutos después el portal aún publica la misma: no se ingiere otra vez.
        _clock.Advance(BicingLivePoller.Interval);
        Assert.Equal(BicingLivePoller.Interval, await PollAsync(poller));
        _clock.Advance(BicingLivePoller.Interval);
        _portal.Status = Status(_clock.GetUtcNow(), ("1", 6), ("2", 1));
        Assert.Equal(BicingLivePoller.Interval, await PollAsync(poller));

        var runs = await RunsAsync();
        Assert.Equal(2, runs.Count);
        Assert.All(runs, r => Assert.Equal((IngestionStatus.Succeeded, "live", 2), (r.Status, r.Trigger, r.ObservationsAccepted)));
        Assert.All(_portal.Authorizations, a => Assert.Equal(Token, a));
        // Los atributos, una vez en toda la hora.
        Assert.Equal((3, 1), (_portal.StatusRequests, _portal.InfoRequests));
        Assert.DoesNotContain(_logs.Messages, m => m.Contains(Token, StringComparison.Ordinal));
    }

    [Fact]
    public async Task The_attributes_are_asked_for_again_after_an_hour_or_when_a_station_is_new()
    {
        database.RequireAvailable();
        await using var services = Services();
        using var poller = Poller(services);
        _portal.Status = Status(Noon, ("1", 5));
        _portal.Info = Info(Noon, "1");
        await PollAsync(poller);

        // Aparece la 7: los atributos guardados no la traen, así que se piden y sus bicis no se pierden.
        _clock.Advance(BicingLivePoller.Interval);
        _portal.Status = Status(_clock.GetUtcNow(), ("1", 5), ("7", 3));
        _portal.Info = Info(_clock.GetUtcNow(), "1", "7");
        await PollAsync(poller);
        Assert.Equal(2, _portal.InfoRequests);
        Assert.Equal((2, 0), ((await RunsAsync())[^1].ObservationsAccepted, (await RunsAsync())[^1].ObservationsRejected));

        _clock.Advance(BicingLivePoller.InfoLifetime);
        _portal.Status = Status(_clock.GetUtcNow(), ("1", 4), ("7", 3));
        await PollAsync(poller);
        Assert.Equal(3, _portal.InfoRequests);
    }

    [Theory]
    [InlineData(HttpStatusCode.Forbidden, null, "403")]
    [InlineData(HttpStatusCode.Unauthorized, null, "401")]
    [InlineData(HttpStatusCode.Found, "/tokens?resource_id=1", "token")]
    [InlineData(HttpStatusCode.NotFound, null, "404")]
    public async Task A_refusal_stops_it_and_says_why(HttpStatusCode code, string? location, string reason)
    {
        database.RequireAvailable();
        await using var services = Services();
        using var poller = Poller(services);
        _portal.Next = () =>
        {
            var response = new HttpResponseMessage(code);
            if (location is not null) response.Headers.Location = new Uri(location, UriKind.Relative);
            return response;
        };

        Assert.Null(await PollAsync(poller));

        Assert.Equal(1, _portal.StatusRequests + _portal.InfoRequests);
        var run = Assert.Single(await RunsAsync());
        Assert.Equal(IngestionStatus.Failed, run.Status);
        Assert.Contains(reason, run.Error, StringComparison.Ordinal);
        Assert.DoesNotContain(Token, run.Error, StringComparison.Ordinal);
    }

    [Fact]
    public async Task Too_many_requests_waits_what_the_portal_asks()
    {
        database.RequireAvailable();
        await using var services = Services();
        using var poller = Poller(services);
        _portal.Next = () =>
        {
            var response = new HttpResponseMessage(HttpStatusCode.TooManyRequests);
            response.Headers.RetryAfter = new RetryConditionHeaderValue(TimeSpan.FromMinutes(42));
            return response;
        };

        Assert.Equal(TimeSpan.FromMinutes(42), await PollAsync(poller));
    }

    [Fact]
    public async Task Passing_failures_double_the_wait_up_to_an_hour_and_leave_one_row()
    {
        database.RequireAvailable();
        await using var services = Services();
        using var poller = Poller(services);
        _portal.Next = () => new HttpResponseMessage(HttpStatusCode.ServiceUnavailable);

        var waits = new List<double>();
        for (var i = 0; i < 6; i++) waits.Add((await PollAsync(poller))!.Value.TotalMinutes);
        Assert.Equal([5, 10, 20, 40, 60, 60], waits);
        Assert.Single(await RunsAsync());

        // Vuelve: entra la instantánea y la espera es otra vez de cinco minutos.
        _portal.Next = null;
        _portal.Status = Status(Noon, ("1", 5));
        _portal.Info = Info(Noon, "1");
        Assert.Equal(BicingLivePoller.Interval, await PollAsync(poller));
        Assert.Equal(IngestionStatus.Succeeded, (await RunsAsync())[^1].Status);
    }

    [Fact]
    public async Task A_page_that_is_not_the_feed_does_not_go_in_nor_bring_it_down()
    {
        database.RequireAvailable();
        await using var services = Services();
        using var poller = Poller(services);
        _portal.Status = "<html>Estem en manteniment</html>";
        _portal.Info = Info(Noon, "1");

        Assert.Equal(BicingLivePoller.Interval, await PollAsync(poller));
        Assert.Equal(TimeSpan.FromMinutes(10), await PollAsync(poller));
        Assert.DoesNotContain(await RunsAsync(), r => r.Status != IngestionStatus.Failed);
    }

    [Fact]
    public async Task Switched_off_or_without_a_token_it_never_asks()
    {
        database.RequireAvailable();
        await using var services = Services();
        foreach (var options in new[] { new BicingLiveOptions { Token = Token }, new BicingLiveOptions { Enabled = true } })
        {
            using var poller = Poller(services, options);
            await poller.StartAsync(TestContext.Current.CancellationToken);
            await poller.ExecuteTask!;
        }

        Assert.Equal(0, _portal.StatusRequests + _portal.InfoRequests);
    }

    [Fact]
    public async Task The_snapshots_of_a_day_are_one_line_in_the_list_of_ingestions()
    {
        database.RequireAvailable();
        await using var services = Services();
        using var poller = Poller(services);
        _portal.Info = Info(Noon, "1", "2");
        for (var i = 0; i < 3; i++)
        {
            _portal.Status = Status(_clock.GetUtcNow(), ("1", i), ("2", 4), ("99", 1));
            await PollAsync(poller);
            _clock.Advance(BicingLivePoller.Interval);
        }

        await using var factory = new ApiFactory(database.ConnectionString);
        var client = factory.CreateClient();
        var ct = TestContext.Current.CancellationToken;
        var list = (await client.GetFromJsonAsync<IngestionsResponse>("/api/sources/bicing-bcn/ingestions", Json, ct))!;

        var day = Assert.Single(list.Ingestions);
        Assert.Equal((3, IngestionStatus.SucceededWithIssues), (day.Runs, day.Status));
        Assert.Equal((9, 6, 3), (day.ObservationsReceived, day.ObservationsAccepted, day.ObservationsRejected));
        Assert.Equal([new DateOnly(2026, 11, 3)], day.Days);
        Assert.Equal((Noon, Noon.AddMinutes(15)), (day.CoveredFrom, day.CoveredTo));
        Assert.Equal([new RejectionGroup(RecordKinds.Observation, RejectionReasons.UnknownStation, 3)], day.Rejections);

        var source = Assert.Single((await client.GetFromJsonAsync<List<SourceSummary>>("/api/sources", Json, ct))!);
        Assert.Equal([new DateOnly(2026, 11, 3)], source.Days);
    }

    private static readonly JsonSerializerOptions Json = CreateJsonOptions();

    private static JsonSerializerOptions CreateJsonOptions()
    {
        var options = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        ServiceRegistration.ConfigureApiJson(options);
        return options;
    }

    private static Task<TimeSpan?> PollAsync(BicingLivePoller poller) => poller.PollAsync(TestContext.Current.CancellationToken);

    private async Task<List<IngestionRun>> RunsAsync()
    {
        await using var db = database.CreateContext();
        return await db.IngestionRuns.AsNoTracking().OrderBy(r => r.Id).ToListAsync(TestContext.Current.CancellationToken);
    }

    private ServiceProvider Services() => new ServiceCollection()
        .AddLogging(b => b.AddProvider(_logs))
        .AddSingleton<TimeProvider>(_clock)
        .AddScoped(_ => database.CreateContext())
        .AddScoped<StationIngestor>()
        .BuildServiceProvider();

    private BicingLivePoller Poller(ServiceProvider services, BicingLiveOptions? options = null) => new(
        new BicingLiveClient(new HttpClient(_portal), _clock),
        services.GetRequiredService<IServiceScopeFactory>(),
        Options.Create(options ?? new BicingLiveOptions { Enabled = true, Token = Token }),
        _clock,
        services.GetRequiredService<ILogger<BicingLivePoller>>());

    private static string Status(DateTimeOffset at, params (string Id, int Bikes)[] stations)
    {
        var seconds = at.ToUnixTimeSeconds();
        var items = stations.Select(s =>
            $$"""{"station_id":{{s.Id}},"num_bikes_available":{{s.Bikes}},"num_bikes_available_types":{"mechanical":{{s.Bikes}},"ebike":0},"num_docks_available":{{20 - s.Bikes}},"last_reported":{{seconds - 30}},"status":"IN_SERVICE","is_installed":1,"is_renting":1,"is_returning":1}""");
        return $$"""{"last_updated":{{seconds}},"ttl":0,"data":{"stations":[{{string.Join(',', items)}}] } }""";
    }

    private static string Info(DateTimeOffset at, params string[] ids)
    {
        var items = ids.Select(id =>
            $$"""{"station_id":{{id}},"name":"C/ PROVA, {{id}}","lat":41.39,"lon":2.17,"altitude":12,"address":"C/ PROVA, {{id}}","cross_street":"02-Eixample/05-el Fort Pienc","capacity":20}""");
        return $$"""{"last_updated":{{at.ToUnixTimeSeconds()}},"ttl":0,"data":{"stations":[{{string.Join(',', items)}}] } }""";
    }

    /// <summary>El portal de Open Data BCN, de mentira: sirve lo que se le ponga y apunta lo que le piden.</summary>
    private sealed class Portal : HttpMessageHandler
    {
        private static readonly BicingLiveOptions Urls = new();

        public string Status { get; set; } = "{}";
        public string Info { get; set; } = "{}";
        public Func<HttpResponseMessage>? Next { get; set; }
        public int StatusRequests { get; private set; }
        public int InfoRequests { get; private set; }
        public List<string> Authorizations { get; } = [];

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Authorizations.Add(string.Join(',', request.Headers.NonValidated["Authorization"]));
            var isStatus = request.RequestUri == Urls.StatusUrl;
            if (isStatus) StatusRequests++; else InfoRequests++;
            return Task.FromResult(Next?.Invoke() ?? new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new ByteArrayContent(Encoding.UTF8.GetBytes(isStatus ? Status : Info)),
            });
        }
    }

    private sealed class MovingClock(DateTimeOffset start) : TimeProvider
    {
        private DateTimeOffset _now = start;
        public override DateTimeOffset GetUtcNow() => _now;
        public void Advance(TimeSpan by) => _now += by;
    }

    private sealed class LogRecorder : ILoggerProvider, ILogger
    {
        private readonly ConcurrentQueue<string> _messages = new();
        public IReadOnlyCollection<string> Messages => _messages;
        public ILogger CreateLogger(string categoryName) => this;
        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;
        public bool IsEnabled(LogLevel logLevel) => true;
        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter) =>
            _messages.Enqueue(formatter(state, exception) + exception);
        public void Dispose() { }
    }
}
