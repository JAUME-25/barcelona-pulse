using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using BarcelonaPulse.Api.Features.Ingestion;
using BarcelonaPulse.Api.Features.Stations;
using BarcelonaPulse.Api.Features.Trips;
using BarcelonaPulse.Api.Infrastructure;
using Microsoft.Extensions.Logging.Abstractions;

namespace BarcelonaPulse.Api.Tests.Integration;

/// <summary>
/// Una estación y sus vecinas, día por día (ADR 0020). La fuente de prueba tolera datos de hasta 30
/// minutos; todo es marzo de 2026, UTC+1.
/// </summary>
public sealed class NearbyApiTests(DemoApiFixture fixture) : IClassFixture<DemoApiFixture>
{
    private static readonly JsonSerializerOptions Json = CreateJsonOptions();

    private static JsonSerializerOptions CreateJsonOptions()
    {
        var options = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        ServiceRegistration.ConfigureApiJson(options);
        return options;
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static DateTimeOffset March(int day, int hour, int minute = 0) =>
        new DateTimeOffset(2026, 3, day, hour, minute, 0, TimeSpan.FromHours(1)).ToUniversalTime();

    /// <summary>El paso de una hora del reloj.</summary>
    private static int At(int hour, int minute = 0) => ((hour * 60) + minute) / 5;

    private async Task IngestDayAsync(
        string source, DateOnly day, NormalizedStation[] stations, params NormalizedObservation[] observations)
    {
        fixture.Database.RequireAvailable();
        var window = LocalDay.For(day);
        await using var db = fixture.Database.CreateContext();
        var ingestor = new StationIngestor(db, TimeProvider.System, NullLogger<StationIngestor>.Instance);
        await ingestor.IngestAsync(TestData.Batch(stations, observations, source: TestData.Source(source)) with
        { Covers = new CoveredPeriod(window.StartUtc, window.EndUtc) }, "test", Ct);
    }

    private async Task<HttpResponseMessage> AskAsync(string source, string station, string query = "")
    {
        fixture.Database.RequireAvailable();
        return await fixture.Factory!.CreateClient().GetAsync($"/api/sources/{source}/stations/{station}/nearby{query}", Ct);
    }

    private async Task<NearbyResponse> NearbyAsync(string source, string station, string query = "")
    {
        var response = await AskAsync(source, station, query);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<NearbyResponse>(Json, Ct))!;
    }

    [Fact]
    public async Task Each_step_says_whether_there_was_a_bike_and_a_free_dock()
    {
        await IngestDayAsync("nearby-steps", new(2026, 3, 10), [TestData.Station("s1", seenAt: March(10, 0))],
            TestData.Observation("s1", March(10, 8), bikes: 0, docks: 20, ebike: 0),
            TestData.Observation("s1", March(10, 8, 10), bikes: 2, docks: 18, ebike: 0),
            TestData.Observation("s1", March(10, 8, 20), bikes: 20, docks: 0, ebike: 5),
            TestData.Observation("s1", March(10, 8, 30), bikes: 3, docks: 17),
            TestData.Observation("s1", March(10, 8, 40), bikes: 0, docks: 0, status: ObservationStatus.Closed),
            TestData.Observation("s1", March(10, 8, 50), bikes: null, docks: null));

        var nearby = await NearbyAsync("nearby-steps", "s1");

        Assert.Equal((TripDays.Workday, 5, 312, 30, 400),
            (nearby.DayType, nearby.StepMinutes, nearby.Steps, nearby.ToleranceMinutes, nearby.RadiusMeters));
        Assert.Equal([new DateOnly(2026, 3, 10)], nearby.Days);
        var station = Assert.Single(nearby.Stations);
        Assert.Equal(0, station.DistanceMeters);
        var pickup = Assert.Single(station.Pickup);
        var dropoff = Assert.Single(station.Dropoff);
        Assert.Equal((312, 312), (pickup.Length, dropoff.Length));
        // Vacía, sin eléctricas, con eléctricas, sin saber si lo son, cerrada (no vacía) y sin recuento.
        Assert.Equal("_00112233xx_", pickup[At(7, 55)..At(8, 55)]);
        Assert.Equal("_11110011xx_", dropoff[At(7, 55)..At(8, 55)]);
        // Antes del primer dato no hay ceros.
        Assert.All(pickup[..At(8)], c => Assert.Equal('_', c));
    }

    [Fact]
    public async Task A_reading_counts_only_within_the_tolerance_and_never_before_it_was_published()
    {
        await IngestDayAsync("nearby-stale", new(2026, 3, 10), [TestData.Station("s1", seenAt: March(10, 0))],
            TestData.Observation("s1", March(10, 8, 2), bikes: 4, docks: 6, ebike: 1));

        var pickup = Assert.Single(Assert.Single((await NearbyAsync("nearby-stale", "s1")).Stations).Pickup);

        Assert.Equal('_', pickup[At(8)]);
        Assert.Equal('2', pickup[At(8, 5)]);
        Assert.Equal('2', pickup[At(8, 30)]);
        Assert.Equal('_', pickup[At(8, 35)]);
    }

