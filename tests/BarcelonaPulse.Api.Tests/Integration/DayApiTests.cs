using System.IO.Compression;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using BarcelonaPulse.Api.Features.History;
using BarcelonaPulse.Api.Features.Ingestion;
using BarcelonaPulse.Api.Features.Stations;
using BarcelonaPulse.Api.Infrastructure;
using Microsoft.Extensions.Logging.Abstractions;

namespace BarcelonaPulse.Api.Tests.Integration;

/// <summary>El día entero en una respuesta (ADR 0016) y la lista de días importados con su forma.</summary>
public sealed class DayApiTests(DemoApiFixture fixture) : IClassFixture<DemoApiFixture>
{
    private static readonly JsonSerializerOptions Json = CreateJsonOptions();

    private static JsonSerializerOptions CreateJsonOptions()
    {
        var options = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        ServiceRegistration.ConfigureApiJson(options);
        return options;
    }

    private HttpClient Client()
    {
        fixture.Database.RequireAvailable();
        return fixture.Factory!.CreateClient();
    }

    private async Task<DayResponse> DayAsync(string source, string day)
    {
        var response = await Client().GetAsync($"/api/sources/{source}/days/{day}", TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<DayResponse>(Json, TestContext.Current.CancellationToken))!;
    }

    /// <summary>Una ingesta que cubre los días de marzo de 2026 que tocan sus observaciones.</summary>
    private async Task IngestAsync(IngestionBatch batch, DateOnly from, DateOnly to)
    {
        await using var db = fixture.Database.CreateContext();
        var ingestor = new StationIngestor(db, TimeProvider.System, NullLogger<StationIngestor>.Instance);
        var covers = new CoveredPeriod(LocalDay.For(from).StartUtc, LocalDay.For(to).EndUtc);
        await ingestor.IngestAsync(batch with { Covers = covers }, "test", TestContext.Current.CancellationToken);
    }

    private static int StepAt(DayResponse day, DateTimeOffset at) => (int)((at - day.From).TotalMinutes / day.StepMinutes);

    [Fact]
    public async Task Every_step_is_what_the_map_shows_at_that_instant()
    {
        var day = await DayAsync("demo", "2026-03-10");
        Assert.Equal(288, day.Steps);
        Assert.Equal(288, day.Elapsed);
        Assert.Equal(LocalDay.For(new DateOnly(2026, 3, 10)).StartUtc, day.From);
        Assert.All(day.Stations, s =>
        {
            Assert.Equal(day.Steps, s.States.Length);
            Assert.Equal(day.Steps, s.Bikes.Length);
            Assert.Equal(day.Steps, s.Ebikes.Length);
            Assert.Equal(day.Steps, s.Docks.Length);
        });

        // Cada 25 minutos de 05:30 a 12:00 UTC: pasos sin nada, con huecos y con dato.
        var first = new DateTimeOffset(2026, 3, 10, 5, 30, 0, TimeSpan.Zero);
        for (var at = first; at <= first.AddHours(6.5); at = at.AddMinutes(25))
        {
            var step = StepAt(day, at);
            var map = (await Client().GetFromJsonAsync<StationsResponse>(
                $"/api/stations?source=demo&at={Uri.EscapeDataString(at.ToString("O"))}", Json, TestContext.Current.CancellationToken))!;
            var expected = map.Stations.OrderBy(s => s.Id).Select(s =>
                (s.Id, s.Name, s.Capacity, State: DaySeries.Encode(s.State), Bikes: DaySeries.Encode(s.State.BikesAvailable),
                    Ebikes: DaySeries.Encode(s.State.EbikesAvailable), Docks: DaySeries.Encode(s.State.DocksAvailable)));
            var actual = day.Stations.Where(s => s.States[step] != DaySeries.NotInForce).OrderBy(s => s.Id).Select(s =>
                (s.Id, s.Name, s.Capacity, State: s.States[step], Bikes: s.Bikes[step], Ebikes: s.Ebikes[step], Docks: s.Docks[step]));
            Assert.Equal(expected, actual);
        }
    }

    [Fact]
    public async Task A_version_change_during_the_day_switches_the_attributes_at_that_step()
    {
        var t0 = TestData.T0;
        await IngestAsync(TestData.Batch(
            [TestData.Station("s1", capacity: 20, seenAt: t0), TestData.Station("s1", capacity: 30, seenAt: t0.AddMinutes(20))],
            [TestData.Observation("s1", t0), TestData.Observation("s1", t0.AddMinutes(20))],
            source: TestData.Source("day-versions")), new(2026, 3, 10), new(2026, 3, 10));

        var day = await DayAsync("day-versions", "2026-03-10");

        Assert.Equal([20, 30], day.Stations.Select(s => s.Capacity).Order());
        int? CapacityAt(int minute) =>
            Assert.Single(day.Stations, s => s.States[StepAt(day, t0.AddMinutes(minute))] != DaySeries.NotInForce).Capacity;
        Assert.Equal(20, CapacityAt(15));
        Assert.Equal(30, CapacityAt(20));
    }

