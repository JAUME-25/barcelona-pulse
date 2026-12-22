using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using BarcelonaPulse.Api.Features.History;
using BarcelonaPulse.Api.Features.Ingestion;
using BarcelonaPulse.Api.Features.Stations;
using BarcelonaPulse.Api.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;

namespace BarcelonaPulse.Api.Tests.Integration;

/// <summary>El ritmo de la red (ADR 0017): las horas por estación que mantiene la ingesta, sumadas.</summary>
public sealed class RhythmApiTests(DemoApiFixture fixture) : IClassFixture<DemoApiFixture>
{
    private static readonly JsonSerializerOptions Json = CreateJsonOptions();

    private static JsonSerializerOptions CreateJsonOptions()
    {
        var options = new JsonSerializerOptions(JsonSerializerDefaults.Web);
        ServiceRegistration.ConfigureApiJson(options);
        return options;
    }

    private async Task<RhythmResponse> RhythmAsync(string source)
    {
        fixture.Database.RequireAvailable();
        var response = await fixture.Factory!.CreateClient().GetAsync($"/api/sources/{source}/rhythm", TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<RhythmResponse>(Json, TestContext.Current.CancellationToken))!;
    }

    private async Task IngestAsync(string source, DateOnly day, params NormalizedObservation[] observations)
    {
        fixture.Database.RequireAvailable();
        var window = LocalDay.For(day);
        await using var db = fixture.Database.CreateContext();
        var ingestor = new StationIngestor(db, TimeProvider.System, NullLogger<StationIngestor>.Instance);
        await ingestor.IngestAsync(TestData.Batch(
            observations.Select(o => o.SourceStationId).Distinct().Select(id => TestData.Station(id, seenAt: window.StartUtc, altitude: 12)),
            observations, source: TestData.Source(source)) with
        { Covers = new CoveredPeriod(window.StartUtc, window.EndUtc) }, "test", TestContext.Current.CancellationToken);
    }

    [Fact]
    public async Task It_counts_each_hour_of_barcelona_by_kind_of_day()
    {
        // Viernes 13 y sábado 14 de marzo de 2026, a las 08:00 y a las 08:30 de Barcelona (UTC+1), con
        // 30 min de tolerancia: cada observación decide sus seis pasos (la última, también las 09:00).
        var friday = new DateTimeOffset(2026, 3, 13, 7, 0, 0, TimeSpan.Zero);
        var saturday = friday.AddDays(1);
        await IngestAsync("rhythm-hours", new(2026, 3, 13),
            TestData.Observation("s1", friday, bikes: 0, docks: 20),
            TestData.Observation("s1", friday.AddMinutes(30), bikes: 2, docks: 18));
        await IngestAsync("rhythm-hours", new(2026, 3, 14), TestData.Observation("s1", saturday, bikes: 20, docks: 0));

        var rhythm = await RhythmAsync("rhythm-hours");

        Assert.Equal([new DateOnly(2026, 3, 13)], rhythm.Weekdays);
        Assert.Equal([new DateOnly(2026, 3, 14)], rhythm.WeekendDays);
        var station = Assert.Single(rhythm.Stations);
        Assert.Equal(12, station.Altitude);
        Assert.Equal(24, station.Weekday.Operating.Count);
        Assert.Equal(12, station.Weekday.Operating[8]);
        Assert.Equal(6, station.Weekday.Empty[8]);
        Assert.Equal(6, station.Weekday.Few[8]);
        Assert.Equal(0, station.Weekday.Full[8]);
        // (0 × 6 + 2 × 6) bicis entre 20 × 12 plazas.
        Assert.Equal(5, station.Weekday.Fill[8]);
        Assert.Equal(1, station.Weekday.Operating[9]);
        // Sin dato no es cero: ni pasos ni ocupación.
        Assert.Equal(0, station.Weekday.Operating[12]);
        Assert.Null(station.Weekday.Fill[12]);
        Assert.Equal(7, station.Weekend.Full[8]);
        Assert.Equal(100, station.Weekend.Fill[8]);
    }

    [Fact]
    public async Task A_holiday_counts_with_the_weekend()
    {
        // Viernes 1 de mayo, fiesta, y lunes 4, a las 08:00 de Barcelona (UTC+2).
        var holiday = new DateTimeOffset(2026, 5, 1, 6, 0, 0, TimeSpan.Zero);
        await IngestAsync("rhythm-holiday", new(2026, 5, 1), TestData.Observation("s1", holiday, bikes: 20, docks: 0));
        await IngestAsync("rhythm-holiday", new(2026, 5, 4), TestData.Observation("s1", holiday.AddDays(3), bikes: 0, docks: 20));

        var rhythm = await RhythmAsync("rhythm-holiday");

        Assert.Equal([new DateOnly(2026, 5, 4)], rhythm.Weekdays);
        Assert.Equal([new DateOnly(2026, 5, 1)], rhythm.WeekendDays);
        var station = Assert.Single(rhythm.Stations);
        Assert.Equal((0, 7), (station.Weekday.Full[8], station.Weekend.Full[8]));
        Assert.Equal((7, 0), (station.Weekday.Empty[8], station.Weekend.Empty[8]));
    }

    [Fact]
    public async Task A_closed_station_is_not_an_empty_one()
    {
        var at = new DateTimeOffset(2026, 3, 13, 7, 0, 0, TimeSpan.Zero);
        await IngestAsync("rhythm-closed", new(2026, 3, 13),
            TestData.Observation("s1", at, bikes: 0, docks: 0, status: ObservationStatus.Closed));

        var station = Assert.Single((await RhythmAsync("rhythm-closed")).Stations);

        Assert.All(station.Weekday.Empty, n => Assert.Equal(0, n));
        Assert.All(station.Weekday.Operating, n => Assert.Equal(0, n));
        Assert.All(station.Weekday.Fill, n => Assert.Null(n));
    }

    [Fact]
    public async Task It_adds_up_to_the_same_as_the_day_step_by_step()
    {
        fixture.Database.RequireAvailable();
        var ct = TestContext.Current.CancellationToken;
        await using var db = fixture.Database.CreateContext();
        var source = await db.DataSources.SingleAsync(s => s.Id == "demo", ct);
        var day = await DayQuery.GetAsync(db, source, new(2026, 3, 10), DateTimeOffset.MaxValue, ct);
        var rhythm = (await RhythmAsync("demo")).Stations.ToDictionary(s => s.Id);

        foreach (var station in day.Stations)
        {
            var empty = station.States.Zip(station.Bikes).Count(p => p is { First: 'i', Second: '0' });
            Assert.Equal(empty, rhythm.TryGetValue(station.Id, out var r) ? r.Weekday.Empty.Sum() : 0);
        }
    }

    [Fact]
    public async Task An_unknown_source_is_a_404()
    {
        fixture.Database.RequireAvailable();
        var response = await fixture.Factory!.CreateClient().GetAsync("/api/sources/no-existe/rhythm", TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }
}