    [Fact]
    public async Task The_neighbours_are_those_within_400_metres_nearest_first()
    {
        // A 41,39° un grado de longitud son 83,7 km: 0,002° son 167 m; 0,004°, 334; 0,005°, 418.
        var seen = March(10, 0);
        await IngestDayAsync("nearby-radius", new(2026, 3, 10),
            [
                TestData.Station("far", lon: 2.175, seenAt: seen),
                TestData.Station("second", lon: 2.174, seenAt: seen),
                TestData.Station("home", lon: 2.170, seenAt: seen),
                TestData.Station("first", lon: 2.172, seenAt: seen),
            ],
            TestData.Observation("home", March(10, 8)));

        var nearby = await NearbyAsync("nearby-radius", "home");

        Assert.Equal(["home", "first", "second"], nearby.Stations.Select(s => s.SourceStationId));
        Assert.InRange(nearby.Stations[1].DistanceMeters, 165, 169);
        Assert.InRange(nearby.Stations[2].DistanceMeters, 332, 336);
        // La vecina sin observaciones sale sin dato, no vacía.
        Assert.All(nearby.Stations[1].Pickup[0], c => Assert.Equal('_', c));
    }

    [Fact]
    public async Task Workdays_leave_out_weekends_and_holidays()
    {
        // Jueves y viernes de Semana Santa de 2026, sábado y martes; ya en UTC+2.
        foreach (var day in new DateOnly[] { new(2026, 4, 2), new(2026, 4, 3), new(2026, 4, 4), new(2026, 4, 7) })
        {
            var start = LocalDay.For(day).StartUtc;
            await IngestDayAsync("nearby-days", day, [TestData.Station("s1", seenAt: start)],
                TestData.Observation("s1", start.AddHours(8), bikes: day.Day, ebike: 0));
        }

        var work = await NearbyAsync("nearby-days", "s1");
        var off = await NearbyAsync("nearby-days", "s1", "?days=day_off");

        Assert.Equal([new DateOnly(2026, 4, 2), new DateOnly(2026, 4, 7)], work.Days);
        Assert.Equal([new DateOnly(2026, 4, 3), new DateOnly(2026, 4, 4)], off.Days);
        Assert.Equal(TripDays.DayOff, off.DayType);
        Assert.All(work.Stations[0].Pickup, day => Assert.Equal('1', day[At(8)]));
    }

    [Fact]
    public async Task A_day_goes_on_past_midnight_and_starts_with_the_last_reading_of_the_eve()
    {
        var station = TestData.Station("s1", seenAt: March(10, 0));
        await IngestDayAsync("nearby-midnight", new(2026, 3, 10), [station],
            TestData.Observation("s1", March(10, 23, 50), bikes: 0, docks: 9, ebike: 0));
        await IngestDayAsync("nearby-midnight", new(2026, 3, 11), [station],
            TestData.Observation("s1", March(11, 1), bikes: 5, docks: 0, ebike: 0));

        var pickup = Assert.Single((await NearbyAsync("nearby-midnight", "s1")).Stations).Pickup;

        Assert.Equal("0000000_", pickup[0][At(23, 50)..At(24, 30)]);
        Assert.Equal('1', pickup[0][At(25)]);
        Assert.Equal("00000_", pickup[1][..At(0, 30)]);
    }

    [Fact]
    public async Task It_answers_304_until_new_data_arrives()
    {
        var station = TestData.Station("s1", seenAt: March(10, 0));
        await IngestDayAsync("nearby-etag", new(2026, 3, 10), [station], TestData.Observation("s1", March(10, 8)));
        var first = await AskAsync("nearby-etag", "s1");
        var client = fixture.Factory!.CreateClient();
        client.DefaultRequestHeaders.IfNoneMatch.Add(first.Headers.ETag!);
        const string url = "/api/sources/nearby-etag/stations/s1/nearby";

        Assert.Equal(HttpStatusCode.NotModified, (await client.GetAsync(url, Ct)).StatusCode);
        // Los festivos son otra respuesta.
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync($"{url}?days=day_off", Ct)).StatusCode);

        await IngestDayAsync("nearby-etag", new(2026, 3, 11), [station], TestData.Observation("s1", March(11, 8)));
        var after = await client.GetAsync(url, Ct);
        Assert.Equal(HttpStatusCode.OK, after.StatusCode);
        Assert.Equal(2, (await after.Content.ReadFromJsonAsync<NearbyResponse>(Json, Ct))!.Days.Count);
    }

    [Fact]
    public async Task What_does_not_exist_is_404_and_a_wrong_kind_of_day_is_400()
    {
        Assert.Equal(HttpStatusCode.NotFound, (await AskAsync("nope", "s1")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await AskAsync("demo", "nope")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await AskAsync("demo", "demo-001", "?days=monday")).StatusCode);
    }
}
