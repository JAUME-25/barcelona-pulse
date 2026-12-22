namespace BarcelonaPulse.Api.Infrastructure;

/// <summary>
/// Qué días se trabaja en Barcelona: de lunes a viernes, salvo los festivos de Cataluña y los dos
/// locales (la Segunda Pascua y la Mercè). Se calculan, no se consultan: los fijos no cambian de un
/// año a otro y los demás salen de la fecha de Pascua. Un cambio excepcional del calendario oficial
/// habría que añadirlo a mano.
/// </summary>
public static class BarcelonaCalendar
{
    private static readonly HashSet<(int Month, int Day)> Fixed =
    [
        (1, 1), (1, 6), (5, 1), (6, 24), (8, 15), (9, 11), (9, 24),
        (10, 12), (11, 1), (12, 6), (12, 8), (12, 25), (12, 26),
    ];

    public static bool IsWorkday(DateOnly day) =>
        day.DayOfWeek is not (DayOfWeek.Saturday or DayOfWeek.Sunday) && !IsHoliday(day);

    public static bool IsHoliday(DateOnly day)
    {
        if (Fixed.Contains((day.Month, day.Day))) return true;
        // Viernes Santo, lunes de Pascua y lunes de la Segunda Pascua.
        return (day.DayNumber - EasterSunday(day.Year).DayNumber) is -2 or 1 or 50;
    }

    /// <summary>Domingo de Pascua en el calendario gregoriano (algoritmo de Meeus, Jones y Butcher).</summary>
    public static DateOnly EasterSunday(int year)
    {
        var a = year % 19;
        var (b, c) = (year / 100, year % 100);
        var (d, e) = (b / 4, b % 4);
        var g = ((8 * b) + 13) / 25;
        var h = ((19 * a) + b - d - g + 15) % 30;
        var (i, k) = (c / 4, c % 4);
        var l = (32 + (2 * e) + (2 * i) - h - k) % 7;
        var m = (a + (11 * h) + (19 * l)) / 433;
        var month = (h + l - (7 * m) + 90) / 25;
        var day = (h + l - (7 * m) + (33 * month) + 19) % 32;
        return new DateOnly(year, month, day);
    }
}
