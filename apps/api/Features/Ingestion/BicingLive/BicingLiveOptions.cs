namespace BarcelonaPulse.Api.Features.Ingestion.BicingLive;

/// <summary>
/// La ingesta en directo (sección <c>BicingLive</c>). Apagada mientras no se pida: necesita un token
/// personal del portal, que llega por variable de entorno (<c>BicingLive__Token</c>) y no se escribe
/// en ningún registro.
/// </summary>
public sealed class BicingLiveOptions
{
    public const string Section = "BicingLive";

    public bool Enabled { get; init; }
    public string? Token { get; init; }

    /// <summary>Recurso «Estat_Estacions_Bicing_securitzat_json» de Open Data BCN.</summary>
    public Uri StatusUrl { get; init; } = new(
        "https://opendata-ajuntament.barcelona.cat/data/dataset/6aa3416d-ce1a-494d-861b-7bd07f069600/resource/1b215493-9e63-4a12-8980-2d7e0fa19f85/download");

    /// <summary>Recurso «Informacio_Estacions_Bicing_securitzat.json» de Open Data BCN.</summary>
    public Uri InfoUrl { get; init; } = new(
        "https://opendata-ajuntament.barcelona.cat/data/dataset/bd2462df-6e1e-4e37-8205-a4b8e7313b84/resource/f60e9291-5aaa-417d-9b91-612a9de800aa/download");
}
