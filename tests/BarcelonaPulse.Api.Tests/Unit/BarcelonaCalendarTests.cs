using BarcelonaPulse.Api.Features.Trips;
using BarcelonaPulse.Api.Infrastructure;

namespace BarcelonaPulse.Api.Tests.Unit;

/// <summary>Los días laborables de Barcelona y los pasos del reloj de un día.</summary>
public sealed class BarcelonaCalendarTests
{
    [Theory]
    [InlineData(2024, 3, 31)]
    [InlineData(2025, 4, 20)]
    [InlineData(2026, 4, 5)]
    [InlineData(2027, 3, 28)]
    [InlineData(2038, 4, 25)] // la más tardía posible
    public void Easter_falls_where_the_calendar_says(int year, int month, int day) =>
        Assert.Equal(new DateOnly(year, month, day), BarcelonaCalendar.EasterSunday(year));

    [Fact]
    public void The_holidays_of_2026_are_those_of_the_official_calendar()
    {
        // Calendario de festivos del Ajuntament para 2026: los 14, con los dos locales.
        DateOnly[] official =
        [
            new(2026, 1, 1), new(2026, 1, 6), new(2026, 4, 3), new(2026, 4, 6), new(2026, 5, 1),
            new(2026, 5, 25), new(2026, 6, 24), new(2026, 8, 15), new(2026, 9, 11), new(2026, 9, 24),
            new(2026, 10, 12), new(2026, 12, 8), new(2026, 12, 25), new(2026, 12, 26),
        ];
        var days = Enumerable.Range(0, 365).Select(new DateOnly(2026, 1, 1).AddDays).ToList();

        // Los que caen en domingo no salen en el calendario oficial: no quitan ningún laborable.
        Assert.Equal(official, days.Where(d => BarcelonaCalendar.IsHoliday(d) && d.DayOfWeek != DayOfWeek.Sunday));
        Assert.False(BarcelonaCalendar.IsWorkday(new DateOnly(2026, 5, 25)));
        Assert.True(BarcelonaCalendar.IsWorkday(new DateOnly(2026, 5, 26)));
        Assert.False(BarcelonaCalendar.IsWorkday(new DateOnly(2026, 5, 30)));
    }

    [Fact]
    public void A_day_follows_the_clock_of_barcelona_until_two_hours_past_midnight()
    {
        var steps = NearbyQuery.InstantsOf(new DateOnly(2026, 5, 20));

        Assert.Equal(312, steps.Length);
        Assert.Equal(new DateTimeOffset(2026, 5, 20, 6, 0, 0, TimeSpan.Zero), steps[96]); // las 08:00
        Assert.Equal(new DateTimeOffset(2026, 5, 20, 23, 55, 0, TimeSpan.Zero), steps[^1]); // la 01:55 siguiente
    }

    [Theory]
    [InlineData(2026, 3, 29, 6)] // se adelanta la hora: a las 08:00 ya es UTC+2
    [InlineData(2026, 10, 25, 7)] // se atrasa: UTC+1
    public void On_the_days_the_clock_changes_eight_is_still_eight(int year, int month, int day, int utcHour)
    {
        var steps = NearbyQuery.InstantsOf(new DateOnly(year, month, day));

        Assert.Equal(new DateTimeOffset(year, month, day, utcHour, 0, 0, TimeSpan.Zero), steps[96]);
        Assert.All(steps.Zip(steps.Skip(1)), pair => Assert.True(pair.First <= pair.Second));
    }
}
