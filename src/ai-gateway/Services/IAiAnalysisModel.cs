namespace SpiegelForge.Sentinel.AiGateway.Services;

/// <summary>Generates structured analysis text from the configured local model.</summary>
public interface IAiAnalysisModel
{
    /// <summary>Requests a JSON response and forwards request cancellation.</summary>
    Task<string> GenerateJsonAsync(
        string prompt,
        IReadOnlyCollection<string> allowedEvidenceIds,
        CancellationToken cancellationToken);
}
