namespace SpiegelForge.Sentinel.AiGateway.Services;

/// <summary>Represents the disabled provider state when no Ollama model is configured.</summary>
public sealed class UnconfiguredAiAnalysisModel : IAiAnalysisModel
{
    /// <inheritdoc />
    public Task<string> GenerateJsonAsync(
        string prompt,
        IReadOnlyCollection<string> allowedEvidenceIds,
        CancellationToken cancellationToken) =>
        throw new AnalysisUnavailableException();
}