    [Fact]
    public async Task Without_recent_data_a_station_is_stale_and_without_any_none_but_never_zero()
    {
        var t0 = TestData.T0;
        await IngestAsync(TestData.Batch(
            [TestData.Station("old", seenAt: t0.AddDays(-1)), TestData.Station("never", seenAt: t0.AddDays(-1))],
            [TestData.Observation("old", t0.AddDays(-1), bikes: 0)],
            source: TestData.Source("day-stale")), new(2026, 3, 9), new(2026, 3, 10));

        var day = await DayAsync("day-stale", "2026-03-10");

        var byId = day.Stations.ToDictionary(s => s.SourceStationId);
        Assert.Equal(new string('s', 288), byId["old"].States);
        Assert.Equal(new string('n', 288), byId["never"].States);
        Assert.All(day.Stations, s => Assert.Equal(new string(DaySeries.Missing, 288), s.Bikes));
    }

    [Theory]
    [InlineData("2026-03-29", 276)] // se adelanta la hora: 23 h
    [InlineData("2026-10-25", 300)] // se atrasa: 25 h
    public async Task The_days_of_the_clock_change_have_their_own_length(string date, int steps)
    {
        var source = $"day-dst-{steps}";
        var day = DateOnly.Parse(date, System.Globalization.CultureInfo.InvariantCulture);
        var noon = LocalDay.For(day).StartUtc.AddHours(12);
        await IngestAsync(TestData.Batch(
            [TestData.Station("s1", seenAt: noon)], [TestData.Observation("s1", noon)], source: TestData.Source(source)), day, day);

        var response = await DayAsync(source, date);

        Assert.Equal(steps, response.Steps);
        Assert.Equal(steps, Assert.Single(response.Stations).States.Length);
    }

    [Fact]
    public async Task The_steps_that_have_not_happened_yet_are_not_stale()
    {
        fixture.Database.RequireAvailable();
        var t0 = TestData.T0;
        await IngestAsync(TestData.Batch(
            [TestData.Station("s1", seenAt: t0)], [TestData.Observation("s1", t0)],
            source: TestData.Source("day-today")), new(2026, 3, 10), new(2026, 3, 10));
        await using var db = fixture.Database.CreateContext();
        var source = db.DataSources.Single(s => s.Id == "day-today");

        // Son las 07:07 en Barcelona: han pasado los pasos de las 00:00 a las 07:05.
        var day = await DayQuery.GetAsync(db, source, new(2026, 3, 10), t0.AddMinutes(7), TestContext.Current.CancellationToken);

        Assert.Equal((7 * 12) + 2, day.Elapsed);
        var states = Assert.Single(day.Stations).States;
        Assert.Equal('i', states[day.Elapsed - 1]);
        Assert.Equal(new string(DaySeries.NotInForce, 288 - day.Elapsed), states[day.Elapsed..]);
    }

    [Fact]
    public async Task A_day_not_imported_and_an_unknown_source_are_a_404()
    {
        var ct = TestContext.Current.CancellationToken;
        Assert.Equal(HttpStatusCode.NotFound, (await Client().GetAsync("/api/sources/demo/days/2026-03-01", ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await Client().GetAsync("/api/sources/no-existe/days/2026-03-10", ct)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await Client().GetAsync("/api/sources/no-existe/days", ct)).StatusCode);
    }

    [Fact]
    public async Task It_is_served_compressed_and_validated_by_its_etag()
    {
        var ct = TestContext.Current.CancellationToken;
        var plain = await Client().GetByteArrayAsync("/api/sources/demo/days/2026-03-10", ct);

        using var request = new HttpRequestMessage(HttpMethod.Get, "/api/sources/demo/days/2026-03-10");
        request.Headers.AcceptEncoding.Add(new StringWithQualityHeaderValue("br"));
        var compressed = await Client().SendAsync(request, ct);
        Assert.Equal("br", Assert.Single(compressed.Content.Headers.ContentEncoding));
        Assert.Contains("Accept-Encoding", compressed.Headers.Vary);
        using var decompressed = new MemoryStream();
        await using (var brotli = new BrotliStream(await compressed.Content.ReadAsStreamAsync(ct), CompressionMode.Decompress))
        {
            await brotli.CopyToAsync(decompressed, ct);
        }

        Assert.Equal(plain, decompressed.ToArray());

        using var again = new HttpRequestMessage(HttpMethod.Get, "/api/sources/demo/days/2026-03-10");
        again.Headers.IfNoneMatch.Add(compressed.Headers.ETag!);
        Assert.Equal(HttpStatusCode.NotModified, (await Client().SendAsync(again, ct)).StatusCode);
    }

    [Theory]
    [InlineData(null, '_')]
    [InlineData(0, '0')]
    [InlineData(9, '9')]
    [InlineData(10, 'A')]
    [InlineData(35, 'Z')]
    [InlineData(36, 'a')]
    [InlineData(61, 'z')]
    [InlineData(62, '\u00C0')]
    public void A_count_is_one_character(int? value, char expected) => Assert.Equal(expected, DaySeries.Encode(value));

    [Fact]
    public async Task The_list_of_days_has_the_shape_of_each_one()
    {
        var response = await Client().GetFromJsonAsync<DaysResponse>("/api/sources/demo/days", Json, TestContext.Current.CancellationToken);

        var shape = Assert.Single(response!.Days);
        Assert.Equal(new DateOnly(2026, 3, 10), shape.Day);
        // Solo las horas con dato; ninguna se rellena con ceros.
        Assert.NotEmpty(shape.Hours);
        Assert.All(shape.Hours, h => Assert.InRange(h.WithData, 1, 46));
        Assert.Equal(shape.Hours.Select(h => h.Hour).Order().Distinct(), shape.Hours.Select(h => h.Hour));
    }
}
