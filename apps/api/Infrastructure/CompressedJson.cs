using System.IO.Compression;
using System.Text.Json;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Options;
using JsonOptions = Microsoft.AspNetCore.Http.Json.JsonOptions;

namespace BarcelonaPulse.Api.Infrastructure;

/// <summary>
/// Una respuesta JSON ya serializada y comprimida, para guardarla en la caché y servirla tal cual:
/// el día entero de una fuente pesa unos 700 KB en JSON y unos 160 KB con Brotli, y comprimirlo en
/// cada petición costaba más que leerlo. Quien no acepte Brotli recibe el JSON descomprimido (y el
/// middleware de compresión le da gzip si lo admite).
/// </summary>
public sealed class CompressedJson
{
    private const string ContentType = "application/json; charset=utf-8";

    /// <summary>
    /// Calidad 9: casi el tamaño de la 11 en una fracción del tiempo. Se paga una vez por versión
    /// de los datos, no por petición.
    /// </summary>
    private const int Quality = 9;

    private readonly byte[] brotli;

    private CompressedJson(byte[] brotli) => this.brotli = brotli;

    public int Length => brotli.Length;

    public static CompressedJson Create<T>(T value, JsonSerializerOptions options)
    {
        var json = JsonSerializer.SerializeToUtf8Bytes(value, options);
        var buffer = new byte[BrotliEncoder.GetMaxCompressedLength(json.Length)];
        if (!BrotliEncoder.TryCompress(json, buffer, out var written, Quality, window: 22))
        {
            throw new InvalidOperationException("La respuesta no se ha podido comprimir.");
        }

        return new CompressedJson(buffer[..written]);
    }

    public IResult ToResult(HttpContext http)
    {
        http.Response.Headers.Append("Vary", "Accept-Encoding");
        if (AcceptsBrotli(http))
        {
            http.Response.Headers.ContentEncoding = "br";
            return Results.Bytes(brotli, ContentType);
        }

        return Results.Stream(new BrotliStream(new MemoryStream(brotli, writable: false), CompressionMode.Decompress), ContentType);
    }

    private static bool AcceptsBrotli(HttpContext http) =>
        http.Request.Headers.AcceptEncoding
            .SelectMany(v => (v ?? string.Empty).Split(','))
            .Select(v => v.Split(';', 2))
            .Any(v => v[0].Trim().Equals("br", StringComparison.OrdinalIgnoreCase)
                && (v.Length == 1 || !v[1].Replace(" ", string.Empty, StringComparison.Ordinal).Equals("q=0", StringComparison.Ordinal)));
}

/// <summary>
/// Respuestas caras que solo dependen de los datos: se calculan una vez por versión (ADR 0014), dos
/// a la vez como mucho, y después salen de la memoria ya comprimidas.
/// </summary>
public sealed class CompressedJsonCache(IMemoryCache cache, IOptions<JsonOptions> json)
{
    /// <summary>Cálculos a la vez y cuánto espera una petición un hueco antes del 503.</summary>
    internal static readonly ComputationGate Gate = new(2, TimeSpan.FromSeconds(8));

    /// <summary>
    /// La respuesta de <paramref name="key"/> (qué es, con la versión de los datos dentro); si no está
    /// guardada, la calcula <paramref name="compute"/>.
    /// </summary>
    /// <exception cref="ComputationBusyException">Sin hueco para calcular a tiempo.</exception>
    public async Task<CompressedJson> GetAsync<T>(string key, Func<Task<T>> compute, CancellationToken ct)
    {
        if (cache.TryGetValue(key, out CompressedJson? cached) && cached is not null) return cached;

        using var lease = await Gate.EnterAsync(ct);
        // Otra petición igual puede haberla calculado mientras esta esperaba su hueco.
        if (cache.TryGetValue(key, out cached) && cached is not null) return cached;

        var result = CompressedJson.Create(await compute(), json.Value.SerializerOptions);
        cache.Set(key, result, new MemoryCacheEntryOptions { Size = result.Length });
        return result;
    }
}
