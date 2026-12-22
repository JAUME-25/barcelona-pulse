using System.Net;

namespace BarcelonaPulse.Api.Features.Ingestion.BicingLive;

/// <summary>Lo que ha contestado el portal a una petición del feed.</summary>
public abstract record LiveResponse
{
    private LiveResponse() { }

    public sealed record Document(byte[] Json) : LiveResponse;

    /// <summary>El portal no nos quiere (token no válido o IP bloqueada): insistir no lo arregla.</summary>
    public sealed record Refused(string Reason) : LiveResponse;

    /// <summary>Demasiadas peticiones; <c>RetryAfter</c>, si el portal dice cuánto esperar.</summary>
    public sealed record Throttled(TimeSpan? RetryAfter) : LiveResponse;

    /// <summary>Un fallo pasajero: 5xx, tiempo agotado, red.</summary>
    public sealed record Unavailable(string Reason) : LiveResponse;
}

/// <summary>
/// Pide los dos documentos del feed de tiempo real. El token va en <c>Authorization</c>, sin
/// «Bearer», y no sale en ningún mensaje. No sigue redirecciones: sin un token válido el portal
/// contesta 302 a <c>/tokens</c>, y seguirla daría un 200 con una página HTML.
/// </summary>
public sealed class BicingLiveClient(HttpClient http, TimeProvider clock)
{
    public async Task<LiveResponse> GetAsync(Uri url, string token, CancellationToken ct)
    {
        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, url);
            request.Headers.TryAddWithoutValidation("Authorization", token);
            using var response = await http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct);
            var code = (int)response.StatusCode;
            switch (response.StatusCode)
            {
                case HttpStatusCode.OK:
                    return await ReadAsync(response, ct);
                case HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden:
                    return new LiveResponse.Refused($"el portal contesta {code}");
                case HttpStatusCode.TooManyRequests:
                    return new LiveResponse.Throttled(RetryAfter(response));
                case >= HttpStatusCode.MultipleChoices and < HttpStatusCode.BadRequest:
                    return IsTokenPage(url, response.Headers.Location)
                        ? new LiveResponse.Refused("el portal no acepta el token")
                        : new LiveResponse.Refused($"el portal redirige ({code}) a otra dirección");
                case >= HttpStatusCode.InternalServerError or HttpStatusCode.RequestTimeout:
                    return new LiveResponse.Unavailable($"el portal contesta {code}");
                default:
                    return new LiveResponse.Refused($"el portal contesta {code}");
            }
        }
        catch (HttpRequestException ex)
        {
            return new LiveResponse.Unavailable($"no se ha podido pedir ({ex.HttpRequestError})");
        }
        catch (IOException)
        {
            return new LiveResponse.Unavailable("la respuesta se ha cortado");
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            return new LiveResponse.Unavailable("tiempo de espera agotado");
        }
    }

    private static async Task<LiveResponse> ReadAsync(HttpResponseMessage response, CancellationToken ct)
    {
        const string TooLarge = "el documento pesa más de lo que puede pesar el feed";
        if (response.Content.Headers.ContentLength > BicingLiveAdapter.MaxBytes)
        {
            return new LiveResponse.Unavailable(TooLarge);
        }

        await using var source = await response.Content.ReadAsStreamAsync(ct);
        using var target = new MemoryStream();
        var buffer = new byte[81920];
        int read;
        while ((read = await source.ReadAsync(buffer, ct)) > 0)
        {
            if (target.Length + read > BicingLiveAdapter.MaxBytes)
            {
                return new LiveResponse.Unavailable(TooLarge);
            }

            target.Write(buffer, 0, read);
        }

        return new LiveResponse.Document(target.ToArray());
    }

    private static bool IsTokenPage(Uri requested, Uri? location) =>
        location is not null && new Uri(requested, location).AbsolutePath.StartsWith("/tokens", StringComparison.Ordinal);

    private TimeSpan? RetryAfter(HttpResponseMessage response) => response.Headers.RetryAfter switch
    {
        { Delta: { } delta } => delta,
        { Date: { } date } when date > clock.GetUtcNow() => date - clock.GetUtcNow(),
        _ => null,
    };
}
